import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { db, must, friendly } from '../../lib/supabase.js';
import { useSession } from '../../lib/session.jsx';
import { useMyCapabilities } from '../../lib/capabilities.js';
import { today as todayFn } from '../../lib/dates.js';
import { parseFieldQr } from '../../lib/qr.js';
import { outstandingItems, applyFollowup, FOLLOWUP_STATUSES, namesByEmail, recorderName, easternDay } from '../../lib/safetyData.js';
import { inspectionBuckets, cardDate } from '../../lib/fieldSafety.js';
import { ErrorNote } from '../../components/ui.jsx';
import Icon from '../../components/hj/Icon.jsx';
import { useField } from '../../components/field/context.js';
import FieldPageHeader from '../../components/field/FieldPageHeader.jsx';
import FieldSheet from '../../components/field/FieldSheet.jsx';
import QrScanner from '../../components/field/QrScanner.jsx';
import { inspectionRows } from '../safety/Inspections.jsx';
import { Segmented } from './FieldPhotos.jsx';
import { Group, jobLine } from './FieldMeetings.jsx';
import { NoJob } from './FieldCommon.jsx';
import { soft, loadSchedule } from './safetyCommon.js';

const SEGS = [['open', 'Open'], ['scheduled', 'Scheduled'], ['completed', 'Completed']];

// Everything for one job: its forms (not Project Controls), templates, pre-trips and their repairs.
async function loadJobInspections(job) {
  const [forms, templates, trips, users, events] = await Promise.all([
    soft(db.from('safety_form').select('*').eq('job_number', job).order('work_date', { ascending: false }).limit(1000)),
    soft(db.from('safety_form_template').select('id,name,kind,version,fields,active')),
    soft(db.from('pre_trip_inspection').select('*').eq('job_number', job).order('work_date', { ascending: false }).limit(500)),
    soft(db.from('app_user').select('email,display_name,employee_id').limit(2000)),
    loadSchedule(),
  ]);
  const eqIds = [...new Set(trips.map((p) => p.equipment_id).filter(Boolean))];
  const repIds = [...new Set(trips.map((p) => p.repair_request_id).filter(Boolean))];
  const [equipment, repairs] = await Promise.all([
    eqIds.length ? soft(db.from('equipment').select('id,equipment_no,description,default_operator_id').in('id', eqIds)) : [],
    repIds.length ? soft(db.from('equipment_repair_request').select('id,status').in('id', repIds)) : [],
  ]);
  return { forms: forms.filter((r) => !r.answers?._pc), templates, trips, users, events, equipment, repairs };
}

/*
 * Inspections (HeavyJob): Open (drafts, and pre-trips with failed items nobody has followed up),
 * Scheduled (inspections on the safety schedule for the next 14 days) and Completed; + Add
 * Inspection and Scan QR Code; bottom tabs Inspections | Follow-ups.
 */
