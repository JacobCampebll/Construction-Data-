import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { db } from '../../../lib/supabase.js';
import { today as todayFn } from '../../../lib/dates.js';
import { useLoad, ErrorNote } from '../../../components/ui.jsx';
import DataGrid, { cellValue } from '../../../components/hj/DataGrid.jsx';
import FilterPanel, { presetRange } from '../../../components/hj/FilterPanel.jsx';
import Icon from '../../../components/hj/Icon.jsx';
import { PickLink } from '../../../components/hj/HistoryFilters.jsx';
import { toCsv, download } from '../../../lib/csv.js';
import { INCIDENT_TYPES, SEVERITIES, INCIDENT_STATUS, OBSERVATION_KINDS, label } from '../../../lib/safety.js';
import {
  inspectionCounts, preTripCounts, recorderName, namesByEmail, shortDate, shortTime, inRange, splitObservation,
} from '../../../lib/safetyData.js';
import {
  countBy, inspectionIssues, byMonth, passRateByMonth, observationFacts, ISSUE_LEGEND,
} from '../../../lib/safetyReports.js';
import { SafetyPage, useJobs } from '../common.jsx';
import { Donut, Bars, ChartCarousel } from './charts.jsx';

export const ANALYTICS_TABS = [['inspections', 'Inspections'], ['near_miss', 'Near Miss'], ['incidents', 'Incidents'], ['observations', 'Observations']];
const PRESETS = [['last30', 'Last 30 Days'], ['last90', 'Last 90 Days'], ['thisMonth', 'This Month'], ['lastMonth', 'Last Month'], ['thisYear', 'This Year'], ['all', 'All'], ['custom', 'Custom']];
const ISSUE_OPEN = ['Issue Reported', 'In Progress', 'On Hold'];
const opt = async (q) => { const { data, error } = await q; return error ? [] : data || []; };

async function loadAll() {
  return {
    forms: (await opt(db.from('safety_form').select('id,template_id,job_number,work_date,submitted_at,created_at,submitted_by,status,answers').limit(5000))).filter((f) => f.status !== 'draft'),
    templates: await opt(db.from('safety_form_template').select('id,name,fields')),
    trips: await opt(db.from('pre_trip_inspection').select('id,job_number,work_date,created_at,inspector,items').limit(5000)),
    incidents: await opt(db.from('safety_incident').select('id,job_number,occurred_at,incident_type,severity,status,description,created_by').limit(5000)),
    observations: await opt(db.from('safety_observation').select('id,job_number,observed_at,kind,body,created_by').limit(5000)),
    comments: await opt(db.from('safety_observation_comment').select('observation_id').limit(10000)),
    users: await opt(db.from('app_user').select('email,display_name,employee_id').limit(5000)),
    employees: await opt(db.from('employee').select('id,department_id').limit(10000)),
    departments: await opt(db.from('department').select('id,code,description')),
  };
}

