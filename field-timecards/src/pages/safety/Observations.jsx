import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { db, must, friendly } from '../../lib/supabase.js';
import { niceTime, today } from '../../lib/dates.js';
import { useLoad, ErrorNote, JobPicker } from '../../components/ui.jsx';
import { Spinner } from '../../components/hj/Feedback.jsx';
import HistoryFilters, { useHistoryFilters, HISTORY_PRESETS } from '../../components/hj/HistoryFilters.jsx';
import HistoryTable from '../../components/hj/HistoryTable.jsx';
import { OBSERVATION_KINDS, label } from '../../lib/safety.js';
import {
  filterHistory, recorderName, shortDate, shortTime, splitObservation, observationLine, quickKind, OBS_CAUSES, OBS_TYPES,
} from '../../lib/safetyData.js';
import { SafetyPage, Select, useRecorders, useJobs, sameEmail, filterLine } from './common.jsx';

const ADVANCED = [{ key: 'kinds', label: 'Kind', options: OBSERVATION_KINDS }];

// /safety/observations: TACCon's observation feed (with comments), plus a Table view in the
// HCSS history chrome. Anyone posts.
export default function Observations({ me }) {
  const f = useHistoryFilters({ defaultPreset: 'last7', advanced: ADVANCED });
  const v = f.value;
  const view = f.params.get('view') === 'table' ? 'table' : 'feed';
  const setView = (x) => { const p = new URLSearchParams(f.params); if (x === 'table') p.set('view', 'table'); else p.delete('view'); f.setParams(p); };
  const [form, setForm] = useState({ kind: 'observation', body: '' });
  const [err, setErr] = useState('');
  const [open, setOpen] = useState(null);
  const list = useLoad(async () => must(await db.from('safety_observation').select('*').order('observed_at', { ascending: false }).limit(2000)), []);
  const rec = useRecorders();
  const jobs = useJobs((list.data || []).map((o) => o.job_number));
  const rows = filterHistory(list.data || [], v, { date: (o) => o.observed_at, job: (o) => o.job_number || '', recorder: (o) => o.created_by })
    .filter((o) => !v.kinds.length || v.kinds.includes(o.kind));
  const ids = rows.map((o) => o.id);
  const comments = useLoad(async () => (ids.length
    ? must(await db.from('safety_observation_comment').select('*').in('observation_id', ids).order('created_at'))
    : []), [ids.join(',')]);
  const countOf = (id) => (comments.data || []).filter((c) => c.observation_id === id).length;
  // A post goes on the job when exactly one job is picked in the Jobs filter.
  const job = v.jobs.length === 1 ? v.jobs[0] : null;

  async function post(e) {
    e.preventDefault();
    setErr('');
    if (!form.body.trim()) { setErr('Write what you saw.'); return; }
    const { error } = await db.from('safety_observation').insert({ kind: form.kind, body: form.body.trim(), job_number: job });
    if (error) { setErr(friendly(error)); return; }
    setForm({ kind: form.kind, body: '' });
    list.reload();
  }
  async function remove(o) {
    if (!window.confirm('Delete this observation?')) return;
    const { error } = await db.from('safety_observation').delete().eq('id', o.id);
    if (error) setErr(friendly(error)); else list.reload();
  }
  const cols = [
    { key: 'observed_at', label: 'Date', render: (r) => <span className="sf-dt">{shortDate(r.observed_at)}<small>{shortTime(r.observed_at)}</small></span>, csv: (r) => niceTime(r.observed_at) },
    { key: 'job', label: 'Job', get: (r) => jobs.text(r.job_number) },
    { key: 'kind', label: 'Kind', get: (r) => label(OBSERVATION_KINDS, r.kind) },
    { key: 'body', label: 'Description', render: (r) => { const t = splitObservation(r.body).text; return <span className="sf-trunc wide" title={t}>{t}</span>; }, get: (r) => splitObservation(r.body).text },
    { key: 'recorder', label: 'Recorder', get: (r) => recorderName(r.created_by, rec.names) },
    { key: 'comments', label: 'Comments', num: true, get: (r) => countOf(r.id) },
  ];

  return (
    <SafetyPage title="Observations">
      <HistoryFilters dateLabel="Observation Date Range" value={v} defaults={f.defaults} onApply={f.apply} advanced={ADVANCED}
        basic={[{ key: 'jobs', label: 'Jobs', options: jobs.options }, { key: 'recorders', label: 'Recorders', options: rec.options }]} />
      <form className="panel stack sf-form" onSubmit={post} aria-label="New observation">
        <h2>New observation{job ? ` · ${job}` : ''}</h2>
        <div className="sf-row">
          <label>Kind <Select value={form.kind} onChange={(kind) => setForm({ ...form, kind })} options={OBSERVATION_KINDS} aria-label="Kind" /></label>
        </div>
        <label>What did you see?
          <textarea rows={3} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
        </label>
        {!job && <p className="small muted">Pick one job in the Jobs filter to tie it to that job, or post it company-wide. On a phone, use <Link to="/safety/observe">Quick observation</Link>.</p>}
        <div className="actions"><button className="btn primary">Post observation</button></div>
      </form>
      <div className="sf-view-toggle" role="group" aria-label="View">
        <button type="button" className={view === 'table' ? 'on' : ''} aria-pressed={view === 'table'} onClick={() => setView('table')}>Table</button>
        <button type="button" className={view === 'feed' ? 'on' : ''} aria-pressed={view === 'feed'} onClick={() => setView('feed')}>Feed</button>
      </div>
      <ErrorNote error={err || list.error || comments.error} />
      {view === 'table' ? (
        <HistoryTable title="Observations" fileName="observations" subtitle={filterLine(v, HISTORY_PRESETS)} columns={cols} rows={rows}
          loading={list.loading} initialSort={{ key: 'observed_at', dir: 'desc' }} />
      ) : list.loading ? <Spinner /> : !rows.length ? <p className="muted">No observations in these dates.</p> : (
        <ul className="sf-feed">
          {rows.map((o) => {
            const mine = (comments.data || []).filter((c) => c.observation_id === o.id);
            const canDel = me.isOffice || me.isSafety || sameEmail(o.created_by, me.email);
            return (
              <li key={o.id} className="panel sf-item">
                <div className="sf-item-head">
                  <span className={`tag sf-kind-${o.kind}`}>{label(OBSERVATION_KINDS, o.kind)}</span>
                  {o.job_number && <b>{o.job_number}</b>}
                  <span className="small muted">{o.created_by} · {niceTime(o.observed_at)}</span>
                  {canDel && <button type="button" className="hj-link-btn sf-del" onClick={() => remove(o)}>Delete</button>}
                </div>
                <ObservationBody body={o.body} />
                <button type="button" className="hj-link-btn" onClick={() => setOpen(open === o.id ? null : o.id)}>
                  {mine.length ? `${mine.length} comment${mine.length > 1 ? 's' : ''}` : 'Comment'}
                </button>
                {open === o.id && <Comments obs={o} rows={mine} me={me} onChange={comments.reload} />}
              </li>
            );
          })}
        </ul>
      )}
    </SafetyPage>
  );
}

