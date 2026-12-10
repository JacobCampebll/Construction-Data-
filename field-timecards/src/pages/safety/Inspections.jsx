import { useMemo } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { db, must } from '../../lib/supabase.js';
import { niceDate } from '../../lib/dates.js';
import { useLoad, ErrorNote } from '../../components/ui.jsx';
import { Spinner } from '../../components/hj/Feedback.jsx';
import Icon from '../../components/hj/Icon.jsx';
import HistoryFilters, { useHistoryFilters, HISTORY_PRESETS } from '../../components/hj/HistoryFilters.jsx';
import HistoryTable from '../../components/hj/HistoryTable.jsx';
import { useCrumbTail } from '../../components/hj/Breadcrumb.jsx';
import { FORM_KINDS } from '../../lib/fieldOps.js';
import { label } from '../../lib/safety.js';
import {
  inspectionCounts, preTripCounts, filterHistory, recorderName, shortDate, shortTime, titleCase, INSPECTION_TYPES, PRE_TRIP_FAIL,
} from '../../lib/safetyData.js';
import { SafetyPage, useRecorders, useJobs, FORM_STATUS, filterLine } from './common.jsx';
import { FormFill } from './forms.jsx';

// Pre-trip inspections are read here as the Equipment inspections. A database without
// that table (or without access to it) simply shows none.
async function loadPreTrips(from, to) {
  let q = db.from('pre_trip_inspection').select('*').order('work_date', { ascending: false }).limit(2000);
  if (from) q = q.gte('work_date', from);
  if (to) q = q.lte('work_date', to);
  const { data, error } = await q;
  if (error) return { trips: [], equipment: [] };
  const trips = data || [];
  const ids = [...new Set(trips.map((p) => p.equipment_id).filter(Boolean))];
  const eq = ids.length ? await db.from('equipment').select('id,equipment_no,description').in('id', ids) : { data: [] };
  return { trips, equipment: eq.data || [] };
}
export { loadPreTrips };

const ADVANCED = (forms) => [
  { key: 'forms', label: 'Forms', options: forms },
  { key: 'types', label: 'Types', options: INSPECTION_TYPES },
  { key: 'status', label: 'Status', type: 'select', options: Object.entries(FORM_STATUS) },
];

// /safety/inspections: Inspection History, with TACCon's "Start a form".
export default function Inspections({ me }) {
  const nav = useNavigate();
  const templates = useLoad(async () => must(await db.from('safety_form_template').select('*').order('kind').order('name')), []);
  const formOpts = useMemo(() => [...(templates.data || []).map((t) => [t.id, t.name]), ['pretrip', 'Pre-Trip Inspection']], [templates.data]);
  const advanced = useMemo(() => ADVANCED(formOpts), [formOpts]);
  const f = useHistoryFilters({ defaultPreset: 'last7', advanced });
  const v = f.value;
  const forms = useLoad(async () => {
    let q = db.from('safety_form').select('*').order('work_date', { ascending: false }).limit(2000);
    if (v.from) q = q.gte('work_date', v.from);
    if (v.to) q = q.lte('work_date', v.to);
    return must(await q);
  }, [v.from, v.to]);
  const trips = useLoad(() => loadPreTrips(v.from, v.to), [v.from, v.to]);
  const rec = useRecorders();
  const tById = Object.fromEntries((templates.data || []).map((t) => [t.id, t]));
  const eqById = Object.fromEntries((trips.data?.equipment || []).map((e) => [e.id, e]));
  const all = [
    ...(forms.data || []).map((r) => {
      const t = tById[r.template_id];
      return {
        id: r.id, date: r.submitted_at || r.work_date, work_date: r.work_date, job_number: r.job_number || '', formId: r.template_id,
        form: t?.name || label(FORM_KINDS, r.kind), type: 'Facility', status: r.status, recorder: r.submitted_by,
        counts: inspectionCounts(t?.fields, r.answers),
      };
    }),
    ...(trips.data?.trips || []).map((p) => {
      const e = eqById[p.equipment_id];
      return {
        id: `pt-${p.id}`, date: p.created_at || p.work_date, work_date: p.work_date, job_number: p.job_number || '', formId: 'pretrip',
        form: `Pre-Trip Inspection${e ? ` · ${e.equipment_no}` : ''}`, type: 'Equipment', status: 'submitted', recorder: p.inspector,
        counts: preTripCounts(p.items),
      };
    }),
  ];
  const jobs = useJobs(all.map((r) => r.job_number));
  const rows = filterHistory(all, v, { date: (r) => r.work_date, job: (r) => r.job_number, recorder: (r) => r.recorder })
    .filter((r) => (!v.forms.length || v.forms.includes(r.formId)) && (!v.types.length || v.types.includes(r.type)) && (!v.status || v.status === r.status));
  const active = (templates.data || []).filter((t) => t.active);
  const canManage = me.isOffice || me.isSafety;
  const jobQ = v.jobs.length === 1 ? `&job=${encodeURIComponent(v.jobs[0])}` : '';

  const cols = [
    { key: 'date', label: 'Date', render: (r) => <span className="sf-dt">{shortDate(r.date)}<small>{shortTime(r.date)}</small></span>, csv: (r) => `${shortDate(r.date)} ${shortTime(r.date)}`.trim() },
    { key: 'job', label: 'Job', get: (r) => jobs.text(r.job_number) },
    { key: 'form', label: 'Form', render: (r) => <Link to={`/safety/inspections/${r.id}`}>{r.form}</Link>, get: (r) => r.form },
    { key: 'type', label: 'Type' },
    { key: 'inspected', label: 'Inspected Items', num: true, get: (r) => r.counts.inspected, render: (r) => <span className="sf-pill">Inspected Items: {r.counts.inspected}</span> },
    { key: 'failed', label: 'Failed', num: true, get: (r) => r.counts.failed, render: (r) => (r.counts.failed ? <b className="sf-red">{r.counts.failed}</b> : '0') },
    { key: 'status', label: 'Status', get: (r) => FORM_STATUS[r.status] || r.status },
    { key: 'recorder', label: 'Recorder', get: (r) => recorderName(r.recorder, rec.names) },
  ];

  return (
    <SafetyPage title="Inspection History">
      <HistoryFilters dateLabel="Inspection Date Range" value={v} defaults={f.defaults} onApply={f.apply} advanced={advanced}
        basic={[{ key: 'jobs', label: 'Jobs', options: jobs.options }, { key: 'recorders', label: 'Recorders', options: rec.options }]} />
      <section className="panel sf-start" aria-label="Start a form">
        <b>Start a form</b>
        {templates.loading ? <Spinner /> : !active.length ? (
          <span className="small muted"> No forms set up yet.{canManage ? ' Build them under Setup › Inspection Forms.' : ' Office or safety sets them up.'}</span>
        ) : active.map((t) => (
          <button key={t.id} type="button" className="btn hj-btn outline" onClick={() => nav(`/safety/inspections/new?template=${t.id}${jobQ}`)}>{t.name}</button>
        ))}
        {canManage && <Link className="hj-link-btn" to="/safety/setup/forms">Set up forms</Link>}
      </section>
      <ErrorNote error={templates.error || forms.error} />
      <HistoryTable
        title="Inspection History" fileName="inspections" subtitle={filterLine(v, HISTORY_PRESETS)}
        columns={cols} rows={rows} loading={forms.loading || trips.loading} initialSort={{ key: 'date', dir: 'desc' }}
      />
    </SafetyPage>
  );
}

