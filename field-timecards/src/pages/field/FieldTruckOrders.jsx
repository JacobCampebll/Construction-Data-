import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { db, must, friendly } from '../../lib/supabase.js';
import { useMyCapabilities } from '../../lib/capabilities.js';
import { today as todayFn, niceDate, niceTime } from '../../lib/dates.js';
import { TRUCK_STATUS, TRUCK_OPEN, truckNext, truckRow, truckMovePatch, canEditTruck, localTime } from '../../lib/fieldOps.js';
import { ErrorNote } from '../../components/ui.jsx';
import Icon from '../../components/hj/Icon.jsx';
import SelectJobModal from '../../components/hj/SelectJobModal.jsx';
import { useField } from '../../components/field/context.js';
import FieldPageHeader from '../../components/field/FieldPageHeader.jsx';
import { Selector } from '../../components/field/PickSheet.jsx';
import { jobLine } from './FieldMeetings.jsx';
import { Seg } from './FieldRequestsCommon.jsx';

const TABLE = 'truck_order';
const LIST = '/field/truck-orders';
const same = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();
const num = (v) => (v == null || v === '' ? '' : Number(v).toLocaleString('en-US'));

/*
 * Truck Orders (Field App): the same truck_order rows, rules and status steps as the desktop
 * Requests page. The list (this job or all jobs; from a date, or every open order), a new order
 * (/field/truck-orders/new) and one order to view or update (/field/truck-orders/:id).
 */
export default function FieldTruckOrders() {
  const { id } = useParams();
  return id ? <TruckEditor key={id} id={id} /> : <TruckList />;
}

