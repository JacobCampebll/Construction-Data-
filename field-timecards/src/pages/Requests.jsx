import { useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { db, must, friendly } from '../lib/supabase.js';
import { useMyCapabilities } from '../lib/capabilities.js';
import { today, niceDate, niceTime } from '../lib/dates.js';
import { useLoad, ErrorNote, JobPicker } from '../components/ui.jsx';
import DataGrid from '../components/hj/DataGrid.jsx';
import { Spinner } from '../components/hj/Feedback.jsx';
import { label } from '../lib/safety.js';
import { REPAIR_PRIORITY, REPAIR_STATUS, TRUCK_STATUS, repairNext, truckNext, sortRepairs } from '../lib/fieldOps.js';

export const REQUEST_TABS = [['repairs', 'Repair Requests'], ['trucks', 'Truck Orders']];
const sameEmail = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();
const blank = (v) => (String(v ?? '').trim() || null);

function Select({ value, onChange, options, ...p }) {
  return <select value={value} onChange={(e) => onChange(e.target.value)} {...p}>{options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>;
}

// ---------------------------------------------------------------------------
// Repair requests: the field reports a problem on a unit; the shop works it.
// ---------------------------------------------------------------------------
function RepairsTab({ job, me }) {
  const isShop = me.isOffice || me.has('shop');
  const [show, setShow] = useState('open');
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState('');
  const [notes, setNotes] = useState({});
  const list = useLoad(async () => {
    let q = db.from('equipment_repair_request').select('*').order('reported_at', { ascending: false }).limit(500);
    if (job) q = q.eq('job_number', job.job_number);
    return must(await q);
  }, [job?.job_number]);
  const fleet = useLoad(async () => must(await db.from('equipment').select('id,equipment_no,description').eq('active', true).order('equipment_no').limit(5000)), []);
  const unit = (r) => {
    const e = (fleet.data || []).find((x) => x.id === r.equipment_id);
    return e ? `${e.equipment_no} ${e.description || ''}`.trim() : r.equipment_no || '';
  };
  const rows = sortRepairs(list.data).filter((r) => show === 'all' || !['done', 'cancelled'].includes(r.status));
  async function move(r, status) {
    setErr('');
    const closing = ['done', 'cancelled'].includes(status);
    const patch = { status, closed_at: closing ? new Date().toISOString() : null, closed_by: closing ? me.email : null };
    if (notes[r.id] != null) patch.shop_notes = blank(notes[r.id]);
    const { error } = await db.from('equipment_repair_request').update(patch).eq('id', r.id);
    if (error) setErr(friendly(error)); else list.reload();
  }
  async function saveNote(r) {
    const { error } = await db.from('equipment_repair_request').update({ shop_notes: blank(notes[r.id]) }).eq('id', r.id);
    if (error) setErr(friendly(error)); else list.reload();
  }
  return (
    <>
      <div className="actions compact">
        <label className="sf-inline">Show <Select value={show} onChange={setShow} options={[['open', 'Open'], ['all', 'All']]} aria-label="Show" /></label>
        {!adding && <button className="btn primary" onClick={() => setAdding(true)}>Report a problem</button>}
      </div>
      {adding && <RepairForm job={job} fleet={fleet.data || []} onDone={() => { setAdding(false); list.reload(); }} />}
      <ErrorNote error={err || list.error || fleet.error} />
      {list.loading ? <Spinner /> : !rows.length ? <p className="muted">No {show === 'open' ? 'open ' : ''}repair requests.</p> : (
        <ul className="sf-feed">
          {rows.map((r) => (
            <li key={r.id} className={`panel sf-item rq-${r.priority}`}>
              <div className="sf-item-head">
                <b>{unit(r)}</b>
                <span className={`tag rq-p-${r.priority}`}>{label(REPAIR_PRIORITY, r.priority)}</span>
                <span className={`tag rq-s-${r.status}`}>{REPAIR_STATUS[r.status]}</span>
                {r.job_number && <span className="small">Job {r.job_number}</span>}
                <span className="small muted">{r.reported_by} · {niceTime(r.reported_at)}</span>
              </div>
              <p className="sf-body">{r.problem}</p>
              {r.closed_at && <p className="small muted">{REPAIR_STATUS[r.status]} by {r.closed_by} {niceTime(r.closed_at)}</p>}
              {isShop ? (
                <label className="small">Shop notes
                  <textarea rows={2} value={notes[r.id] ?? r.shop_notes ?? ''} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} onBlur={() => notes[r.id] != null && notes[r.id] !== (r.shop_notes ?? '') && saveNote(r)} />
                </label>
              ) : r.shop_notes && <p className="small"><b>Shop:</b> {r.shop_notes}</p>}
              <div className="actions">
                {repairNext(r, { isShop, mine: sameEmail(r.reported_by, me.email) }).map(([to, text]) => (
                  <button key={to} className="btn small" onClick={() => move(r, to)}>{text}</button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function RepairForm({ job, fleet, onDone }) {
  const [pick, setPick] = useState(job);
  const [f, setF] = useState({ equipment_id: '', equipment_no: '', priority: 'normal', problem: '' });
  const [err, setErr] = useState('');
  async function save(e) {
    e.preventDefault();
    if (!f.equipment_id && !f.equipment_no.trim()) { setErr('Pick the unit or type its number.'); return; }
    if (!f.problem.trim()) { setErr('Describe the problem.'); return; }
    const eq = fleet.find((x) => x.id === f.equipment_id);
    const { error } = await db.from('equipment_repair_request').insert({
      equipment_id: f.equipment_id || null, equipment_no: eq?.equipment_no || blank(f.equipment_no),
      priority: f.priority, problem: f.problem.trim(), job_number: pick?.job_number || null,
    });
    if (error) setErr(friendly(error)); else onDone();
  }
  return (
    <form className="panel stack sf-form" onSubmit={save} aria-label="Report a problem">
      <h2>Report a problem on a unit</h2>
      <div className="sf-row">
        <label className="grow">Unit
          <select value={f.equipment_id} onChange={(e) => setF({ ...f, equipment_id: e.target.value })}>
            <option value="">Pick a unit…</option>
            {fleet.map((x) => <option key={x.id} value={x.id}>{x.equipment_no} {x.description}</option>)}
          </select>
        </label>
        {!f.equipment_id && <label>or unit # <input value={f.equipment_no} onChange={(e) => setF({ ...f, equipment_no: e.target.value })} /></label>}
        <label>Priority <Select value={f.priority} onChange={(v) => setF({ ...f, priority: v })} options={REPAIR_PRIORITY} aria-label="Priority" /></label>
      </div>
      <label className="grow">Job <JobPicker value={pick} onChange={setPick} placeholder="Job (optional)" /></label>
      <label>What's wrong <textarea rows={3} value={f.problem} onChange={(e) => setF({ ...f, problem: e.target.value })} /></label>
      <ErrorNote error={err} />
      <div className="actions"><button className="btn primary">Send to the shop</button><button type="button" className="btn" onClick={onDone}>Cancel</button></div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Truck / material orders from the field; the office confirms and fills them.
// ---------------------------------------------------------------------------
function TrucksTab({ job, me }) {
  const [from, setFrom] = useState(today());
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState('');
  const list = useLoad(async () => {
    let q = db.from('truck_order').select('*').gte('order_date', from).order('order_date').order('needed_at').limit(500);
    if (job) q = q.eq('job_number', job.job_number);
    return must(await q);
  }, [job?.job_number, from]);
  async function move(t, status) {
    setErr('');
    const { error } = await db.from('truck_order').update({ status, ...(status === 'confirmed' ? { confirmed_by: me.email } : {}) }).eq('id', t.id);
    if (error) setErr(friendly(error)); else list.reload();
  }
  const cols = [
    { key: 'order_date', label: 'Date', render: (r) => niceDate(r.order_date) },
    { key: 'needed_at', label: 'Needed', render: (r) => (r.needed_at ? niceTime(r.needed_at) : '') },
    { key: 'job_number', label: 'Job' },
    { key: 'phase_code', label: 'Phase' },
    { key: 'plant_site', label: 'Plant' },
    { key: 'mix_code', label: 'Mix' },
    { key: 'tons', label: 'Tons', num: true, total: 'sum' },
    { key: 'truck_count', label: 'Trucks', num: true, total: 'sum' },
    { key: 'hauler', label: 'Hauler' },
    { key: 'status', label: 'Status', render: (r) => <span className={`tag rq-t-${r.status}`}>{TRUCK_STATUS[r.status]}</span>, get: (r) => TRUCK_STATUS[r.status] },
    { key: 'requested_by', label: 'Ordered by' },
    { key: 'notes', label: 'Notes' },
    { key: 'act', label: '', get: () => '', render: (r) => (
      <span className="actions">{truckNext(r, { isOffice: me.isOffice, mine: sameEmail(r.requested_by, me.email) }).map(([to, text]) => (
        <button key={to} type="button" className="hj-link-btn" onClick={() => move(r, to)}>{text}</button>
      ))}</span>
    ) },
  ];
  return (
    <>
      <div className="actions compact">
        <label className="sf-inline">From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        {!adding && <button className="btn primary" onClick={() => setAdding(true)}>Order trucks</button>}
      </div>
      {adding && <TruckForm job={job} onDone={() => { setAdding(false); list.reload(); }} />}
      <ErrorNote error={err || list.error} />
      {list.loading ? <Spinner /> : <DataGrid columns={cols} rows={list.data || []} rowKey="id" totals exportName="truck_orders" emptyText="No truck orders from this date" />}
      <p className="small muted">Orders stay here for the office to confirm. They are not sent to ILS or dispatch automatically yet.</p>
    </>
  );
}

function TruckForm({ job, onDone }) {
  const [pick, setPick] = useState(job);
  const [f, setF] = useState({ order_date: today(), time: '07:00', phase_code: '', plant_site: '', mix_code: '', tons: '', truck_count: '', hauler: '', notes: '' });
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function save(e) {
    e.preventDefault();
    if (!pick) { setErr('Pick the job.'); return; }
    const n = (v) => (v === '' ? null : Number(v));
    const tons = n(f.tons); const trucks = n(f.truck_count);
    if ((tons != null && (Number.isNaN(tons) || tons < 0)) || (trucks != null && (!Number.isInteger(trucks) || trucks < 0))) { setErr('Tons and trucks must be 0 or more (trucks a whole number).'); return; }
    if (tons == null && trucks == null) { setErr('Enter tons, trucks or both.'); return; }
    const { error } = await db.from('truck_order').insert({
      job_number: pick.job_number, order_date: f.order_date,
      needed_at: f.time ? new Date(`${f.order_date}T${f.time}`).toISOString() : null,
      phase_code: blank(f.phase_code), plant_site: blank(f.plant_site), mix_code: blank(f.mix_code),
      tons, truck_count: trucks, hauler: blank(f.hauler), notes: blank(f.notes),
    });
    if (error) setErr(friendly(error)); else onDone();
  }
  return (
    <form className="panel stack sf-form" onSubmit={save} aria-label="Order trucks">
      <h2>Order trucks / material</h2>
      <div className="sf-row">
        <label className="grow">Job <JobPicker value={pick} onChange={setPick} placeholder="Job" /></label>
        <label>Date <input type="date" value={f.order_date} onChange={set('order_date')} /></label>
        <label>First load <input type="time" value={f.time} onChange={set('time')} /></label>
      </div>
      <div className="sf-row">
        <label>Phase <input value={f.phase_code} onChange={set('phase_code')} /></label>
        <label className="grow">Plant <input value={f.plant_site} onChange={set('plant_site')} /></label>
        <label>Mix <input value={f.mix_code} onChange={set('mix_code')} /></label>
      </div>
      <div className="sf-row">
        <label>Tons <input type="number" min="0" step="0.5" value={f.tons} onChange={set('tons')} /></label>
        <label>Trucks <input type="number" min="0" step="1" value={f.truck_count} onChange={set('truck_count')} /></label>
        <label className="grow">Hauler <input value={f.hauler} onChange={set('hauler')} /></label>
      </div>
      <label>Notes <input value={f.notes} onChange={set('notes')} /></label>
      <ErrorNote error={err} />
      <div className="actions"><button className="btn primary">Place order</button><button type="button" className="btn" onClick={onDone}>Cancel</button></div>
    </form>
  );
}

const TAB_BODY = { repairs: RepairsTab, trucks: TrucksTab };

// /requests/:tab
export default function Requests() {
  const { tab = 'repairs' } = useParams();
  const [params, setParams] = useSearchParams();
  const me = useMyCapabilities();
  const Body = TAB_BODY[tab];
  if (!Body) return <Navigate to="/requests/repairs" replace />;
  const jobNo = params.get('job') || '';
  const job = jobNo ? { job_number: jobNo, job_name: params.get('name') || '' } : null;
  const q = jobNo ? `?job=${encodeURIComponent(jobNo)}` : '';
  return (
    <div className="page rq-page">
      <div className="page-head"><h1>{REQUEST_TABS.find(([k]) => k === tab)[1]}</h1></div>
      <div className="hj-tabs" role="tablist" aria-label="Field requests">
        {REQUEST_TABS.map(([k, l]) => <Link key={k} role="tab" aria-selected={k === tab} className={k === tab ? 'on' : ''} to={`/requests/${k}${q}`}>{l}</Link>)}
      </div>
      <div className="live-bar" role="group" aria-label="Job">
        <label className="grow">Job
          <JobPicker value={job} onChange={(j) => setParams({ job: j.job_number, ...(j.job_name ? { name: j.job_name } : {}) })} placeholder="All jobs (pick one to filter)" />
        </label>
        {jobNo && <button type="button" className="hj-link-btn" onClick={() => setParams({})}>All jobs</button>}
      </div>
      {me.loading ? <Spinner /> : <Body key={`${tab}-${jobNo}`} job={job} me={me} />}
    </div>
  );
}