// /safety/inspections/:id: a filled form (id), a new one (new?template=), or a pre-trip (pt-<id>).
export function InspectionDetail({ me }) {
  const { id } = useParams();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const back = () => nav('/safety/inspections');
  const isNew = id === 'new';
  const isTrip = id.startsWith('pt-');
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
  }, [id, params.get('template')]);
  const name = isTrip ? 'Pre-Trip Inspection' : data.data?.template?.name;
  useCrumbTail(name);
  if (data.loading) return <Spinner />;
  if (data.error) return <SafetyPage title="Inspection History"><ErrorNote error={data.error} /></SafetyPage>;
  if (isTrip) return <SafetyPage title="Inspection History"><PreTripView trip={data.data.trip} equipment={data.data.equipment} onBack={back} /></SafetyPage>;
  if (!isNew && !data.data.form) {
    return <SafetyPage title="Inspection History"><p className="error">This inspection was not found.</p><Link to="/safety/inspections">← All inspections</Link></SafetyPage>;
  }
  const job = params.get('job') ? { job_number: params.get('job') } : null;
  return (
    <SafetyPage title="Inspection History">
      <FormFill template={data.data.template} form={data.data.form} job={job} me={me} onBack={back} />
    </SafetyPage>
  );
}

function PreTripView({ trip, equipment, onBack }) {
  if (!trip) return <><p className="error">This inspection was not found.</p><button type="button" className="hj-link-btn" onClick={onBack}>← All inspections</button></>;
  const items = Object.entries(trip.items || {});
  return (
    <section className="panel stack" aria-label="Pre-Trip Inspection">
      <button type="button" className="hj-link-btn" onClick={onBack}>← All inspections</button>
      <h2>Pre-Trip Inspection{equipment ? ` · ${equipment.equipment_no} ${equipment.description || ''}` : ''}</h2>
      <p className="small muted">{niceDate(trip.work_date)}{trip.job_number ? ` · Job ${trip.job_number}` : ''} · By {trip.inspector}{trip.meter_reading != null ? ` · Meter ${trip.meter_reading}` : ''}</p>
      <ul className="sf-trip-items">
        {items.map(([k, val]) => {
          const bad = PRE_TRIP_FAIL.includes(String(val).toLowerCase());
          return (
            <li key={k} id={`item-${k}`} className={bad ? 'sf-q-failed' : ''}>
              <span className={`sf-mark ${bad ? 'bad' : 'ok'}`} aria-label={bad ? 'Failed' : 'Passed'}>{bad ? '!' : <Icon name="check" size={11} />}</span>
              {titleCase(k)} <span className="muted small">({String(val)})</span>
            </li>
          );
        })}
        {!items.length && <li className="muted">No items recorded.</li>}
      </ul>
      {trip.notes && <p className="sf-body">{trip.notes}</p>}
      {trip.repair_request_id && <p className="small">A repair request was opened: <Link to="/requests/repairs">Repair Requests</Link>.</p>}
    </section>
  );
}
