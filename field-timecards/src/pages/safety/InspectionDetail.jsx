import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { db, must, friendly } from '../../lib/supabase.js';
import { niceDate, niceTime } from '../../lib/dates.js';
import { useLoad, ErrorNote, PdfReady } from '../../components/ui.jsx';
import { Spinner } from '../../components/hj/Feedback.jsx';
import Icon from '../../components/hj/Icon.jsx';
import { useCrumbTail } from '../../components/hj/Breadcrumb.jsx';
import { mapsLink, label } from '../../lib/safety.js';
import { FORM_KINDS } from '../../lib/fieldOps.js';
import {
  inspectionCounts, preTripCounts, preTripAnswer, groupBySection, recorderName, titleCase, shortDate, shortTime,
  FOLLOWUP_KEY, DEFAULT_SECTION, assigneeText,
} from '../../lib/safetyData.js';
import { SafetyPage, useEmployees, useRecorders, useJobs, sameEmail } from './common.jsx';
import { FormFill } from './forms.jsx';
import { EditInspections } from './Outstanding.jsx';

const PHOTO_BUCKET = import.meta.env.VITE_FIELD_PHOTO_BUCKET || 'field-photos';
const FAILED = 'Failed';

// ---------------------------------------------------------------------------
// Report data (detail page and PDF)
// ---------------------------------------------------------------------------

// Photo paths on one form: photo_paths plus answers["<key>__photos"].
export function formPhotos(form) {
  const out = { all: [...(form?.photo_paths || [])], byKey: {} };
  for (const [k, v] of Object.entries(form?.answers || {})) {
    if (!k.endsWith('__photos') || !Array.isArray(v)) continue;
    const key = k.slice(0, -'__photos'.length);
    out.byKey[key] = v.filter(Boolean);
    out.all.push(...out.byKey[key]);
  }
  return out;
}
export const formNotes = (form) => String(form?.answers?.notes || '').trim();

// The job's first location with a latitude and longitude.
export async function jobLocations(jobs) {
  const list = [...new Set((jobs || []).filter(Boolean))];
  if (!list.length) return {};
  const { data, error } = await db.from('job_location').select('*').in('job_number', list);
  if (error) return {};
  const out = {};
  const rows = (data || []).filter((l) => l.latitude != null && l.longitude != null)
    .sort((a, b) => (a.kind === 'job' ? 0 : 1) - (b.kind === 'job' ? 0 : 1));
  for (const l of rows) if (!out[l.job_number]) out[l.job_number] = l;
  return out;
}
const latLng = (loc) => (loc ? `${loc.latitude}, ${loc.longitude}` : '');

// Sections of a filled form: [{ section, items: [{ key, label, answer, value, status, followup }] }].
export function formSections(template, form) {
  const answers = form?.answers || {};
  const fu = answers[FOLLOWUP_KEY] || {};
  return groupBySection((template?.fields || []).filter((f) => f.key !== 'notes')).map((g) => ({
    section: g.section,
    items: g.fields.map((f) => (f.type === 'yesno'
      ? { key: f.key, label: f.label, answer: answers[f.key] || '', status: fu[f.key]?.status || FAILED, followup: fu[f.key] }
      : { key: f.key, label: f.label, value: f.type === 'check' ? (answers[f.key] ? 'Yes' : 'No') : answers[f.key] })),
  }));
}
export function tripSections(trip) {
  return [{
    section: DEFAULT_SECTION,
    items: Object.entries(trip?.items || {}).map(([k, v]) => ({ key: k, label: titleCase(k), answer: preTripAnswer(v), status: FAILED })),
  }];
}
export const equipmentText = (e) => (e ? `${e.equipment_no}${e.description ? `: ${e.description}` : ''}` : '');

// One report for inspectionPdf.
export function formReport({ form, template, job, location, names }) {
  const who = recorderName(form.submitted_by, names);
  return {
    name: template?.name || label(FORM_KINDS, form.kind), date: shortDate(form.work_date), job, location: latLng(location),
    type: 'Facility', inspector: who, recordedBy: who,
    created: form.created_at ? `${shortDate(form.created_at)} ${shortTime(form.created_at)}` : '',
    sent: form.submitted_at ? `${shortDate(form.submitted_at)} ${shortTime(form.submitted_at)}` : '',
    received: form.submitted_at ? `${shortDate(form.submitted_at)} ${shortTime(form.submitted_at)}` : '',
    notes: formNotes(form), counts: inspectionCounts(template?.fields, form.answers), photos: formPhotos(form).all.length,
    sections: formSections(template, form),
  };
}
export function tripReport({ trip, equipment, job, location, names }) {
  const who = recorderName(trip.inspector, names);
  const at = trip.created_at ? `${shortDate(trip.created_at)} ${shortTime(trip.created_at)}` : '';
  return {
    name: 'Pre-Trip Inspection', date: shortDate(trip.work_date), job, location: latLng(location), type: 'Equipment',
    equipment: equipmentText(equipment), inspector: who, recordedBy: who, created: at, sent: at, received: at,
    notes: [trip.notes, trip.meter_reading != null ? `Meter reading: ${trip.meter_reading}` : ''].filter(Boolean).join(' · '),
    counts: preTripCounts(trip.items), photos: 0, sections: tripSections(trip),
  };
}

