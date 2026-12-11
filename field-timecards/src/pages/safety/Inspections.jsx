import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { db, must } from '../../lib/supabase.js';
import { useLoad, ErrorNote, Modal } from '../../components/ui.jsx';
import { Spinner } from '../../components/hj/Feedback.jsx';
import Icon from '../../components/hj/Icon.jsx';
import HistoryFilters, { useHistoryFilters, HISTORY_PRESETS } from '../../components/hj/HistoryFilters.jsx';
import HistoryTable from '../../components/hj/HistoryTable.jsx';
import { FORM_KINDS } from '../../lib/fieldOps.js';
import { label } from '../../lib/safety.js';
import {
  inspectionCounts, preTripCounts, filterHistory, recorderName, shortDate, shortTime,
} from '../../lib/safetyData.js';
import { SafetyPage, useRecorders, useJobs, useEmployees, employeeOptions, sameEmail, filterLine } from './common.jsx';
import { loadPreTrips } from './preTrips.js';
import { formPhotos, formNotes, equipmentText, formReport, tripReport, jobLocations } from './InspectionDetail.jsx';
import { isPcTemplate } from '../../lib/projectControls.js';

export { InspectionDetail } from './InspectionDetail.jsx';

export { loadPreTrips };

export const INSPECTION_STATUS = [
  ['failed', 'Has failed items'], ['passed', 'All passed'], ['draft', 'Draft'], ['submitted', 'Submitted'], ['locked', 'Locked'],
];
const RESULT = ['failed', 'passed'];

// Status filter: result choices (failed / passed) and form statuses each narrow the list.
export function matchesStatus(row, picked = []) {
  const res = picked.filter((s) => RESULT.includes(s));
  const st = picked.filter((s) => !RESULT.includes(s));
  if (res.length && !res.includes(row.counts.failed ? 'failed' : 'passed')) return false;
  if (st.length && !st.includes(row.status)) return false;
  return true;
}

/*
 * Inspection History rows: filled forms (not Project Controls items; drafts only for their
 * author and the office) and pre-trips. Shared with the Field App Inspections page.
 */
export function inspectionRows({ forms = [], trips = [], templates = [], equipment = [], users = [], me = {} } = {}) {
  const tById = Object.fromEntries((templates || []).map((t) => [t.id, t]));
  const eqById = Object.fromEntries((equipment || []).map((e) => [e.id, e]));
  const empOf = Object.fromEntries((users || []).filter((u) => u.employee_id).map((u) => [String(u.email).toLowerCase(), u.employee_id]));
  return [
    ...(forms || [])
      // Project Controls items (Field App Issues, RFIs, Dig Permits) are not inspections.
      .filter((r) => !r.answers?._pc)
      // Drafts show only to their author and the office.
      .filter((r) => r.status !== 'draft' || me.isOffice || sameEmail(r.submitted_by, me.email))
      .map((r) => {
        const t = tById[r.template_id];
        const ph = formPhotos(r);
        return {
          id: r.id, source: 'form', form: r, template: t, date: r.submitted_at || r.created_at, work_date: r.work_date, job_number: r.job_number || '',
          formId: r.template_id, formName: t?.name || label(FORM_KINDS, r.kind), version: t?.version || 1, type: 'Facility', equipment: '',
          status: r.status, recorder: r.submitted_by, counts: inspectionCounts(t?.fields, r.answers), operators: [], equipmentId: '',
          photos: ph.all.length, notes: formNotes(r),
        };
      }),
    ...(trips || []).map((p) => {
      const e = eqById[p.equipment_id];
      return {
        id: `pt-${p.id}`, source: 'trip', trip: p, equipmentRow: e, date: p.created_at, work_date: p.work_date, job_number: p.job_number || '',
        formId: 'pretrip', formName: 'Pre-Trip Inspection', version: 1, type: 'Equipment', equipment: equipmentText(e),
        status: 'submitted', recorder: p.inspector, counts: preTripCounts(p.items), equipmentId: p.equipment_id,
        operators: [e?.default_operator_id, empOf[String(p.inspector || '').toLowerCase()]].filter(Boolean),
        photos: 0, notes: String(p.notes || '').trim(),
      };
    }),
  ];
}

