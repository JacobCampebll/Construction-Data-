import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { db, must, friendly } from '../../lib/supabase.js';
import { useMyCapabilities } from '../../lib/capabilities.js';
import { niceTime } from '../../lib/dates.js';
import { label } from '../../lib/safety.js';
import {
  REPAIR_PRIORITY, REPAIR_STATUS, REPAIR_CLOSED, repairNext, sortRepairs, validateRepair, repairRow, repairMovePatch, canEditRepair,
} from '../../lib/fieldOps.js';
import { ErrorNote } from '../../components/ui.jsx';
import Icon from '../../components/hj/Icon.jsx';
import SelectJobModal from '../../components/hj/SelectJobModal.jsx';
import { useField } from '../../components/field/context.js';
import FieldPageHeader from '../../components/field/FieldPageHeader.jsx';
import { Selector } from '../../components/field/PickSheet.jsx';
import { jobLine } from './FieldMeetings.jsx';
import { Seg, UnitSheet, useFleet, unitText } from './FieldRequestsCommon.jsx';

const TABLE = 'equipment_repair_request';
const LIST = '/field/repair-requests';
const same = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();

/*
 * Repair Requests (Field App): the same equipment_repair_request rows, rules and status steps
 * as the desktop Requests page. The list (this job or all jobs, open or all), a new request
 * (/field/repair-requests/new) and one request to view or update (/field/repair-requests/:id).
 */
export default function FieldRepairRequests() {
  const { id } = useParams();
  return id ? <RepairEditor key={id} id={id} /> : <RepairList />;
}