// Signed links for private photos. No storage access (or no storage set up) shows nothing.
function usePhotoUrls(paths) {
  const [urls, setUrls] = useState({});
  const key = (paths || []).join('|');
  useEffect(() => {
    let live = true;
    if (!paths?.length || !db?.storage) { setUrls({}); return undefined; }
    (async () => {
      try {
        const { data, error } = await db.storage.from(PHOTO_BUCKET).createSignedUrls(paths, 3600);
        if (!live || error) return;
        setUrls(Object.fromEntries((data || []).filter((d) => d.signedUrl).map((d) => [d.path, d.signedUrl])));
      } catch { /* storage not set up: show nothing */ }
    })();
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return urls;
}

function Photos({ paths, urls }) {
  const shown = (paths || []).filter((p) => urls[p]);
  if (!shown.length) return null;
  return <div className="sf-photos">{shown.map((p) => <a key={p} href={urls[p]} target="_blank" rel="noreferrer"><img src={urls[p]} alt="Inspection photo" /></a>)}</div>;
}

// ---------------------------------------------------------------------------
// /safety/inspections/:id: a filled form (read-only; ?edit=1 edits), new?template=, or pt-<id>
// ---------------------------------------------------------------------------
export function InspectionDetail({ me }) {
  const { id } = useParams();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const isNew = id === 'new';
  const isTrip = id.startsWith('pt-');
  const editing = isNew || params.get('edit') === '1';
  const data = useLoad(async () => {
    if (isTrip) {
      const p = must(await db.from('pre_trip_inspection').select('*').eq('id', id.slice(3)).maybeSingle());
      const e = p?.equipment_id ? (await db.from('equipment').select('id,equipment_no,description').eq('id', p.equipment_id).maybeSingle()).data : null;
      return { trip: p, equipment: e };
    }
    const form = isNew ? null : must(await db.from('safety_form').select('*').eq('id', id).maybeSingle());
    const tid = isNew ? params.get('template') : form?.template_id;
    const template = tid ? must(await db.from('safety_form_template').select('*').eq('id', tid).maybeSingle()) : null;
    return { form, template };
  }, [id, params.get('template'), editing]);
  const name = isTrip ? 'Pre-Trip Inspection' : data.data?.template?.name;
  useCrumbTail(name);
  const toList = () => nav('/safety/inspections');
  if (data.loading) return <Spinner />;
  if (data.error) return <SafetyPage title="Inspection History"><ErrorNote error={data.error} /></SafetyPage>;
  const missing = isTrip ? !data.data.trip : !isNew && !data.data.form;
  if (missing) {
    return <SafetyPage title="Inspection History"><p className="error">This inspection was not found.</p><Link to="/safety/inspections">← All inspections</Link></SafetyPage>;
  }
  if (editing && !isTrip) {
    const job = params.get('job') ? { job_number: params.get('job') } : null;
    return (
      <SafetyPage title="Inspection History">
        <FormFill template={data.data.template} form={data.data.form} job={job} me={me}
          onBack={isNew ? toList : () => nav(`/safety/inspections/${id}`)} />
      </SafetyPage>
    );
  }
  return (
    <SafetyPage label="Inspection" className="sf-inspection">
      <InspectionView data={data.data} trip={isTrip} me={me} onReload={data.reload}
        onEdit={() => nav(`/safety/inspections/${id}?edit=1`)} />
    </SafetyPage>
  );
}

function InspectionView({ data, trip: isTrip, me, onEdit, onReload }) {
  const { form, template, trip, equipment } = data;
  const rec = useRecorders();
  const jobNo = isTrip ? trip.job_number : form.job_number;
  const jobs = useJobs([jobNo]);
  const loc = useLoad(async () => (jobNo ? (await jobLocations([jobNo]))[jobNo] || null : null), [jobNo]);
  const emps = useEmployees();
  const [pdf, setPdf] = useState(null);
  const [err, setErr] = useState('');
  const [editItem, setEditItem] = useState(null);
  const firstFailed = useRef(null);
  const name = isTrip ? 'Pre-Trip Inspection' : template?.name || label(FORM_KINDS, form.kind);
  const counts = isTrip ? preTripCounts(trip.items) : inspectionCounts(template?.fields, form.answers);
  const sections = isTrip ? tripSections(trip) : formSections(template, form);
  const photos = isTrip ? { all: [], byKey: {} } : formPhotos(form);
  const urls = usePhotoUrls(photos.all);
  const canManage = me.isOffice || me.isSafety;
  const status = isTrip ? 'submitted' : form.status;
  const mine = !isTrip && sameEmail(form.submitted_by, me.email);
  const who = isTrip ? trip.inspector : form.submitted_by;
  const whoName = recorderName(who, rec.names);
  const notes = isTrip ? trip.notes : formNotes(form);
  const jobText = jobNo ? jobs.text(jobNo) : '';
  let failedSeen = false;

  async function downloadPdf() {
    setErr('');
    try {
      const { inspectionPdf, showPdf } = await import('../../lib/pdf.js');
      const r = isTrip
        ? tripReport({ trip, equipment, job: jobText, location: loc.data, names: rec.names })
        : formReport({ form, template, job: jobText, location: loc.data, names: rec.names });
      setPdf(showPdf(inspectionPdf([r]), 'Inspections.pdf'));
    } catch (e) { setErr(friendly(e)); }
  }
  const followRow = (it) => ({
    id: `${form.id}:${it.key}`, formId: form.id, fieldKey: it.key, editable: true, job: jobText, item: it.label,
    status: it.followup?.status || 'Issue Reported', assignee: assigneeText(it.followup?.assignees),
  });

  return (
    <>
      <div className="sf-title-row">
        <h1 className="sf-title">{name}</h1>
        <div className="sf-title-actions">
          {!isTrip && status === 'draft' && mine && <button type="button" className="btn hj-btn outline" onClick={onEdit}>Continue editing</button>}
          {!isTrip && canManage && !(status === 'draft' && mine) && <button type="button" className="btn hj-btn outline" onClick={onEdit}>Edit answers</button>}
          <button type="button" className="btn hj-btn run" onClick={downloadPdf}><Icon name="download" size={12} /> DOWNLOAD PDF</button>
        </div>
      </div>
      <Link to="/safety/inspections" className="hj-link-btn">← All inspections</Link>
      <PdfReady pdf={pdf} onClose={() => setPdf(null)} />
      <ErrorNote error={err} />
      {status === 'draft' && <p><span className="tag sf-draft">Draft</span></p>}

      <section className="panel sf-summary" aria-label="Summary">
        <div className="sf-summary-boxes">
          {counts.failed ? (
            <button type="button" className="sf-failbox bad" onClick={() => firstFailed.current?.scrollIntoView?.({ block: 'center' })} aria-label={`${counts.failed} Failed Items: go to the first`}>
              <span className="sf-big">{counts.failed}</span><span>Failed Items</span><span className="sf-bang">!</span><span className="sf-chev">›</span>
            </button>
          ) : (
            <div className="sf-failbox none"><span className="sf-big">0</span><span>Failed Items</span><Icon name="check" size={16} /></div>
          )}
          <div className="sf-passbox">
            <span><Icon name="check" size={12} /> {counts.passed}/{counts.total} items passed</span>
            <span><Icon name="ban" size={12} /> {counts.na} N/A items</span>
          </div>
        </div>
        <div className="sf-summary-strip">
          <span><Icon name="briefcase" size={13} /> JOB: {jobText ? jobText.toUpperCase() : 'NONE'}</span>
          <span><Icon name="clipboard" size={13} /> {isTrip ? 'EQUIPMENT' : 'FACILITY'}{isTrip && equipment ? ` · ${equipmentText(equipment)}` : ''}</span>
        </div>
      </section>

      <section className="panel sf-details-card" aria-label="Details">
        <h2>Details</h2>
        <dl className="sf-dl">
          <div><dt>INSPECTION DATE</dt><dd>{niceDate(isTrip ? trip.work_date : form.work_date)}</dd></div>
          <div><dt>CREATED DATE</dt><dd>{niceTime((isTrip ? trip : form).created_at) || '—'}</dd></div>
          <div><dt>INSPECTION SENT</dt><dd>{niceTime(isTrip ? trip.created_at : form.submitted_at) || '—'}</dd></div>
          <div><dt>INSPECTION RECEIVED</dt><dd>{niceTime(isTrip ? trip.created_at : form.submitted_at) || '—'}</dd></div>
          <div><dt>INSPECTOR</dt><dd><Avatar name={whoName} /></dd></div>
          <div><dt>RECORDED BY</dt><dd><Avatar name={whoName} /></dd></div>
          {isTrip && <div><dt>EQUIPMENT</dt><dd>{equipmentText(equipment) || '—'}</dd></div>}
          {isTrip && <div><dt>METER READING</dt><dd>{trip.meter_reading ?? '—'}</dd></div>}
          <div className="wide"><dt>PHOTOS</dt><dd>{photos.all.length ? <Photos paths={photos.all} urls={urls} /> : '—'}{photos.all.length > 0 && !Object.keys(urls).length && <span className="muted small">{photos.all.length} photo{photos.all.length === 1 ? '' : 's'}</span>}</dd></div>
          <div className="wide"><dt>INSPECTION NOTES</dt><dd>{notes ? <span className="sf-body">{notes}</span> : <i className="muted">(no notes)</i>}</dd></div>
        </dl>
        {isTrip && trip.repair_request_id && <p className="small">Repair request: <Link to="/requests/repairs">Repair Requests</Link></p>}
      </section>

      {loc.data && (
        <section className="panel sf-location" aria-label="Location">
          <div className="sf-item-head">
            <h2>Location</h2>
            <span className="hj-grow" />
            <button type="button" className="btn hj-btn outline" disabled title="Phone location is not recorded yet">View created location</button>
            <a className="btn hj-btn outline" href={mapsLink(loc.data)} target="_blank" rel="noreferrer">OPEN IN MAP ↗</a>
          </div>
          <iframe title="Job location map" className="sf-map" loading="lazy"
            src={`https://maps.google.com/maps?q=${loc.data.latitude},${loc.data.longitude}&z=15&output=embed`} />
        </section>
      )}

      {sections.map((s) => (
        <details key={s.section} className="panel sf-section" open>
          <summary><b>{s.section}</b> <span className="muted small">({s.items.length})</span></summary>
          <ul className="sf-result-list">
            {s.items.map((it) => {
              const failed = it.answer === 'no';
              const ref = failed && !failedSeen ? (failedSeen = true, firstFailed) : undefined;
              return (
                <li key={it.key} id={`item-${it.key}`} ref={ref} className={failed ? 'sf-q-failed' : ''}>
                  <div className="sf-result-row">
                    <span>{it.answer === undefined ? <>{it.label}: <b>{it.value === '' || it.value == null ? '—' : String(it.value)}</b></> : it.label}</span>
                    {it.answer === 'yes' && <span className="sf-ok"><Icon name="check" size={11} /> Passed</span>}
                    {it.answer === 'no' && <span className="sf-red"><b>!</b> Failed</span>}
                    {it.answer === 'na' && <span className="muted"><Icon name="ban" size={11} /> N/A</span>}
                    {it.answer === '' && <span className="muted">Not answered</span>}
                  </div>
                  <Photos paths={photos.byKey[it.key]} urls={urls} />
                  {failed && !isTrip && (
                    <FollowUpBar item={it} canEdit={canManage} onEdit={() => setEditItem(followRow(it))} />
                  )}
                </li>
              );
            })}
          </ul>
        </details>
      ))}

      {editItem && (
        <EditInspections rows={[editItem]} employees={emps.data || []} me={me} onClose={() => setEditItem(null)}
          onSaved={() => { setEditItem(null); onReload(); }} />
      )}
    </>
  );
}

function Avatar({ name }) {
  const ini = String(name || '?').split(/[\s.@_-]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
  return <span className="sf-avatar-row"><span className="sf-avatar" aria-hidden="true">{ini}</span>{name || '—'}</span>;
}

// "› 🏳 FOLLOW UP ↗ … <status>": expands to the follow-up history; ↗ edits it.
function FollowUpBar({ item, canEdit, onEdit }) {
  const [open, setOpen] = useState(false);
  const fu = item.followup || {};
  const events = [
    ...(fu.history || []).map((h) => ({ at: h.at, by: h.by, text: `Status: ${h.status}` })),
    ...(fu.comments || []).map((c) => ({ at: c.at, by: c.by, text: c.text })),
  ].sort((a, b) => String(a.at).localeCompare(String(b.at)));
  return (
    <div className="sf-follow">
      <div className="sf-follow-bar">
        <button type="button" className="sf-follow-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className={`sf-chev ${open ? 'open' : ''}`}>›</span> <Icon name="flag" size={12} /> FOLLOW UP
        </button>
        {canEdit && <button type="button" className="hj-link-btn" aria-label={`Edit follow-up for ${item.label}`} onClick={onEdit}>↗</button>}
        <span className="hj-grow" />
        <b className="sf-follow-status">{fu.status || item.status}</b>
      </div>
      {open && (
        <div className="sf-follow-body">
          {assigneeText(fu.assignees) && <p className="small">Assigned to {assigneeText(fu.assignees)}</p>}
          {!events.length ? <p className="small muted">No follow-up yet.</p> : (
            <ul className="small">
              {events.map((e, i) => <li key={i}>{e.text} <span className="muted">({e.by}, {niceTime(e.at)})</span></li>)}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