// The description, with rating / cause / type (from the quick form) as small tags.
function ObservationBody({ body }) {
  const o = splitObservation(body);
  return (
    <>
      <p className="sf-body">{o.text}</p>
      {(o.rating || o.cause || o.type) && (
        <p className="small muted">{[o.rating ? `Rating ${o.rating}/5` : '', o.cause, o.type].filter(Boolean).join(' · ')}</p>
      )}
    </>
  );
}

function Comments({ obs, rows, me, onChange }) {
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  async function add(e) {
    e.preventDefault();
    if (!text.trim()) return;
    const { error } = await db.from('safety_observation_comment').insert({ observation_id: obs.id, body: text.trim() });
    if (error) setErr(friendly(error)); else { setText(''); onChange(); }
  }
  async function remove(c) {
    const { error } = await db.from('safety_observation_comment').delete().eq('id', c.id);
    if (error) setErr(friendly(error)); else onChange();
  }
  return (
    <div className="sf-comments">
      {rows.map((c) => (
        <p key={c.id} className="small"><b>{c.created_by}</b> <span className="muted">{niceTime(c.created_at)}</span><br />{c.body}
          {(me.isOffice || sameEmail(c.created_by, me.email)) && <> <button type="button" className="hj-link-btn" onClick={() => remove(c)}>Delete</button></>}
        </p>
      ))}
      <form className="sf-row" onSubmit={add}>
        <input aria-label="Comment" placeholder="Add a comment" value={text} onChange={(e) => setText(e.target.value)} className="grow" />
        <button className="btn">Add</button>
      </form>
      <ErrorNote error={err} />
    </div>
  );
}


// /safety/observe: phone-first, one screen, no side menu. Opened from the QR code (?job=).
const nowTime = () => new Date().toLocaleTimeString('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit' });
const RATE_LABEL = ['', 'Very poor', 'Poor', 'Fair', 'Good', 'Very good'];