export default function FieldInspections() {
  const f = useField();
  const nav = useNavigate();
  const { profile, isOffice } = useSession();
  const caps = useMyCapabilities();
  const today = todayFn();
  const [seg, setSeg] = useState('open');
  const [pane, setPane] = useState('inspections');
  const [data, setData] = useState(null);
  const [tick, setTick] = useState(0);
  const [scan, setScan] = useState(false);
  const [editing, setEditing] = useState(null);
  const jobNo = f.job?.job_number || '';
  useEffect(() => {
    let live = true;
    if (!jobNo) return undefined;
    loadJobInspections(jobNo).then((d) => live && setData(d));
    return () => { live = false; };
  }, [jobNo, tick, f.refreshKey]);
  if (!jobNo) return <NoJob title="Inspections" />;

  const me = { isOffice, isSafety: caps.isSafety, email: profile?.email || '' };
  const names = namesByEmail(data?.users || []);
  const rows = data ? inspectionRows({ ...data, me }).map((r) => (r.source === 'trip' ? { ...r, followedUp: Boolean(r.trip.repair_request_id) } : r)) : [];
  const b = data ? inspectionBuckets({ rows, events: data.events, today, job: jobNo }) : null;
  const follow = data ? outstandingItems({
    forms: data.forms, templates: data.templates, preTrips: data.trips, equipment: data.equipment, repairs: data.repairs,
    jobs: { [jobNo]: f.job?.job_name || '' }, names, today,
  }).filter((x) => x.job_number === jobNo) : [];
  const canFollow = isOffice || caps.isSafety;

  // Forms open in the Field App; other rows (pre-trips) are read-only here.
  const card = (r) => {
    const form = r.source === 'form';
    const Row = form ? 'button' : 'div';
    const rowProps = form ? { type: 'button', onClick: () => nav(`/field/forms/${r.id}?from=inspections`) } : {};
    return (
      <li key={r.id} className={`fa-mcard${r.status === 'draft' || r.counts.failed ? ' bad' : ''}`}>
        <Row className="fa-mcard-btn" {...rowProps}>
          <span className="fa-mcard-icon" aria-hidden="true"><Icon name="clipboard" size={22} /></span>
          <span className="fa-mcard-main">
            <b className="fa-mcard-date">{cardDate(r.work_date || easternDay(r.date), today)}</b>
            <span className="fa-mcard-subject">{r.formName}{r.equipment ? ` · ${r.equipment}` : ''}</span>
            <span className="fa-mcard-line"><Icon name="tag" size={14} /> {jobLine(r.job_number, f)}</span>
            <span className="fa-mcard-line"><Icon name="user" size={14} /> {recorderName(r.recorder, names)}
              {r.status === 'draft' ? ' · Draft' : ` · ${r.counts.inspected} inspected, ${r.counts.failed} failed`}</span>
          </span>
          {form && <Icon name="right" size={18} />}
        </Row>
      </li>
    );
  };
  const evCard = (o) => (
    <li key={`${o.id}-${o.on}`} className="fa-mcard primary">
      <button type="button" className="fa-mcard-btn" onClick={() => nav('/field/forms/new?inspect=1')}>
        <span className="fa-mcard-icon" aria-hidden="true"><Icon name="calendar" size={22} /></span>
        <span className="fa-mcard-main">
          <b className="fa-mcard-date">{cardDate(o.on, today)}</b>
          <span className="fa-mcard-subject">Scheduled inspection</span>
          <span className="fa-mcard-line"><Icon name="tag" size={14} /> {jobLine(o.schedule_for === 'jobs' ? (o.targets || [])[0] : jobNo, f)}</span>
        </span>
        <Icon name="right" size={18} />
      </button>
    </li>
  );
  function onQr(text) {
    setScan(false);
    const r = parseFieldQr(text);
    if (!r) { f.notify('That QR code is not a TACCon code.'); return; }
    nav(r.to);
  }

  return (
    <div className="fa-page fa-inspections">
      <FieldPageHeader title={pane === 'follow' ? 'Follow-ups' : 'Inspections'} actions={[{ key: 'refresh', label: 'Refresh', icon: 'refresh', onClick: () => { setTick((n) => n + 1); f.openRefresh(); } }]} />
      {pane === 'inspections' ? (
        <>
          <div className="fa-seg-row"><Segmented label="Inspections" options={SEGS} value={seg} onChange={setSeg} /></div>
          <div className="fa-body">
            <div className="fa-list-tools">
              <button type="button" className="fa-link" onClick={() => nav('/field/forms/new?inspect=1')}><Icon name="plus" size={16} /> Add Inspection</button>
              <span className="fa-grow" />
              <button type="button" className="fa-link" onClick={() => setScan(true)}><Icon name="qr" size={16} /> Scan QR Code</button>
            </div>
            {!b ? <p className="fa-muted">Loading…</p> : seg === 'open' ? (
              <Group title="OPEN" empty="No Open Inspections">{b.open.map(card)}</Group>
            ) : seg === 'scheduled' ? (
              <Group title="SCHEDULED (NEXT 14 DAYS)" empty="No Scheduled Inspections">{b.scheduled.map(evCard)}</Group>
            ) : (
              <Group title="COMPLETED" empty="No Completed Inspections">{b.completed.map(card)}</Group>
            )}
          </div>
        </>
      ) : (
        <div className="fa-body" aria-label="Follow-ups list">
          {!data ? <p className="fa-muted">Loading…</p> : !follow.length ? <p className="fa-empty">No open follow-ups</p> : (
            <ul className="fa-list" aria-label="Follow-ups">
              {follow.map((x) => (
                <li key={x.id}>
                  <button type="button" className="fa-row" onClick={() => setEditing(x)}>
                    <span className="fa-row-label"><b>{x.item}</b><span className="fa-muted">{x.form} · {x.days} day{x.days === 1 ? '' : 's'} · {x.assignee || 'Unassigned'}</span></span>
                    <span className="fa-chip on">{x.status}</span>
                    <Icon name="right" size={18} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <nav className="fa-tabbar" aria-label="Inspection tabs">
        <button type="button" className={pane === 'inspections' ? 'on' : ''} aria-current={pane === 'inspections' ? 'page' : undefined} onClick={() => setPane('inspections')}>
          <Icon name="clipboard" size={22} /><span>Inspections</span>
        </button>
        <button type="button" className={pane === 'follow' ? 'on' : ''} aria-current={pane === 'follow' ? 'page' : undefined} aria-label={`Follow-ups, ${follow.length} open`} onClick={() => setPane('follow')}>
          <span className="fa-tab-icon"><Icon name="flag" size={22} />{follow.length > 0 && <span className="fa-badge" data-testid="follow-badge">{follow.length}</span>}</span><span>Follow-ups</span>
        </button>
      </nav>
      {scan && <QrScanner onResult={onQr} onClose={() => setScan(false)} />}
      {editing && <FollowSheet item={editing} canEdit={canFollow && editing.editable} email={profile?.email} onClose={() => setEditing(null)}
        onSaved={() => { setEditing(null); f.notify('Follow-up saved'); setTick((n) => n + 1); }} />}
    </div>
  );
}

// One follow-up: status and a comment, saved the same way Outstanding Items saves them.
function FollowSheet({ item, canEdit, email, onSaved, onClose }) {
  const [status, setStatus] = useState(item.status);
  const [comment, setComment] = useState('');
  const [err, setErr] = useState('');
  async function save() {
    setErr('');
    try {
      const fresh = must(await db.from('safety_form').select('id,answers').eq('id', item.formId).single());
      const answers = applyFollowup(fresh?.answers || {}, [item.fieldKey], { status, comment }, email);
      must(await db.from('safety_form').update({ answers }).eq('id', item.formId));
      onSaved();
    } catch (e) { setErr(friendly(e)); }
  }
  return (
    <FieldSheet title="Follow-up" onClose={onClose} actions={canEdit ? <button type="button" className="fa-link" onClick={save}>Save</button> : null}>
      <div className="fa-group">
        <div className="fa-group-row"><span>Item</span><b>{item.item}</b></div>
        <div className="fa-group-row"><span>Form</span><b>{item.form}</b></div>
        <div className="fa-group-row"><span>Assigned to</span><b>{item.assignee || 'Unassigned'}</b></div>
      </div>
      {canEdit ? (
        <>
          <ul className="fa-list" aria-label="Status">
            {FOLLOWUP_STATUSES.map((s) => (
              <li key={s}><button type="button" className={`fa-row${status === s ? ' on' : ''}`} aria-pressed={status === s} onClick={() => setStatus(s)}>
                <span className="fa-row-label">{s}</span>{status === s && <Icon name="check" size={18} />}
              </button></li>
            ))}
          </ul>
          <label className="fa-group fa-group-col"><span>Follow-up Comments</span><textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} /></label>
        </>
      ) : <p className="fa-muted">Status: {item.status}. Office or safety updates follow-ups.</p>}
      {(item.comments || []).map((c) => <p key={c.at} className="fa-muted">{c.text} ({c.by})</p>)}
      <ErrorNote error={err} />
    </FieldSheet>
  );
}
