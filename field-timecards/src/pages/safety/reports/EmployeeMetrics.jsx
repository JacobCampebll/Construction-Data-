import { useState } from 'react';
import { Link } from 'react-router-dom';
import { db, must, friendly } from '../../../lib/supabase.js';
import { today as todayFn } from '../../../lib/dates.js';
import { useLoad, ErrorNote } from '../../../components/ui.jsx';
import Icon from '../../../components/hj/Icon.jsx';
import { PickLink } from '../../../components/hj/HistoryFilters.jsx';
import HistoryTable from '../../../components/hj/HistoryTable.jsx';
import { toCsv, download } from '../../../lib/csv.js';
import { presetRange } from '../../../components/hj/FilterPanel.jsx';
import { employeeMetrics, groupMembers } from '../../../lib/safetyReports.js';
import { SafetyPage } from '../common.jsx';
import TemplateMenu, { DateRangeRow, freshRange } from './TemplateMenu.jsx';

const REPORT = 'safety-employee-metrics';
const BUILT_IN = 'Employee Metrics Default Report';
const TYPES = [['Facility', 'Facility'], ['Equipment', 'Equipment']];
const defaults = (today) => ({
  range: { preset: 'lastMonth', ...presetRange('lastMonth', today) }, group: '', types: [],
  inactive: false, empty: false, criteria: false, emailTo: '',
});

const COLUMNS = [
  { key: 'code', label: 'Code' },
  { key: 'employee', label: 'Employee' },
  { key: 'onsite', label: 'Meetings On-site', num: true },
  { key: 'attended', label: 'Meetings Attended', num: true },
  { key: 'pct', label: 'Attendance %', num: true, get: (r) => r.pct ?? -1, csv: (r) => (r.pct == null ? '—' : `${r.pct}%`), render: (r) => (r.pct == null ? '—' : `${r.pct}%`) },
  { key: 'training', label: 'Training Hours', num: true, sortable: false, get: () => '—' },
  { key: 'inspections', label: 'Inspections Recorded', num: true },
  { key: 'failed', label: 'Items Failed Found', num: true },
  { key: 'observations', label: 'Observations Submitted', num: true },
  { key: 'incidents', label: 'Incidents Involved', num: true },
];

// Everything the report counts, for one date range.
async function loadMetrics({ from, to }) {
  const opt = async (q) => { const { data, error } = await q; return error ? [] : data || []; };
  const ts = (d, end) => (d ? `${d}T${end ? '23:59:59' : '00:00:00'}` : null);
  let meetings = db.from('safety_meeting').select('id,meeting_date').limit(5000);
  let forms = db.from('safety_form').select('id,template_id,status,submitted_by,answers,work_date').limit(5000);
  let trips = db.from('pre_trip_inspection').select('id,inspector,items,work_date').limit(5000);
  let obs = db.from('safety_observation').select('id,created_by,observed_at').limit(5000);
  let inc = db.from('safety_incident').select('id,injured_employee_id,occurred_at').limit(5000);
  if (from) { meetings = meetings.gte('meeting_date', from); forms = forms.gte('work_date', from); trips = trips.gte('work_date', from); obs = obs.gte('observed_at', ts(from)); inc = inc.gte('occurred_at', ts(from)); }
  if (to) { meetings = meetings.lte('meeting_date', to); forms = forms.lte('work_date', to); trips = trips.lte('work_date', to); obs = obs.lte('observed_at', ts(to, true)); inc = inc.lte('occurred_at', ts(to, true)); }
  const m = must(await meetings);
  const ids = m.map((x) => x.id);
  return {
    meetings: m,
    attendees: ids.length ? must(await db.from('safety_meeting_attendee').select('meeting_id,employee_id,signed_at').in('meeting_id', ids)) : [],
    forms: await opt(forms), trips: await opt(trips), observations: await opt(obs), incidents: await opt(inc),
    templates: await opt(db.from('safety_form_template').select('id,fields')),
    employees: must(await db.from('employee').select('id,employee_no,first_name,last_name,email,active,pay_class_id').limit(10000)),
    users: await opt(db.from('app_user').select('email,employee_id').limit(5000)),
  };
}

