// Safety reports: Employee Metrics rows and Analytics counts. Pure helpers.
import { isReservedKey } from './fieldOps.js';
import { easternDay, inspectionCounts, preTripCounts, preTripAnswer, titleCase, FOLLOWUP_KEY, DEFAULT_STATUS, splitObservation } from './safetyData.js';

const lower = (s) => String(s || '').trim().toLowerCase();
const empLabel = (e) => `${e.last_name || ''}, ${e.first_name || ''}`.replace(/^, |, $/g, '').trim() || e.employee_no || '';

/*
 * One row per employee for the Employee Metrics Report.
 *   employees  employee rows; users app_user rows (email, employee_id)
 *   meetings, attendees, forms (+ templates), trips, observations, incidents: rows already in the date range
 *   members    Set of employee ids in the picked group, or null for All Employees
 *   types      ['Facility', 'Equipment'] picked, or [] for both
 */
export function employeeMetrics({
  employees = [], users = [], meetings = [], attendees = [], forms = [], templates = [], trips = [], observations = [], incidents = [],
  members = null, types = [], includeInactive = false, includeEmpty = false,
}) {
  const inRange = new Set(meetings.map((m) => m.id));
  const emailOf = {};
  for (const u of users) if (u.employee_id && u.email) emailOf[u.employee_id] = lower(u.email);
  const tById = Object.fromEntries(templates.map((t) => [t.id, t]));
  const wantFacility = !types.length || types.includes('Facility');
  const wantEquipment = !types.length || types.includes('Equipment');
  const rows = [];
  for (const e of employees) {
    if (!includeInactive && e.active === false) continue;
    if (members && !members.has(e.id)) continue;
    const mine = attendees.filter((a) => a.employee_id === e.id && inRange.has(a.meeting_id));
    const onsite = new Set(mine.map((a) => a.meeting_id)).size;
    const attended = new Set(mine.filter((a) => a.signed_at).map((a) => a.meeting_id)).size;
    const email = emailOf[e.id] || lower(e.email);
    let recorded = 0; let failed = 0;
    if (email) {
      if (wantFacility) {
        for (const f of forms) {
          if (f.status === 'draft' || lower(f.submitted_by) !== email) continue;
          recorded += 1; failed += inspectionCounts(tById[f.template_id]?.fields, f.answers).failed;
        }
      }
      if (wantEquipment) {
        for (const p of trips) {
          if (lower(p.inspector) !== email) continue;
          recorded += 1; failed += preTripCounts(p.items).failed;
        }
      }
    }
    const obs = email ? observations.filter((o) => lower(o.created_by) === email).length : 0;
    const inc = incidents.filter((i) => i.injured_employee_id === e.id).length;
    const row = {
      id: e.id, code: e.employee_no || '', employee: empLabel(e), onsite, attended,
      pct: onsite ? Math.round((attended / onsite) * 100) : null, training: null,
      inspections: recorded, failed, observations: obs, incidents: inc,
    };
    if (!includeEmpty && !onsite && !recorded && !obs && !inc) continue;
    rows.push(row);
  }
  return rows.sort((a, b) => a.employee.localeCompare(b.employee));
}

// Employee ids in a filter group: employee groups list employee ids (or numbers);
// pay class groups list pay class ids.
export function groupMembers(group, items = [], employees = []) {
  if (!group) return null;
  const vals = new Set(items.filter((i) => i.group_id === group.id).map((i) => String(i.value)));
  if (group.applies_to === 'pay_class') return new Set(employees.filter((e) => vals.has(String(e.pay_class_id))).map((e) => e.id));
  return new Set(employees.filter((e) => vals.has(String(e.id)) || vals.has(String(e.employee_no))).map((e) => e.id));
}

// ---------------------------------------------------------------------------
// Analytics
// ---------------------------------------------------------------------------
// [[label, count]] largest first (ties by label). A fixed `order` keeps its order and zeros.
export function countBy(rows, key, order = null) {
  const c = new Map();
  for (const r of rows) {
    const k = typeof key === 'function' ? key(r) : r[key];
    const label = k == null || k === '' ? '(none)' : String(k);
    c.set(label, (c.get(label) || 0) + 1);
  }
  if (order) {
    const extra = [...c.keys()].filter((k) => !order.includes(k));
    return [...order, ...extra].map((k) => [k, c.get(k) || 0]);
  }
  return [...c.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

// "88.6%" style shares of a total (one decimal), for donut callouts.
export const shares = (data) => {
  const total = data.reduce((s, [, n]) => s + n, 0);
  return data.map(([l, n]) => [l, n, total ? `${(Math.round((n / total) * 1000) / 10).toFixed(1)}%` : '0.0%']);
};

export const ISSUE_LEGEND = ['Closed', 'Corrected', 'Excelled', 'In Progress', 'Issue Reported', 'On Hold', 'No Issue'];

// One row per failed inspection item (forms and pre-trips), with its follow-up.
export function inspectionIssues({ forms = [], templates = [], trips = [] }) {
  const tById = Object.fromEntries(templates.map((t) => [t.id, t]));
  const out = [];
  for (const f of forms) {
    if (f.status === 'draft') continue;
    const t = tById[f.template_id];
    const fu = f.answers?.[FOLLOWUP_KEY] || {};
    for (const q of t?.fields || []) {
      if (isReservedKey(q.key) || q.type !== 'yesno' || f.answers?.[q.key] !== 'no') continue;
      out.push({
        date: f.work_date, job: f.job_number || '', form: t?.name || 'Form', recorder: f.submitted_by, item: q.label,
        status: fu[q.key]?.status || DEFAULT_STATUS, assignees: (fu[q.key]?.assignees || []).map((a) => a.name || a.email).filter(Boolean),
      });
    }
  }
  for (const p of trips) {
    for (const [k, v] of Object.entries(p.items || {})) {
      if (preTripAnswer(v) !== 'no') continue;
      out.push({ date: p.work_date, job: p.job_number || '', form: 'Pre-Trip Inspection', recorder: p.inspector, item: titleCase(k), status: DEFAULT_STATUS, assignees: [] });
    }
  }
  return out;
}

const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthKey = (ts) => { const d = easternDay(ts); return d ? d.slice(0, 7) : ''; };
export const monthName = (key) => (key ? `${MONTH[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}` : '');

// Count by month, oldest first.
export function byMonth(rows, dateOf) {
  const c = countBy(rows.filter((r) => dateOf(r)), (r) => monthKey(dateOf(r)));
  return c.sort((a, b) => a[0].localeCompare(b[0])).map(([k, n]) => [monthName(k), n]);
}

// Pass rate (% of inspected items passed) per month, oldest first.
export function passRateByMonth(rows) {
  const m = new Map();
  for (const r of rows) {
    const k = monthKey(r.date);
    if (!k) continue;
    const x = m.get(k) || { passed: 0, inspected: 0 };
    x.passed += r.passed; x.inspected += r.passed + r.failed;
    m.set(k, x);
  }
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]))
    .map(([k, x]) => [monthName(k), x.inspected ? Math.round((x.passed / x.inspected) * 100) : 0]);
}

// Positive vs Negative, cause and type of observations (cause/type from the quick form's last line).
export function observationFacts(o) {
  const x = splitObservation(o.body);
  return { ...x, sign: o.kind === 'positive' ? 'Positive' : 'Negative' };
}