// /safety/reports/analytics
export default function Analytics() {
  const today = todayFn();
  const [tab, setTab] = useState('inspections');
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(() => ({ date: { preset: 'thisYear', ...presetRange('thisYear', today) }, jobs: [], recorders: [] }));
  const data = useLoad(loadAll, []);
  const d = data.data || {};
  const names = useMemo(() => namesByEmail(d.users || []), [d.users]);
  const jobs = useJobs([...(d.forms || []), ...(d.observations || []), ...(d.incidents || [])].map((r) => r.job_number));
  const recOptions = useMemo(() => (d.users || []).filter((u) => u.email).map((u) => [u.email.toLowerCase(), u.display_name || u.email]), [d.users]);
  // BU Name: the recorder employee's department.
  const bu = useMemo(() => {
    const dept = Object.fromEntries((d.departments || []).map((x) => [x.id, x.description || x.code]));
    const empDept = Object.fromEntries((d.employees || []).map((e) => [e.id, dept[e.department_id] || '']));
    return Object.fromEntries((d.users || []).filter((u) => u.employee_id).map((u) => [u.email.toLowerCase(), empDept[u.employee_id] || '']));
  }, [d.departments, d.employees, d.users]);
  const keep = (date, job, email) => inRange(date, f.date.from, f.date.to)
    && (!f.jobs.length || f.jobs.includes(job || '')) && (!f.recorders.length || f.recorders.includes(String(email || '').toLowerCase()));
  const who = (email) => recorderName(email, names);
  const jobName = (n) => (n ? jobs.text(n) : 'Company-wide');

  const view = useMemo(() => buildTab(tab, d, { keep, who, jobName, bu }), [tab, data.data, f, names, jobs.text, bu]); // eslint-disable-line react-hooks/exhaustive-deps

  const sections = [
    { key: 'date', label: 'Date Range', icon: 'calendar', type: 'date', presets: PRESETS },
    { key: 'jobs', label: 'Jobs', icon: 'jobs', type: 'custom', render: (dr, set) => <PickLink label="Jobs" options={jobs.options} value={dr.jobs || []} onChange={(v) => set('jobs', v)} /> },
    { key: 'recorders', label: 'Recorders', icon: 'user', type: 'custom', render: (dr, set) => <PickLink label="Recorders" options={recOptions} value={dr.recorders || []} onChange={(v) => set('recorders', v)} /> },
  ];

  function copy() {
    const cols = view.columns.filter((c) => c.label && c.key !== 'view');
    const text = [cols.map((c) => c.label).join('\t'), ...view.rows.map((r) => cols.map((c) => String(c.csv ? c.csv(r) : cellValue(c, r) ?? '')).join('\t'))].join('\n');
    navigator.clipboard?.writeText(text).catch(() => {});
  }

  return (
    <SafetyPage label="Analytics" className="sf-analytics">
      <div className="sf-title-row sf-analytics-bar">
        <h1 className="sf-title">Analytics</h1>
        <div className="sf-an-tabs" role="group" aria-label="Analytics">
          {ANALYTICS_TABS.map(([k, l]) => <button key={k} type="button" aria-pressed={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
        </div>
      </div>
      <FilterPanel title="Filters" header sections={sections} value={f} onApply={setF} open={open} onOpenChange={setOpen} today={today} />
      <button type="button" className="sf-print-tab" aria-label="Print" title="Print" onClick={() => window.print()}><Icon name="print" size={16} /></button>
      <ErrorNote error={data.error} />
      <ChartCarousel key={tab} charts={view.charts} pinKey={`sf:analytics:pin:${tab}`} />
      <section className="panel sf-an-grid" aria-label={`${view.title} list`}>
        <div className="sf-an-grid-tools">
          <button type="button" className="hj-link-btn" aria-label="Export to Excel" title="Export to Excel" onClick={() => download(`${view.title}.csv`, toCsv(view.rows, view.columns.filter((c) => c.label && c.key !== 'view').map((c) => ({ label: c.label, get: (r) => (c.csv ? c.csv(r) : cellValue(c, r)) }))))}><Icon name="excel" size={15} /></button>
          <button type="button" className="hj-link-btn" aria-label="Copy" title="Copy" onClick={copy}><Icon name="copy" size={15} /></button>
        </div>
        <DataGrid key={tab} className="sf-an-table" columns={view.columns} rows={view.rows} loading={data.loading} hideToolbar rowGroups
          groupHint="Drag a column header here to group by that column" initialSort={{ key: 'date', dir: 'desc' }}
          paging={{ pageSize: 10, sizes: [10, 25, 50, 100, 200], always: true, style: 'grid' }} emptyText="No data" />
      </section>
    </SafetyPage>
  );
}

const dateCol = (get) => ({
  key: 'date', label: 'Date/Time', get, render: (r) => <span className="sf-dt">{shortDate(get(r))}<small>{shortTime(get(r))}</small></span>,
  csv: (r) => `${shortDate(get(r))} ${shortTime(get(r))}`.trim(),
});
const viewCol = (to) => ({ key: 'view', label: '', sortable: false, filterable: false, get: () => '', render: (r) => <Link to={to(r)} className="sf-view"><Icon name="search" size={11} /> View</Link> });

// Charts and grid of one tab.
export function buildTab(tab, d, { keep, who, jobName, bu }) {
  if (tab === 'inspections') {
    const tById = Object.fromEntries((d.templates || []).map((t) => [t.id, t]));
    const forms = (d.forms || []).filter((x) => keep(x.work_date, x.job_number, x.submitted_by));
    const trips = (d.trips || []).filter((x) => keep(x.work_date, x.job_number, x.inspector));
    const rows = [
      ...forms.map((x) => { const c = inspectionCounts(tById[x.template_id]?.fields, x.answers); return { id: x.id, to: `/safety/inspections/${x.id}`, at: x.submitted_at || x.created_at || x.work_date, date: x.work_date, job: x.job_number, email: x.submitted_by, form: tById[x.template_id]?.name || 'Form', type: 'Facility', passed: c.passed, failed: c.failed }; }),
      ...trips.map((x) => { const c = preTripCounts(x.items); return { id: `pt-${x.id}`, to: `/safety/inspections/pt-${x.id}`, at: x.created_at || x.work_date, date: x.work_date, job: x.job_number, email: x.inspector, form: 'Pre-Trip Inspection', type: 'Equipment', passed: c.passed, failed: c.failed }; }),
    ];
    const issues = inspectionIssues({ forms, templates: d.templates || [], trips });
    return {
      title: 'Inspections',
      charts: [
        { title: 'Inspection Issues Found', render: () => <Donut data={countBy(issues, 'status', ISSUE_LEGEND.slice(0, 5)).concat(countBy(issues, 'status').filter(([s]) => !ISSUE_LEGEND.slice(0, 5).includes(s)))} /> },
        { title: 'Issues by Job', render: () => <Bars data={countBy(issues, (x) => jobName(x.job))} /> },
        { title: 'Issues by Form', render: () => <Bars data={countBy(issues, 'form')} /> },
        { title: 'Inspections by Recorder', render: () => <Bars data={countBy(rows, (x) => who(x.email))} /> },
        { title: 'Pass Rate by Month', render: () => <Bars data={passRateByMonth(rows)} suffix="%" max={100} /> },
        { title: 'Inspections by Type', render: () => <Donut data={countBy(rows, 'type', ['Facility', 'Equipment'])} /> },
        { title: 'Open Issues by Assignee', render: () => <Bars data={countBy(issues.filter((x) => ISSUE_OPEN.includes(x.status)).flatMap((x) => (x.assignees.length ? x.assignees : ['Unassigned']).map((a) => ({ a }))), 'a')} /> },
      ],
      rows,
      columns: [
        viewCol((r) => r.to), dateCol((r) => r.at),
        { key: 'bu', label: 'BU Name', get: (r) => bu[String(r.email || '').toLowerCase()] || '' },
        { key: 'job', label: 'Job Name', get: (r) => jobName(r.job) },
        { key: 'recorder', label: 'Recorder Name', get: (r) => who(r.email) },
        { key: 'form', label: 'Form' }, { key: 'type', label: 'Type' },
        { key: 'passed', label: 'Items Passed', num: true }, { key: 'failed', label: 'Items Failed', num: true },
      ],
    };
  }
  if (tab === 'near_miss') {
    const rows = [
      ...(d.incidents || []).filter((x) => x.incident_type === 'near_miss' && keep(x.occurred_at, x.job_number, x.created_by))
        .map((x) => ({ id: `i${x.id}`, at: x.occurred_at, job: x.job_number, email: x.created_by, source: 'Incident', text: x.description })),
      ...(d.observations || []).filter((x) => x.kind === 'near_miss' && keep(x.observed_at, x.job_number, x.created_by))
        .map((x) => ({ id: `o${x.id}`, at: x.observed_at, job: x.job_number, email: x.created_by, source: 'Observation', text: splitObservation(x.body).text })),
    ];
    return {
      title: 'Near Miss',
      charts: [
        { title: 'Near Misses by Month', render: () => <Bars data={byMonth(rows, (x) => x.at)} max={undefined} /> },
        { title: 'Near Misses by Job', render: () => <Bars data={countBy(rows, (x) => jobName(x.job))} /> },
      ],
      rows,
      columns: [
        dateCol((r) => r.at), { key: 'job', label: 'Job Name', get: (r) => jobName(r.job) }, { key: 'recorder', label: 'Recorder Name', get: (r) => who(r.email) },
        { key: 'source', label: 'Source' }, { key: 'text', label: 'Description', render: (r) => <span className="sf-trunc wide" title={r.text}>{r.text}</span> },
      ],
    };
  }
  if (tab === 'incidents') {
    const rows = (d.incidents || []).filter((x) => keep(x.occurred_at, x.job_number, x.created_by))
      .map((x) => ({ id: x.id, at: x.occurred_at, job: x.job_number, email: x.created_by, type: label(INCIDENT_TYPES, x.incident_type), severity: label(SEVERITIES, x.severity), status: INCIDENT_STATUS[x.status] || x.status, text: x.description }));
    return {
      title: 'Incidents',
      charts: [
        { title: 'Incidents by Type', render: () => <Bars data={countBy(rows, 'type')} /> },
        { title: 'Incidents by Severity', render: () => <Donut data={countBy(rows, 'severity', SEVERITIES.map(([, l]) => l))} /> },
        { title: 'Incidents by Status', render: () => <Donut data={countBy(rows, 'status', Object.values(INCIDENT_STATUS))} /> },
      ],
      rows,
      columns: [
        dateCol((r) => r.at), { key: 'job', label: 'Job Name', get: (r) => jobName(r.job) }, { key: 'recorder', label: 'Recorder Name', get: (r) => who(r.email) },
        { key: 'type', label: 'Type' }, { key: 'severity', label: 'Severity' }, { key: 'status', label: 'Status' },
        { key: 'text', label: 'Description', render: (r) => <span className="sf-trunc wide" title={r.text}>{r.text}</span> },
      ],
    };
  }
  const cc = {};
  for (const c of d.comments || []) cc[c.observation_id] = (cc[c.observation_id] || 0) + 1;
  const rows = (d.observations || []).filter((x) => keep(x.observed_at, x.job_number, x.created_by)).map((x) => {
    const o = observationFacts(x);
    return { id: x.id, at: x.observed_at, job: x.job_number, email: x.created_by, kind: label(OBSERVATION_KINDS, x.kind), sign: o.sign, cause: o.cause, otype: o.type, text: o.text, comments: cc[x.id] || 0 };
  });
  return {
    title: 'Observations',
    charts: [
      { title: 'Positive vs Negative', render: () => <Donut data={countBy(rows, 'sign', ['Positive', 'Negative'])} /> },
      { title: 'Observations by Kind', render: () => <Bars data={countBy(rows, 'kind')} /> },
      { title: 'Observations by Cause', render: () => <Bars data={countBy(rows.filter((x) => x.cause), 'cause')} /> },
      { title: 'Observations by Type', render: () => <Bars data={countBy(rows.filter((x) => x.otype), 'otype')} /> },
    ],
    rows,
    columns: [
      dateCol((r) => r.at), { key: 'job', label: 'Job Name', get: (r) => jobName(r.job) }, { key: 'recorder', label: 'Recorder Name', get: (r) => who(r.email) },
      { key: 'kind', label: 'Kind' }, { key: 'text', label: 'Description', render: (r) => <span className="sf-trunc wide" title={r.text}>{r.text}</span> },
      { key: 'comments', label: 'Comments', num: true },
    ],
  };
}