// /safety/reports/employee-metrics
export default function EmployeeMetrics() {
  const today = todayFn();
  const [f, setF] = useState(() => defaults(today));
  const [tpl, setTpl] = useState(BUILT_IN);
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [note, setNote] = useState(null);
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const groups = useLoad(async () => {
    const { data, error } = await db.from('filter_group').select('id,name,applies_to').in('applies_to', ['employee', 'pay_class']).order('name');
    return error ? [] : data || [];
  }, []);

  async function run() {
    setErr(''); setNote(null); setBusy(true);
    try {
      const d = await loadMetrics(f.range);
      const group = (groups.data || []).find((g) => g.id === f.group);
      const items = group ? (await db.from('filter_group_item').select('group_id,value').eq('group_id', group.id)).data || [] : [];
      const out = employeeMetrics({
        ...d, members: groupMembers(group, items, d.employees), types: f.types, includeInactive: f.inactive, includeEmpty: f.empty,
      });
      setRows(out);
      if (f.emailTo.trim()) {
        const criteria = f.criteria ? `${criteriaLine(f, group)}\n` : '';
        download('Employee Metrics.csv', `${criteria}${toCsv(out, COLUMNS.map((c) => ({ label: c.label, get: (r) => (c.csv ? c.csv(r) : c.get ? c.get(r) : r[c.key]) })))}`);
        setNote({ to: f.emailTo.trim(), subject: `Employee Metrics Report ${f.range.from} to ${f.range.to}` });
      }
    } catch (e) {
      setErr(friendly(e));
    } finally { setBusy(false); }
  }
  const groupName = (groups.data || []).find((g) => g.id === f.group)?.name;

  return (
    <SafetyPage title="Employee Metrics Report">
      <p className="sf-intro"><i>Use the <Link to="/setup">Groups</Link> page to set up employee and pay class groups for this report.</i></p>
      <section className="sf-report-form" aria-label="Report options">
        <div className="sf-kvrow"><b>Template:</b>
          <TemplateMenu report={REPORT} builtIn={BUILT_IN} current={f} name={tpl} setName={setTpl}
            onPick={(n, v) => setF(v ? { ...defaults(today), ...v, range: freshRange(v.range, today) } : defaults(today))} />
          <span className="sf-hint-chip"><Icon name="pluscircle" size={12} /> Save your filters and report layout to a template here.</span>
        </div>
        <div className="sf-kvrow"><b>Date Range:</b><DateRangeRow value={f.range} onChange={(range) => set({ range })} today={today} /></div>
        <div className="sf-kvrow"><b>Groups:</b>
          <select aria-label="Groups" value={f.group} onChange={(e) => set({ group: e.target.value })}>
            <option value="">All Employees</option>
            {(groups.data || []).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </div>
        <div className="sf-kvrow"><PickLink label="Inspection Type" options={TYPES} value={f.types} onChange={(types) => set({ types })} /></div>
        <div className="sf-kvrow sf-checks">
          <label className="hj-radio"><input type="checkbox" checked={f.inactive} onChange={(e) => set({ inactive: e.target.checked })} />Include inactive employees</label>
          <label className="hj-radio"><input type="checkbox" checked={f.empty} onChange={(e) => set({ empty: e.target.checked })} />Include employees without recorded data</label>
          <label className="hj-radio"><input type="checkbox" checked={f.criteria} onChange={(e) => set({ criteria: e.target.checked })} />Include metrics criteria. Email to
            <input type="email" aria-label="Email to" value={f.emailTo} onChange={(e) => set({ emailTo: e.target.value })} /> (all columns).</label>
        </div>
        <div className="sf-report-buttons">
          <button type="button" className="btn hj-btn outline" onClick={() => { setTpl(BUILT_IN); setF(defaults(today)); setRows(null); setNote(null); }}><Icon name="close" size={12} /> Clear</button>
          <button type="button" className="btn hj-btn run" onClick={run} disabled={busy}><Icon name="checkcircle" size={12} /> {busy ? 'Running…' : 'Run Report'}</button>
        </div>
      </section>
      <ErrorNote error={err} />
      {note && (
        <p className="banner" role="status">Email delivery isn't set up yet — the file was downloaded so you can attach it.{' '}
          <a href={`mailto:${encodeURIComponent(note.to)}?subject=${encodeURIComponent(note.subject)}`}>Open an e-mail to {note.to}</a>
        </p>
      )}
      {rows && (
        <HistoryTable title="Employee Metrics Report" fileName="Employee Metrics" columns={COLUMNS} rows={rows}
          subtitle={`${f.range.from || 'Start'} to ${f.range.to || 'today'}${groupName ? ` · ${groupName}` : ''}${f.types.length ? ` · ${f.types.join(', ')}` : ''}`}
          initialSort={{ key: 'employee', dir: 'asc' }} emptyText="No employees with recorded data in these dates" />
      )}
    </SafetyPage>
  );
}

function criteriaLine(f, group) {
  return `Employee Metrics Report: ${f.range.from || 'start'} to ${f.range.to || 'today'}; Group: ${group?.name || 'All Employees'}; Inspection Type: ${f.types.join(', ') || 'All'}`;
}