export function QuickObservation({ job: startJob = null, bare = false, formId, onAll, onSent } = {}) {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const start = () => ({ positive: false, body: '', date: today(), time: nowTime(), rating: 0, cause: OBS_CAUSES[0], type: OBS_TYPES[0] });
  const [f, setF] = useState(start);
  const [job, setJob] = useState(params.get('job') ? { job_number: params.get('job') } : startJob);
  // bare: inside the Field App (no Safety page title); onAll replaces the All observations link.
  const Page = bare ? BarePage : SafetyPage;
  const all = () => (onAll ? onAll() : nav('/safety/observations'));
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  async function post(e) {
    e.preventDefault();
    setErr('');
    if (!job) { setErr('Select a job.'); return; }
    if (!f.date || !f.time) { setErr('Enter the date and time.'); return; }
    if (!f.body.trim()) { setErr('Describe what you saw.'); return; }
    setBusy(true);
    const body = f.body.trim() + observationLine({ rating: f.rating || null, cause: f.positive ? '' : f.cause, type: f.positive ? '' : f.type });
    const { error } = await db.from('safety_observation').insert({
      kind: quickKind(f.positive, f.type), body, job_number: job.job_number, observed_at: new Date(`${f.date}T${f.time}`).toISOString(),
    });
    setBusy(false);
    if (error) setErr(friendly(error)); else { setDone(true); onSent?.(); }
  }
  if (done) {
    return (
      <Page title="Safety Observation" className="sf-quick">
        <section className="panel sf-quick-done" role="status">
          <h2>Thanks — observation sent</h2>
          <div className="actions">
            <button type="button" className="btn primary" onClick={() => { setF(start()); setDone(false); }}>Send another</button>
            <button type="button" className="btn" onClick={all}>All observations</button>
          </div>
        </section>
      </Page>
    );
  }
  return (
    <Page title="Safety Observation" className="sf-quick">
      <form id={formId} className="panel stack sf-form" onSubmit={post} aria-label="Quick observation">
        <label>Job <i className="sf-req-text">(required)</i> <JobPicker value={job} onChange={setJob} placeholder="Select a Job" /></label>
        <div className="sf-row">
          <label>Date <i className="sf-req-text">(required)</i><input type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} /></label>
          <label>Time <i className="sf-req-text">(required)</i><input type="time" value={f.time} onChange={(e) => set({ time: e.target.value })} /></label>
        </div>
        <div className="sf-field">
          <span className="sf-field-label">Is this a negative or positive observation?</span>
          <div className="sf-toggle" role="group" aria-label="Negative or positive">
            <button type="button" aria-pressed={!f.positive} className={!f.positive ? 'on bad' : ''} onClick={() => set({ positive: false })}>Negative</button>
            <button type="button" aria-pressed={f.positive} className={f.positive ? 'on' : ''} onClick={() => set({ positive: true })}>Positive</button>
          </div>
        </div>
        <label>Describe what you saw: <i className="sf-req-text">(required)</i><textarea rows={5} value={f.body} onChange={(e) => set({ body: e.target.value })} /></label>
        <div className="sf-field">
          <span className="sf-field-label">How would you rate this?</span>
          <div className="sf-rate" role="group" aria-label="Rating">
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" className={`r${n}${f.rating === n ? ' on' : ''}`} aria-pressed={f.rating === n} aria-label={`${n} of 5, ${RATE_LABEL[n]}`}
                onClick={() => set({ rating: f.rating === n ? 0 : n })}>{n}</button>
            ))}
          </div>
        </div>
        {!f.positive && (
          <div className="sf-row">
            <label className="grow">Select a cause:<Select value={f.cause} onChange={(cause) => set({ cause })} options={OBS_CAUSES.map((c) => [c, c])} aria-label="Select a cause" /></label>
            <label className="grow">Select a type:<Select value={f.type} onChange={(type) => set({ type })} options={OBS_TYPES.map((c) => [c, c])} aria-label="Select a type" /></label>
          </div>
        )}
        <ErrorNote error={err} />
        <div className="actions">
          <button className="btn primary sf-big-btn" disabled={busy}>{busy ? 'Sending…' : 'Send observation'}</button>
          <button type="button" className="btn" onClick={all}>All observations</button>
        </div>
      </form>
    </Page>
  );
}

function BarePage({ className = '', children }) {
  return <div className={`sf-page ${className}`.trim()}>{children}</div>;
}
