import { useEffect, useState } from 'react';
import { db, must, rpc, friendly } from '../lib/supabase.js';
import { niceDate, niceTime } from '../lib/dates.js';
import { hrs, download } from '../lib/csv.js';
import { Modal, ErrorNote } from '../components/ui.jsx';
import { Spinner } from '../components/hj/Feedback.jsx';
import { useSession } from '../lib/session.jsx';
import { EARN_KEY, earnCodeFor } from '../lib/earnCodes.js';

export default function Payroll() {
  const { settings } = useSession() || {};
  const earnMap = settings?.[EARN_KEY];
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [preview, setPreview] = useState(null);
  const [batches, setBatches] = useState([]);
  const [confirm, setConfirm] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const loadBatches = () => db.from('payroll_batch')
    .select('id,created_at,created_by,card_count,row_count,total_hours,date_from,date_to,file_name')
    .order('created_at', { ascending: false }).limit(50).then(({ data }) => setBatches(data || []));

  async function loadPreview() {
    setErr(''); setPreview(null);
    try { setPreview(await rpc('preview_payroll', { p_from: from || null, p_to: to || null })); }
    catch (e) { setErr(friendly(e)); setPreview([]); }
  }

  useEffect(() => { loadBatches(); }, []);
  useEffect(() => { loadPreview(); }, [from, to]);

  async function createBatch() {
    setBusy(true); setErr('');
    try {
      const b = await rpc('create_payroll_batch', { p_from: from || null, p_to: to || null });
      download(b.file_name, b.file_body);
      setConfirm(false);
      await Promise.all([loadPreview(), loadBatches()]);
    } catch (e) { setErr(friendly(e)); }
    setBusy(false);
  }

  async function redownload(b) {
    try {
      const r = must(await db.from('payroll_batch').select('file_name,file_body').eq('id', b.id).single());
      download(r.file_name, r.file_body);
    } catch (e) { setErr(friendly(e)); }
  }

  const cards = new Set((preview || []).map((r) => r.card_id)).size;
  const total = (preview || []).reduce((s, r) => s + Number(r.hours), 0);

  return (
    <div className="page">
      <div className="page-head"><h1>Payroll export</h1></div>
      <section className="panel stack">
        <p className="muted small">Approved cards that have not been sent. Creating a batch downloads the file, marks those cards Sent to payroll, and keeps a copy below. The file layout is set under Setup › Settings.</p>
        <div className="filter-row">
          <label>Work date from<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label>to<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          {(from || to) && <button className="btn small ghost" onClick={() => { setFrom(''); setTo(''); }}>All dates</button>}
        </div>
        <ErrorNote error={err} />
        {preview === null ? <Spinner /> : preview.length === 0 ? <p className="muted">Nothing waiting for payroll.</p> : (
          <>
            <div className="actions">
              <button className="btn primary" onClick={() => setConfirm(true)}>Create batch ({cards} cards, {hrs(total)} hrs)</button>
            </div>
            <div className="grid-scroll">
              <table className="data">
                <thead><tr><th>Date</th><th>Employee</th><th>Class</th><th>Job</th><th>Cost code</th><th>Hour code</th><th>GL</th><th className="num">Hours</th></tr></thead>
                <tbody>
                  {preview.map((r, i) => (
                    <tr key={i}>
                      <td className="nowrap">{niceDate(r.work_date)}</td><td>{r.employee_no} {r.employee_name}</td><td>{r.pay_class}</td>
                      <td>{r.job_number}</td><td>{r.cost_code}</td><td>{r.hour_code}{earnMap && earnCodeFor(earnMap, r.hour_code) ? <span className="pay-earn small muted" title="Earn code (Export to Accounting › Hours)"> → {earnCodeFor(earnMap, r.hour_code)}</span> : null}</td><td>{r.accounting_code}</td><td className="num">{hrs(r.hours)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <section className="panel">
        <h2>Batches</h2>
        {batches.length === 0 ? <p className="muted">No batches yet.</p> : (
          <table className="data">
            <thead><tr><th>Created</th><th>By</th><th className="num">Cards</th><th className="num">Rows</th><th className="num">Hours</th><th>Range</th><th /></tr></thead>
            <tbody>
              {batches.map((b) => (
                <tr key={b.id}>
                  <td className="nowrap">{niceTime(b.created_at)}</td><td>{b.created_by}</td>
                  <td className="num">{b.card_count}</td><td className="num">{b.row_count}</td><td className="num">{hrs(b.total_hours)}</td>
                  <td className="small">{b.date_from || b.date_to ? `${b.date_from || '…'} to ${b.date_to || '…'}` : 'all'}</td>
                  <td><button className="btn small" onClick={() => redownload(b)}>Download</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {confirm && (
        <Modal title="Send to payroll?" onClose={() => setConfirm(false)}>
          <p>{cards} approved card(s), {preview.length} row(s), {hrs(total)} hours will be marked <b>Sent to payroll</b> and locked.</p>
          <div className="actions">
            <button className="btn primary" disabled={busy} onClick={createBatch}>{busy ? 'Working…' : 'Create batch and download'}</button>
            <button className="btn" onClick={() => setConfirm(false)}>Cancel</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