// /safety/inspections: Inspection History, with TACCon's "New Inspection".
export default function Inspections({ me }) {
  const nav = useNavigate();
  const [choosing, setChoosing] = useState(false);
  const templates = useLoad(async () => must(await db.from('safety_form_template').select('*').order('kind').order('name')), []);
  const equipment = useLoad(async () => {
    const { data, error } = await db.from('equipment').select('id,equipment_no,description,default_operator_id').order('equipment_no').limit(5000);
    return error ? [] : data || [];
  }, []);
  const users = useLoad(async () => {
    const { data, error } = await db.from('app_user').select('email,employee_id').limit(2000);
    return error ? [] : data || [];
  }, []);
  const emps = useEmployees();
  const formOpts = useMemo(() => [...(templates.data || []).map((t) => [t.id, t.name]), ['pretrip', 'Pre-Trip Inspection']], [templates.data]);
  const advanced = useMemo(() => [
    { key: 'operators', label: 'Operators', options: employeeOptions(emps.data || []) },
    { key: 'equipment', label: 'Equipment', options: (equipment.data || []).map((e) => [e.id, equipmentText(e)]) },
    { key: 'type', label: 'Type', type: 'select', allLabel: 'All Types', options: [['Facility', 'Facility'], ['Equipment', 'Equipment']] },
    { key: 'forms', label: 'Forms', options: formOpts },
    { key: 'status', label: 'Status', options: INSPECTION_STATUS },
  ], [formOpts, emps.data, equipment.data]);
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
  const all = inspectionRows({
    forms: forms.data || [], trips: trips.data?.trips || [], templates: templates.data || [],
    equipment: [...(equipment.data || []), ...(trips.data?.equipment || [])], users: users.data || [], me,
  });
  const canManage = me.isOffice || me.isSafety;
  const jobs = useJobs(all.map((r) => r.job_number));
  const rows = filterHistory(all, v, { date: (r) => r.work_date, job: (r) => r.job_number, recorder: (r) => r.recorder })
    .filter((r) => (!v.forms.length || v.forms.includes(r.formId))
      && (!v.type || v.type === r.type)
      && (!v.equipment.length || v.equipment.includes(r.equipmentId))
      && (!v.operators.length || r.operators.some((o) => v.operators.includes(o)))
      && matchesStatus(r, v.status));
  const active = (templates.data || []).filter((t) => t.active && !isPcTemplate(t));
  const jobQ = v.jobs.length === 1 ? `&job=${encodeURIComponent(v.jobs[0])}` : '';
  const formText = (r) => `${r.formName}${r.version > 1 ? ` (${r.version})` : ''}`;

  async function makePdf(picked, opts) {
    const { inspectionPdf } = await import('../../lib/pdf.js');
    const locs = await jobLocations(picked.map((r) => r.job_number));
    const reports = picked.map((r) => {
      const base = { job: jobs.text(r.job_number), location: locs[r.job_number], names: rec.names };
      return r.source === 'trip'
        ? tripReport({ ...base, trip: r.trip, equipment: r.equipmentRow })
        : formReport({ ...base, form: r.form, template: r.template });
    });
    return inspectionPdf(reports, opts);
  }

  const cols = [
    {
      key: 'date', label: 'Inspection Date', get: (r) => `${r.work_date} ${r.date || ''}`,
      render: (r) => <span className="sf-dt">{shortDate(r.work_date)}<small>{shortTime(r.date)}</small></span>,
      csv: (r) => shortDate(r.work_date),
    },
    { key: 'job', label: 'Job', get: (r) => jobs.text(r.job_number) },
    { key: 'recorder', label: 'Recorder', get: (r) => recorderName(r.recorder, rec.names), render: (r) => <span className="sf-upper">{recorderName(r.recorder, rec.names)}</span> },
    { key: 'type', label: 'Type' },
    { key: 'equipment', label: 'Equipment' },
    { key: 'form', label: 'Form', get: formText, render: (r) => <Link to={`/safety/inspections/${r.id}`}>{formText(r)}</Link> },
    {
      key: 'results', label: 'Results', get: (r) => r.counts.failed * 100000 + r.counts.inspected,
      csv: (r) => `Inspected Items: ${r.counts.inspected}; Passed ${r.counts.passed}; Failed ${r.counts.failed}`,
      render: (r) => (
        <span className="sf-results">
          <span className="sf-pill">Inspected Items: {r.counts.inspected}</span>
          <span className="sf-ok"><Icon name="check" size={11} /> {r.counts.passed} ({r.counts.passPct}%)</span>
          <span className={r.counts.failed ? 'sf-red' : 'muted'}><b>!</b> {r.counts.failed} ({r.counts.failPct}%)</span>
          {r.status === 'draft' && <span className="tag sf-draft">Draft</span>}
        </span>
      ),
    },
    {
      key: 'icons', label: '', sortable: false, get: () => '',
      render: (r) => (
        <span className="sf-icons">
          {r.photos > 0 && <span title={`${r.photos} photo${r.photos === 1 ? '' : 's'}`} aria-label="Has photos"><Icon name="paperclip" size={13} /></span>}
          {r.notes && <span title="Has notes" aria-label="Has notes"><Icon name="file" size={13} /></span>}
        </span>
      ),
    },
  ];
  const csvColumns = [
    { label: 'Date', get: (r) => shortDate(r.work_date) },
    { label: 'Job', get: (r) => jobs.text(r.job_number) },
    { label: 'Recorder', get: (r) => recorderName(r.recorder, rec.names) },
    { label: 'Type', get: (r) => r.type },
    { label: 'Equipment', get: (r) => r.equipment },
    { label: 'Form', get: formText },
    { label: 'Inspected', get: (r) => r.counts.inspected },
    { label: 'Passed', get: (r) => r.counts.passed },
    { label: 'Failed', get: (r) => r.counts.failed },
  ];

  return (
    <SafetyPage title="Inspection History">
      <HistoryFilters dateLabel="Inspection Date Range" value={v} defaults={f.defaults} onApply={f.apply} advanced={advanced}
        basic={[{ key: 'jobs', label: 'Jobs', options: jobs.options }, { key: 'recorders', label: 'Recorders', options: rec.options }]} />
      <ErrorNote error={templates.error || forms.error} />
      <HistoryTable
        title="Inspection History" fileName="Inspections" subtitle={filterLine(v, HISTORY_PRESETS)}
        columns={cols} rows={rows} loading={forms.loading || trips.loading} initialSort={{ key: 'date', dir: 'desc' }}
        makePdf={makePdf} csvColumns={csvColumns}
        pdfOptions={[{ key: 'passed', label: 'Passed items' }, { key: 'photos', label: 'Photos' }]}
        onRowClick={(r) => nav(`/safety/inspections/${r.id}`)}
        toolbar={<button type="button" className="btn hj-btn run" onClick={() => setChoosing(true)}>New Inspection</button>}
      />
      {choosing && (
        <Modal title="Start a form" onClose={() => setChoosing(false)} className="sf-modal">
          {templates.loading ? <Spinner /> : !active.length ? (
            <p className="small muted">No forms set up yet.{canManage ? ' Build them under Setup › Inspection Forms.' : ' Office or safety sets them up.'}</p>
          ) : (
            <ul className="sf-pick-list sf-start-list">
              {active.map((t) => (
                <li key={t.id}>
                  <button type="button" className="btn hj-btn outline" onClick={() => nav(`/safety/inspections/new?template=${t.id}${jobQ}`)}>{t.name}</button>
                </li>
              ))}
            </ul>
          )}
          {canManage && <Link className="hj-link-btn" to="/safety/setup/forms">Set up forms</Link>}
        </Modal>
      )}
    </SafetyPage>
  );
}
