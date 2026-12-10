import { useState } from 'react';
import { db, must, friendly } from '../../../lib/supabase.js';
import { today as todayFn } from '../../../lib/dates.js';
import { ErrorNote, Modal, PdfReady } from '../../../components/ui.jsx';
import Icon from '../../../components/hj/Icon.jsx';
import { PickLink } from '../../../components/hj/HistoryFilters.jsx';
import { presetRange } from '../../../components/hj/FilterPanel.jsx';
import { parseTopic, meetingTypes } from '../../../lib/safety.js';
import { SafetyPage, useJobs, useRecorders } from '../common.jsx';
import { meetingReports } from '../Meetings.jsx';
import TemplateMenu, { DateRangeRow, freshRange } from './TemplateMenu.jsx';

const REPORT = 'safety-meeting-details';
const BUILT_IN = 'All Meeting Details';
const defaults = (today) => ({ range: { preset: 'thisMonth', ...presetRange('thisMonth', today) }, jobs: [], recorders: [], types: [] });

// Meetings in the range that match the template's Jobs / Recorders / Types.
export function pickMeetings(meetings, f) {
  const recs = (f.recorders || []).map((r) => r.toLowerCase());
  return meetings.filter((m) => (!f.jobs?.length || f.jobs.includes(m.job_number || ''))
    && (!recs.length || recs.includes(String(m.created_by || '').toLowerCase()))
    && (!f.types?.length || f.types.includes(parseTopic(m.topic).type || 'Meeting')));
}

// /safety/reports/meeting-details: every meeting in the range as one PDF.
export default function MeetingDetails() {
  const today = todayFn();
  const [f, setF] = useState(() => defaults(today));
  const [tpl, setTpl] = useState(BUILT_IN);
  const [filters, setFilters] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [pdf, setPdf] = useState(null);
  const jobs = useJobs();
  const rec = useRecorders();

  async function run() {
    setErr(''); setMsg(''); setBusy(true);
    try {
      let q = db.from('safety_meeting').select('*').order('meeting_date').limit(2000);
      if (f.range.from) q = q.gte('meeting_date', f.range.from);
      if (f.range.to) q = q.lte('meeting_date', f.range.to);
      const list = pickMeetings(must(await q), f);
      if (!list.length) { setMsg('No meetings in these dates.'); return; }
      const { meetingReportPdf, showPdf } = await import('../../../lib/pdf.js');
      setPdf(showPdf(meetingReportPdf(await meetingReports(list, { jobText: jobs.text })), 'Meeting Details.pdf'));
      setMsg(`${list.length} meeting${list.length === 1 ? '' : 's'} in the PDF.`);
    } catch (e) {
      setErr(friendly(e));
    } finally { setBusy(false); }
  }
  const active = [f.jobs.length && `${f.jobs.length} job(s)`, f.recorders.length && `${f.recorders.length} recorder(s)`, f.types.length && f.types.join(', ')].filter(Boolean);

  return (
    <SafetyPage title="Meeting Details Report">
      <section className="panel sf-report-card" aria-label="Report options">
        <div className="sf-kvrow">
          <TemplateMenu report={REPORT} builtIn={BUILT_IN} current={f} name={tpl} setName={setTpl} menuLabel="Options" selectClass="sf-wide-select"
            onPick={(n, v) => setF(v ? { ...defaults(today), ...v, range: freshRange(v.range, today) } : defaults(today))}
            extra={[{ label: 'Filters…', onClick: () => setFilters(true) }]} />
        </div>
        <div className="sf-kvrow">
          <DateRangeRow value={f.range} onChange={(range) => setF({ ...f, range })} today={today} />
          <span className="hj-grow" />
          <button type="button" className="btn hj-btn outline" onClick={() => { setTpl(BUILT_IN); setF(defaults(today)); setMsg(''); setPdf(null); }}><Icon name="close" size={12} /> Cancel</button>
          <button type="button" className="btn hj-btn run" onClick={run} disabled={busy}>{busy ? 'Running…' : 'Run Report'}</button>
        </div>
        {active.length > 0 && <p className="small muted">Filters: {active.join(' · ')}</p>}
      </section>
      <ErrorNote error={err} />
      {msg && <p className="small" role="status">{msg}</p>}
      <PdfReady pdf={pdf} onClose={() => setPdf(null)} />
      {filters && (
        <Modal title="Filters" onClose={() => setFilters(false)} className="sf-modal">
          <FilterFields f={f} jobs={jobs} rec={rec} onSave={(x) => { setF({ ...f, ...x }); setFilters(false); }} onClose={() => setFilters(false)} />
        </Modal>
      )}
    </SafetyPage>
  );
}

function FilterFields({ f, jobs, rec, onSave, onClose }) {
  const [d, setD] = useState({ jobs: f.jobs, recorders: f.recorders, types: f.types });
  const types = [...meetingTypes([]), 'Meeting'].map((t) => [t, t]);
  return (
    <>
      <div className="stack">
        <PickLink label="Jobs" options={jobs.options} value={d.jobs} onChange={(v) => setD({ ...d, jobs: v })} />
        <PickLink label="Recorders" options={rec.options} value={d.recorders} onChange={(v) => setD({ ...d, recorders: v })} />
        <PickLink label="Types" options={types} value={d.types} onChange={(v) => setD({ ...d, types: v })} />
      </div>
      <div className="sf-modal-foot">
        <button type="button" className="btn hj-btn outline" onClick={onClose}><Icon name="close" size={12} /> Cancel</button>
        <button type="button" className="btn hj-btn run" onClick={() => onSave(d)}><Icon name="check" size={12} /> OK</button>
      </div>
    </>
  );
}