function RepairList() {
  const f = useField();
  const nav = useNavigate();
  const { fleet } = useFleet();
  const [scope, setScope] = useState(f.job ? 'job' : 'all');
  const [show, setShow] = useState('open');
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [tick, setTick] = useState(0);
  const jobNo = scope === 'job' ? f.job?.job_number || null : null;
  useEffect(() => {
    let live = true;
    setErr('');
    (async () => {
      let q = db.from(TABLE).select('*').order('reported_at', { ascending: false }).limit(500);
      if (jobNo) q = q.eq('job_number', jobNo);
      try { const r = must(await q); if (live) setRows(r || []); } catch (e) { if (live) { setRows([]); setErr(friendly(e)); } }
    })();
    return () => { live = false; };
  }, [jobNo, tick, f.refreshKey]);
  const shown = sortRepairs(rows).filter((r) => show === 'all' || !REPAIR_CLOSED.includes(r.status));

  return (
    <div className="fa-page fa-requests fa-repairs">
      <FieldPageHeader title="Repair Requests" actions={[
        { key: 'refresh', label: 'Refresh', icon: 'refresh', onClick: () => { setTick((x) => x + 1); f.refresh(); } },
        { key: 'new', label: 'New Request', icon: 'plus', onClick: () => nav(`${LIST}/new`) },
      ]} />
      <div className="fa-seg-row fa-req-filters">
        <span className="fa-req-context" data-testid="job-context">{jobNo ? `Job ${jobLine(jobNo, f)}` : 'All Jobs'}</span>
        {f.job && <Seg label="Jobs" value={scope} onChange={setScope} options={[['job', 'This Job'], ['all', 'All Jobs']]} />}
        <Seg label="Show" value={show} onChange={setShow} options={[['open', 'Open'], ['all', 'All']]} />
      </div>
      <div className="fa-body">
        <ErrorNote error={err} />
        {rows === null ? <p className="fa-muted">Loading…</p> : !shown.length ? <p className="fa-empty">No {show === 'open' ? 'Open ' : ''}Repair Requests</p> : (
          <ul className="fa-list fa-req-list" aria-label="Repair requests">
            {shown.map((r) => (
              <li key={r.id}>
                <button type="button" className={`fa-row fa-req-row rq-${r.priority}`} onClick={() => nav(`${LIST}/${r.id}`)}>
                  <span className="fa-req-main">
                    <span className="fa-req-title"><b>{unitText(r, fleet) || 'Unit'}</b>
                      <span className={`fa-req-chip p-${r.priority}`}>{label(REPAIR_PRIORITY, r.priority)}</span>
                      <span className={`fa-req-chip s-${r.status}`}>{REPAIR_STATUS[r.status]}</span>
                    </span>
                    <span className="fa-req-desc">{r.problem}</span>
                    <span className="fa-muted fa-req-meta">{r.job_number ? `Job ${r.job_number} · ` : ''}{r.reported_by} · {niceTime(r.reported_at)}</span>
                  </span>
                  <Icon name="right" size={18} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

const START = { equipment_id: '', equipment_no: '', priority: 'normal', problem: '', shop_notes: '' };

function RepairEditor({ id }) {
  const f = useField();
  const nav = useNavigate();
  const me = useMyCapabilities();
  const isShop = me.isOffice || me.has('shop');
  const isNew = id === 'new';
  const { fleet, error: fleetErr } = useFleet();
  const [row, setRow] = useState(isNew ? null : undefined);
  const [v, setV] = useState(START);
  const [job, setJob] = useState(isNew ? f.job : null);
  const [pick, setPick] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (patch) => setV((x) => ({ ...x, ...patch }));

  useEffect(() => {
    if (isNew) return undefined;
    let live = true;
    (async () => {
      try {
        const r = must(await db.from(TABLE).select('*').eq('id', id).maybeSingle());
        if (!live) return;
        setRow(r || null);
        if (r) {
          setV({ equipment_id: r.equipment_id || '', equipment_no: r.equipment_id ? '' : r.equipment_no || '', priority: r.priority || 'normal', problem: r.problem || '', shop_notes: r.shop_notes || '' });
          setJob(r.job_number ? { job_number: r.job_number, job_name: f.job?.job_number === r.job_number ? f.job.job_name : '' } : null);
        }
      } catch (e) { if (live) { setRow(null); setErr(friendly(e)); } }
    })();
    return () => { live = false; };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const editable = canEditRepair(row, { isShop, email: me.email });
  const notesChanged = isShop && row && v.shop_notes !== (row.shop_notes || '');

  async function save() {
    const bad = validateRepair(v);
    if (bad) { setErr(bad); return; }
    setBusy(true); setErr('');
    try {
      const data = repairRow(v, { fleet, jobNumber: job?.job_number });
      if (isNew) must(await db.from(TABLE).insert(data));
      else must(await db.from(TABLE).update({ ...data, ...(notesChanged ? { shop_notes: v.shop_notes.trim() || null } : {}) }).eq('id', id));
      f.notify(isNew ? 'Repair request sent to the shop' : 'Repair request saved');
      nav(LIST);
    } catch (e) { setErr(friendly(e)); }
    setBusy(false);
  }

  async function move(status) {
    setBusy(true); setErr('');
    try {
      must(await db.from(TABLE).update(repairMovePatch(status, me.email, notesChanged ? v.shop_notes : undefined)).eq('id', id));
      f.notify(`Repair request: ${REPAIR_STATUS[status]}`);
      nav(LIST);
    } catch (e) { setErr(friendly(e)); }
    setBusy(false);
  }

  const title = isNew ? 'New Repair Request' : 'Repair Request';
  const header = (actions = []) => <FieldPageHeader back={{ label: 'Repair Requests', to: LIST }} title={title} actions={actions} />;
  if (row === undefined) return <div className="fa-page fa-requests">{header()}<div className="fa-body"><p className="fa-muted">Loading…</p></div></div>;
  if (!isNew && !row) return <div className="fa-page fa-requests">{header()}<div className="fa-body"><ErrorNote error={err} /><p className="fa-empty">Repair request not found</p></div></div>;

  const steps = row ? repairNext(row, { isShop, mine: same(row.reported_by, me.email) }) : [];
  const unit = fleet.find((x) => x.id === v.equipment_id);
  return (
    <div className="fa-page fa-requests fa-repair-edit">
      {header(editable || notesChanged ? [{ key: 'save', label: isNew ? 'Send' : 'Save', icon: isNew ? 'plane' : 'check', disabled: busy, onClick: save }] : [])}
      <div className="fa-body fa-form-body">
        {row && (
          <p className="fa-req-status">
            <span className={`fa-req-chip s-${row.status}`}>{REPAIR_STATUS[row.status]}</span>
            <span className="fa-muted">Reported by {row.reported_by} · {niceTime(row.reported_at)}</span>
            {row.closed_at && <span className="fa-muted">{REPAIR_STATUS[row.status]} by {row.closed_by} {niceTime(row.closed_at)}</span>}
          </p>
        )}
        <ErrorNote error={err || fleetErr} />
        <div className="fa-group">
          <div className="fa-group-col">
            <span className="fa-field-label">Job (optional)</span>
            {editable
              ? <Selector label="Job" prompt="Select Job" value={job ? jobLine(job.job_number, { job }) : ''} onClick={() => setPick('job')} />
              : <span>{job ? jobLine(job.job_number, { job }) : 'No job'}</span>}
          </div>
          <div className="fa-group-col">
            <span className="fa-field-label">Unit*</span>
            {editable
              ? <Selector label="Unit" prompt="Select Unit" value={unit ? `${unit.equipment_no} ${unit.description || ''}`.trim() : ''} onClick={() => setPick('unit')} />
              : <span>{unitText(row, fleet)}</span>}
            {editable && !v.equipment_id && (
              <label className="fa-req-field"><span>or unit #</span><input aria-label="Unit number" value={v.equipment_no} onChange={(e) => set({ equipment_no: e.target.value })} /></label>
            )}
            {editable && v.equipment_id && <button type="button" className="fa-link fa-req-clear" onClick={() => set({ equipment_id: '' })}>Clear unit</button>}
          </div>
          <div className="fa-group-col">
            <span className="fa-field-label">Priority</span>
            {editable
              ? <Seg label="Priority" value={v.priority} onChange={(p) => set({ priority: p })} options={REPAIR_PRIORITY} />
              : <span>{label(REPAIR_PRIORITY, v.priority)}</span>}
          </div>
          <label className="fa-group-col">
            <span className="fa-field-label">What&apos;s wrong*</span>
            {editable
              ? <textarea rows={4} aria-label="What's wrong" value={v.problem} onChange={(e) => set({ problem: e.target.value })} />
              : <span>{v.problem}</span>}
          </label>
          {row && (isShop ? (
            <label className="fa-group-col">
              <span className="fa-field-label">Shop notes</span>
              <textarea rows={3} aria-label="Shop notes" value={v.shop_notes} onChange={(e) => set({ shop_notes: e.target.value })} />
            </label>
          ) : row.shop_notes && <div className="fa-group-col"><span className="fa-field-label">Shop notes</span><span>{row.shop_notes}</span></div>)}
        </div>
        {steps.length > 0 && (
          <div className="fa-req-steps" role="group" aria-label="Change status">
            {steps.map(([to, text]) => <button key={to} type="button" className="fa-btn" disabled={busy} onClick={() => move(to)}>{text}</button>)}
          </div>
        )}
        {isNew && <button type="button" className="fa-btn primary fa-req-submit" disabled={busy} onClick={save}>Send to the shop</button>}
      </div>
      {pick === 'job' && <SelectJobModal only={f.myJobs?.length ? f.myJobs : null} onPick={(j) => { setJob(j); setPick(null); }} onClose={() => setPick(null)} />}
      {pick === 'unit' && <UnitSheet fleet={fleet} value={v.equipment_id} onPick={(x) => set({ equipment_id: x.id, equipment_no: '' })} onClose={() => setPick(null)} />}
    </div>
  );
}
