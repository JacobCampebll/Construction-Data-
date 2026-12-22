import { useState } from 'react';
import { friendly } from '../lib/supabase.js';
import { showPdf } from '../lib/pdf.js';
import { makeOwnerPdf } from '../lib/ownerData.js';
import { PdfReady } from './ui.jsx';
import Icon from './hj/Icon.jsx';

export const OWNER_EXPORT_LABEL = 'Customer / Owner Export (PDF)';

/*
 * Makes the Customer / Owner PDF for one job. getCards() gives the time cards the report covers:
 * [{ id, job_number, job_name, status }]. When they cover several jobs, one job is picked first,
 * so one customer never receives another customer's work.
 */
export default function OwnerExportButton({ getCards, from, to, kind = 'daily', disabled = false, className = '' }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [notes, setNotes] = useState([]);
  const [pdf, setPdf] = useState(null);
  const [pick, setPick] = useState(null);

  async function make(cards, job) {
    const mine = cards.filter((c) => c.job_number === job);
    const res = await makeOwnerPdf({ job, jobName: mine[0]?.job_name || '', cardIds: mine.map((c) => c.id), from, to, kind });
    if (!res.doc) { setErr('No time cards to export for this job and date.'); return; }
    setNotes(res.warnings);
    setPdf(showPdf(res.doc, res.filename));
    setPick(null);
  }
  async function go(fn) {
    if (busy) return;
    setBusy(true); setErr(''); setNotes([]); setPdf(null);
    try { await fn(); } catch (e) {
      setErr(e?.pending ? 'The report is still loading. Try again in a moment.' : friendly(e));
    }
    setBusy(false);
  }
  const start = () => go(async () => {
    setPick(null);
    const cards = (await getCards()).filter((c) => c.status !== 'rejected');
    const jobs = [...new Map(cards.map((c) => [c.job_number, c.job_name || ''])).entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));
    if (!jobs.length) { setErr('No time cards to export for these filters.'); return; }
    if (jobs.length > 1) { setPick({ cards, jobs, job: jobs[0][0] }); return; }
    await make(cards, jobs[0][0]);
  });

  return (
    <div className={`owner-export no-print ${className}`.trim()}>
      <button type="button" className="btn hj-btn outline" disabled={disabled || busy} onClick={start}>
        <Icon name="file" size={13} />{busy ? 'Making the PDF…' : OWNER_EXPORT_LABEL}
      </button>
      {pick && (
        <div className="owner-export-pick" role="group" aria-label="Pick the job to export">
          <label>Job to export
            <select value={pick.job} disabled={busy} onChange={(e) => setPick({ ...pick, job: e.target.value })}>
              {pick.jobs.map(([n, name]) => <option key={n} value={n}>{name ? `${n}: ${name}` : n}</option>)}
            </select>
          </label>
          <button type="button" className="btn primary" disabled={busy} onClick={() => go(() => make(pick.cards, pick.job))}>Make PDF</button>
          <button type="button" className="btn" disabled={busy} onClick={() => setPick(null)}>Cancel</button>
        </div>
      )}
      {err && <p className="error" role="alert">{err}</p>}
      {notes.map((n) => <p key={n} className="small" role="status">{n}</p>)}
      <PdfReady pdf={pdf} onClose={() => { setPdf(null); setNotes([]); }} />
    </div>
  );
}
