import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { db, must, rpc, friendly } from '../lib/supabase.js';
import { useSession } from '../lib/session.jsx';
import { today, addDays, weekStartOf, niceDate } from '../lib/dates.js';
import { hrs, toCsv, download } from '../lib/csv.js';
import { Status, JobPicker, ErrorNote, STATUS_LABEL } from '../components/ui.jsx';
import { loadForemen, whereForeman } from '../lib/foremen.js';
import { Spinner } from '../components/hj/Feedback.jsx';

const ALL = ['draft', 'submitted', 'approved', 'sent_to_payroll'];

// HeavyJob time card list order: Date, Foreman, Job, Job Description, Shift, Status, Hours.
export const LIST_COLUMNS = [
  ['date', 'Date'], ['foreman', 'Foreman'], ['job', 'Job'], ['job_name', 'Job Description'],
  ['shift', 'Shift'], ['status', 'Status'], ['hours', 'Labor Hours'],
];

export default function CardList() {
  const { weekStart } = useSession();
  const ws = weekStartOf(today(), weekStart);
  // ?status= comes from the dashboard, which looks back 60 days.
  const [params] = useSearchParams();
  const wanted = params.get('status');
  const [from, setFrom] = useState(wanted ? addDays(today(), -60) : ws);
  const [to, setTo] = useState(wanted ? today() : addDays(ws, 6));
  const [job, setJob] = useState(null);
  const [foreman, setForeman] = useState('');
  const [statuses, setStatuses] = useState(new Set(wanted === 'rejected' ? [] : [ALL.includes(wanted) ? wanted : 'submitted']));
  const [rejected, setRejected] = useState(!wanted || wanted === 'rejected');
  const [foremen, setForemen] = useState([]);
  const [rows, setRows] = useState(null);
  const [sel, setSel] = useState(new Set());
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    loadForemen().then(setForemen, (e) => setErr(friendly(e)));
  }, []);

  async function load() {
    setErr(''); setRows(null); setSel(new Set());
    const st = [...statuses, ...(rejected ? ['rejected'] : [])];
    let q = db.from('time_card')
      .select('id,job_number,job_name,work_date,shift,foreman_name,foreman_email,status,submitted_at,approved_by,reject_reason,card_hours(hours,card_employee_id)')
      .gte('work_date', from).lte('work_date', to)
      .order('work_date', { ascending: false }).order('foreman_name').order('job_number')
      .limit(1000);
    if (st.length) q = q.in('status', st);
    if (job) q = q.eq('job_number', job.job_number);
    q = whereForeman(q, foremen.find((f) => f.foreman_key === foreman));
    try { setRows(must(await q)); } catch (e) { setErr(friendly(e)); setRows([]); }
  }
  useEffect(() => { load(); }, [from, to, job?.job_number, foreman, [...statuses].join(), rejected]);

  const setWeek = (d) => { const s = weekStartOf(d, weekStart); setFrom(s); setTo(addDays(s, 6)); };
  const toggleStatus = (s) => setStatuses((x) => { const n = new Set(x); n.has(s) ? n.delete(s) : n.add(s); return n; });
  const labor = (c) => c.card_hours.filter((h) => h.card_employee_id).reduce((s, h) => s + Number(h.hours), 0);
  const submittedSel = (rows || []).filter((r) => sel.has(r.id) && r.status === 'submitted');

  async function approveSelected() {
    setBusy(true); setErr('');
    const fails = [];
    for (const r of submittedSel) {
      try { await rpc('approve_card', { p_card: r.id }); } catch (e) { fails.push(`${r.job_number} ${r.work_date}: ${friendly(e)}`); }
    }
    if (fails.length) setErr(fails.join('\n'));
    setBusy(false);
    load();
  }

  function exportList() {
    download(`time_cards_${from}_${to}.csv`, toCsv(rows, [
      { label: 'Date', key: 'work_date' }, { label: 'Shift', key: 'shift' }, { label: 'Job', key: 'job_number' },
      { label: 'Job name', key: 'job_name' }, { label: 'Foreman', key: 'foreman_name' },
      { label: 'Status', get: (r) => STATUS_LABEL[r.status] }, { label: 'Labor hours', get: labor },
    ]));
  }

  return (
    <div className="page">
      <div className="page-head"><h1>Time cards</h1></div>
      <section className="panel filters">
        <div className="filter-row">
          <label>From<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label>To<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          <div className="seg small">
            <button onClick={() => setWeek(addDays(from, -7))}>◀ Week</button>
            <button onClick={() => setWeek(today())}>This pay week</button>
            <button onClick={() => setWeek(addDays(from, 7))}>Week ▶</button>
          </div>
        </div>
        <div className="filter-row">
          <label className="grow">Job<JobPicker value={job} onChange={setJob} /></label>
          {job && <button className="btn small ghost" onClick={() => setJob(null)}>Clear job</button>}
          <label>Foreman
            <select value={foreman} onChange={(e) => setForeman(e.target.value)}>
              <option value="">All</option>
              {foremen.map((f) => <option key={f.foreman_key} value={f.foreman_key}>{f.foreman_name}{f.superintendent_code ? ` (${f.superintendent_code})` : ''}</option>)}
            </select>
          </label>
        </div>
        <div className="filter-row chips">
          {ALL.map((s) => (
            <label key={s} className={`chip ${statuses.has(s) ? 'on' : ''}`}>
              <input type="checkbox" hidden checked={statuses.has(s)} onChange={() => toggleStatus(s)} />{STATUS_LABEL[s]}
            </label>
          ))}
          <label className={`chip ${rejected ? 'on' : ''}`}><input type="checkbox" hidden checked={rejected} onChange={(e) => setRejected(e.target.checked)} />Include rejected</label>
        </div>
      </section>

      <ErrorNote error={err} />
      <div className="actions">
        <button className="btn primary" disabled={busy || !submittedSel.length} onClick={approveSelected}>Approve selected ({submittedSel.length})</button>
        <button className="btn" disabled={!rows?.length} onClick={exportList}>Download list</button>
        <span className="muted small">{rows ? `${rows.length} cards · ${hrs(rows.reduce((s, r) => s + labor(r), 0)) || 0} labor hours` : ''}</span>
      </div>

      {rows === null ? <Spinner /> : rows.length === 0 ? <p className="muted">No cards match.</p> : (
        <div className="grid-scroll">
          <table className="data" aria-label="Time cards">
            <thead>
              <tr>
                <th><input type="checkbox" aria-label="Select all" checked={sel.size > 0 && sel.size === rows.length} onChange={(e) => setSel(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} /></th>
                {LIST_COLUMNS.map(([k, l]) => <th key={k} className={k === 'hours' ? 'num' : undefined}>{l}</th>)}<th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td><input type="checkbox" aria-label={`Select ${r.job_number} ${r.work_date}`} checked={sel.has(r.id)} onChange={() => setSel((s) => { const n = new Set(s); n.has(r.id) ? n.delete(r.id) : n.add(r.id); return n; })} /></td>
                  <td className="nowrap"><Link to={`/card/${r.id}`}>{niceDate(r.work_date)}</Link></td>
                  <td>{r.foreman_name}</td>
                  <td><b>{r.job_number}</b></td>
                  <td className="small">{r.job_name}</td>
                  <td>{r.shift || 1}</td>
                  <td><Status value={r.status} />{r.status === 'rejected' && <div className="small error-text">{r.reject_reason}</div>}</td>
                  <td className="num">{hrs(labor(r)) || '0'}</td>
                  <td><Link className="btn small" to={`/card/${r.id}`}>Open</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