function TruckList() {
  const f = useField();
  const nav = useNavigate();
  const [scope, setScope] = useState(f.job ? 'job' : 'all');
  const [when, setWhen] = useState('from');
  const [from, setFrom] = useState(f.date || todayFn());
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [tick, setTick] = useState(0);
  const jobNo = scope === 'job' ? f.job?.job_number || null : null;
  useEffect(() => {
    let live = true;
    setErr('');
    (async () => {
      let q = db.from(TABLE).select('*');
      q = when === 'open' ? q.in('status', TRUCK_OPEN) : q.gte('order_date', from);
      q = q.order('order_date').order('needed_at').limit(500);
      if (jobNo) q = q.eq('job_number', jobNo);
      try { const r = must(await q); if (live) setRows(r || []); } catch (e) { if (live) { setRows([]); setErr(friendly(e)); } }
    })();
    return () => { live = false; };
  }, [jobNo, when, from, tick, f.refreshKey]);
  const shown = when === 'open' ? (rows || []).filter((t) => TRUCK_OPEN.includes(t.status)) : rows || [];
  const tons = shown.reduce((s, t) => s + (Number(t.tons) || 0), 0);
  const trucks = shown.reduce((s, t) => s + (Number(t.truck_count) || 0), 0);

  return (
    <div className="fa-page fa-requests fa-trucks">
      <FieldPageHeader title="Truck Orders" actions={[
        { key: 'refresh', label: 'Refresh', icon: 'refresh', onClick: () => { setTick((x) => x + 1); f.refresh(); } },
        { key: 'new', label: 'New Order', icon: 'plus', onClick: () => nav(`${LIST}/new`) },
      ]} />
      <div className="fa-seg-row fa-req-filters">
        <span className="fa-req-context" data-testid="job-context">{jobNo ? `Job ${jobLine(jobNo, f)}` : 'All Jobs'}</span>
        {f.job && <Seg label="Jobs" value={scope} onChange={setScope} options={[['job', 'This Job'], ['all', 'All Jobs']]} />}
        <Seg label="Show" value={when} onChange={setWhen} options={[['from', 'From Date'], ['open', 'All Open']]} />
        {when === 'from' && (
          <label className="fa-req-field fa-req-date"><span>From</span><input type="date" aria-label="From date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
        )}
      </div>
      <div className="fa-body">
        <ErrorNote error={err} />
        {rows === null ? <p className="fa-muted">Loading…</p> : !shown.length ? <p className="fa-empty">{when === 'open' ? 'No Open Truck Orders' : 'No Truck Orders From This Date'}</p> : (
          <>
            <p className="fa-muted fa-req-totals" data-testid="truck-totals">{shown.length} order{shown.length === 1 ? '' : 's'} · {num(tons)} tons · {num(trucks)} trucks</p>
            <ul className="fa-list fa-req-list" aria-label="Truck orders">
              {shown.map((t) => (
                <li key={t.id}>
                  <button type="button" className="fa-row fa-req-row" onClick={() => nav(`${LIST}/${t.id}`)}>
                    <span className="fa-req-main">
                      <span className="fa-req-title"><b>{niceDate(t.order_date)}{t.needed_at ? ` · ${niceTime(t.needed_at)}` : ''}</b>
                        <span className={`fa-req-chip t-${t.status}`}>{TRUCK_STATUS[t.status]}</span>
                      </span>
                      <span className="fa-req-desc">
                        {[t.tons != null && `${num(t.tons)} tons`, t.truck_count != null && `${num(t.truck_count)} trucks`, t.mix_code && `Mix ${t.mix_code}`, t.plant_site, t.hauler && `Hauler ${t.hauler}`].filter(Boolean).join(' · ')}
                      </span>
                      <span className="fa-muted fa-req-meta">Job {t.job_number}{t.phase_code ? ` · Phase ${t.phase_code}` : ''} · {t.requested_by}{t.notes ? ` · ${t.notes}` : ''}</span>
                    </span>
                    <Icon name="right" size={18} />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="fa-muted fa-req-note">Orders stay here for the office to confirm. They are not sent to ILS or dispatch automatically yet.</p>
      </div>
    </div>
  );
}

const FIELDS = [
  ['phase_code', 'Phase'], ['plant_site', 'Plant'], ['mix_code', 'Mix'],
];

function TruckEditor({ id }) {
  const f = useField();
  const nav = useNavigate();
  const me = useMyCapabilities();
  const isNew = id === 'new';
  const [row, setRow] = useState(isNew ? null : undefined);
  const [v, setV] = useState({ order_date: f.date || todayFn(), time: '07:00', phase_code: '', plant_site: '', mix_code: '', tons: '', truck_count: '', hauler: '', notes: '' });
  const [job, setJob] = useState(isNew ? f.job : null);
  const [pick, setPick] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));

  useEffect(() => {
    if (isNew) return undefined;
    let live = true;
    (async () => {
      try {
        const t = must(await db.from(TABLE).select('*').eq('id', id).maybeSingle());
        if (!live) return;
        setRow(t || null);
        if (t) {
          const s = (x) => (x == null ? '' : String(x));
          setV({ order_date: t.order_date || '', time: localTime(t.needed_at), phase_code: s(t.phase_code), plant_site: s(t.plant_site), mix_code: s(t.mix_code), tons: s(t.tons), truck_count: s(t.truck_count), hauler: s(t.hauler), notes: s(t.notes) });
          setJob({ job_number: t.job_number, job_name: f.job?.job_number === t.job_number ? f.job.job_name : '' });
        }
      } catch (e) { if (live) { setRow(null); setErr(friendly(e)); } }
    })();
    return () => { live = false; };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const editable = canEditTruck(row, { isOffice: me.isOffice, email: me.email });

  async function save() {
    const { row: data, error } = truckRow(v, job?.job_number);
    if (error) { setErr(error); return; }
    setBusy(true); setErr('');
    try {
      if (isNew) must(await db.from(TABLE).insert(data));
      else must(await db.from(TABLE).update(data).eq('id', id));
      f.notify(isNew ? 'Truck order placed' : 'Truck order saved');
      nav(LIST);
    } catch (e) { setErr(friendly(e)); }
    setBusy(false);
  }

  async function move(status) {
    setBusy(true); setErr('');
    try {
      must(await db.from(TABLE).update(truckMovePatch(status, me.email)).eq('id', id));
      f.notify(`Truck order: ${TRUCK_STATUS[status]}`);
      nav(LIST);
    } catch (e) { setErr(friendly(e)); }
    setBusy(false);
  }

  const title = isNew ? 'New Truck Order' : 'Truck Order';
  const header = (actions = []) => <FieldPageHeader back={{ label: 'Truck Orders', to: LIST }} title={title} actions={actions} />;
  if (row === undefined) return <div className="fa-page fa-requests">{header()}<div className="fa-body"><p className="fa-muted">Loading…</p></div></div>;
  if (!isNew && !row) return <div className="fa-page fa-requests">{header()}<div className="fa-body"><ErrorNote error={err} /><p className="fa-empty">Truck order not found</p></div></div>;

  const steps = row ? truckNext(row, { isOffice: me.isOffice, mine: same(row.requested_by, me.email) }) : [];
  const input = (k, l, p = {}) => (
    <label key={k} className="fa-group-col">
      <span className="fa-field-label">{l}</span>
      {editable ? <input aria-label={l} value={v[k]} onChange={set(k)} {...p} /> : <span>{v[k] || '—'}</span>}
    </label>
  );
  return (
    <div className="fa-page fa-requests fa-truck-edit">
      {header(editable ? [{ key: 'save', label: isNew ? 'Send' : 'Save', icon: isNew ? 'plane' : 'check', disabled: busy, onClick: save }] : [])}
      <div className="fa-body fa-form-body">
        {row && (
          <p className="fa-req-status">
            <span className={`fa-req-chip t-${row.status}`}>{TRUCK_STATUS[row.status]}</span>
            <span className="fa-muted">Ordered by {row.requested_by}{row.confirmed_by ? ` · Confirmed by ${row.confirmed_by}` : ''}</span>
          </p>
        )}
        <ErrorNote error={err} />
        <div className="fa-group">
          <div className="fa-group-col">
            <span className="fa-field-label">Job*</span>
            {editable
              ? <Selector label="Job" prompt="Select Job" value={job ? jobLine(job.job_number, { job }) : ''} onClick={() => setPick(true)} />
              : <span>{job ? jobLine(job.job_number, { job }) : ''}</span>}
          </div>
          <div className="fa-req-cols">
            {input('order_date', 'Date', { type: 'date' })}
            {input('time', 'First load', { type: 'time' })}
          </div>
          <div className="fa-req-cols">
            {FIELDS.map(([k, l]) => input(k, l))}
          </div>
          <div className="fa-req-cols">
            {input('tons', 'Tons', { type: 'number', min: '0', step: '0.5', inputMode: 'decimal' })}
            {input('truck_count', 'Trucks', { type: 'number', min: '0', step: '1', inputMode: 'numeric' })}
            {input('hauler', 'Hauler')}
          </div>
          {input('notes', 'Notes')}
        </div>
        {steps.length > 0 && (
          <div className="fa-req-steps" role="group" aria-label="Change status">
            {steps.map(([to, text]) => <button key={to} type="button" className="fa-btn" disabled={busy} onClick={() => move(to)}>{text}</button>)}
          </div>
        )}
        {isNew && <button type="button" className="fa-btn primary fa-req-submit" disabled={busy} onClick={save}>Place order</button>}
        <p className="fa-muted fa-req-note">Orders stay here for the office to confirm. They are not sent to ILS or dispatch automatically yet.</p>
      </div>
      {pick && <SelectJobModal only={f.myJobs?.length ? f.myJobs : null} onPick={(j) => { setJob(j); setPick(false); }} onClose={() => setPick(false)} />}
    </div>
  );
}
