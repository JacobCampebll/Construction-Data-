// Pure helpers for the Safety module (Outstanding Items, inspections, history filters).
// No database calls here, so every rule can be tested on its own.
import { isReservedKey } from './fieldOps.js';
import { addDays, parse } from './dates.js';

const TZ = 'America/New_York';
const DAY_MS = 86400000;

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

// Eastern calendar day (YYYY-MM-DD) of a timestamp; a plain date passes through.
export function easternDay(ts) {
  if (!ts) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(ts)) return ts;
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ts));
}

// "8/14/2026" and "5:18 PM", as HCSS prints a date over its time.
export function shortDate(ts) {
  const d = easternDay(ts);
  if (!d) return '';
  const [y, m, day] = d.split('-');
  return `${Number(m)}/${Number(day)}/${y}`;
}
export function shortTime(ts) {
  if (!ts || /^\d{4}-\d{2}-\d{2}$/.test(ts)) return '';
  return new Date(ts).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
}

// Whole days from one calendar day to another (never negative).
export function daysBetween(from, to) {
  const a = easternDay(from);
  const b = easternDay(to);
  if (!a || !b) return 0;
  return Math.max(0, Math.round((parse(b) - parse(a)) / DAY_MS));
}

// Inclusive range check on calendar days; a blank end is open.
export function inRange(ts, from, to) {
  const d = easternDay(ts);
  if (!d) return !from && !to;
  if (from && d < from) return false;
  if (to && d > to) return false;
  return true;
}

export { addDays };

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------
const lower = (s) => String(s || '').trim().toLowerCase();

// Display name for an email from app_user rows, else the part before the @.
export function recorderName(email, names = {}) {
  if (!email) return '';
  const known = names[lower(email)];
  if (known) return known;
  return String(email).split('@')[0];
}

export const namesByEmail = (users = []) => Object.fromEntries(users.filter((u) => u.email).map((u) => [lower(u.email), u.display_name || u.email]));

export const titleCase = (s) => String(s || '')
  .replace(/[_-]+/g, ' ').trim().split(/\s+/).filter(Boolean)
  .map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(' ');

// ---------------------------------------------------------------------------
// Inspections
// ---------------------------------------------------------------------------
export const INSPECTION_TYPES = [['Facility', 'Facility'], ['Equipment', 'Equipment']];

// Counts on one inspection: yes/no questions only. "Inspected" = answered yes or no
// (N/A is not inspected). passPct and failPct are whole percents of inspected.
export function inspectionCounts(fields = [], answers = {}) {
  let passed = 0; let failed = 0; let na = 0;
  for (const f of fields || []) {
    if (isReservedKey(f.key) || f.type !== 'yesno') continue;
    const v = answers?.[f.key];
    if (v === 'yes') passed += 1;
    else if (v === 'no') failed += 1;
    else if (v === 'na') na += 1;
  }
  const inspected = passed + failed;
  const pct = (n) => (inspected ? Math.round((n / inspected) * 100) : 0);
  return { total: inspected + na, inspected, passed, failed, na, passPct: pct(passed), failPct: pct(failed) };
}

// Same counts for a pre-trip: items {"lights":"ok","brakes":"defect"}.
export const PRE_TRIP_FAIL = ['defect', 'fail'];
export function preTripCounts(items = {}) {
  let passed = 0; let failed = 0; let na = 0;
  for (const v of Object.values(items || {})) {
    const s = lower(v);
    if (PRE_TRIP_FAIL.includes(s)) failed += 1;
    else if (s === 'na' || s === 'n/a') na += 1;
    else if (s) passed += 1;
  }
  const inspected = passed + failed;
  const pct = (n) => (inspected ? Math.round((n / inspected) * 100) : 0);
  return { total: inspected + na, inspected, passed, failed, na, passPct: pct(passed), failPct: pct(failed) };
}

// Add counts together (dashboard "overall pass %").
export function sumCounts(list) {
  const t = list.reduce((a, c) => ({ inspected: a.inspected + c.inspected, passed: a.passed + c.passed, failed: a.failed + c.failed, na: a.na + c.na }),
    { inspected: 0, passed: 0, failed: 0, na: 0 });
  const pct = (n) => (t.inspected ? Math.round((n / t.inspected) * 100) : 0);
  return { ...t, total: t.inspected + t.na, passPct: pct(t.passed), failPct: pct(t.failed) };
}

// Answer of one pre-trip item: 'yes' (pass), 'no' (fail), 'na' or ''.
export function preTripAnswer(v) {
  const s = lower(v);
  if (PRE_TRIP_FAIL.includes(s)) return 'no';
  if (s === 'na' || s === 'n/a') return 'na';
  return s ? 'yes' : '';
}

// Questions grouped by their optional section, in template order ("General" when none).
export const DEFAULT_SECTION = 'General';
export function groupBySection(fields = []) {
  const out = [];
  const at = {};
  for (const f of fields || []) {
    if (isReservedKey(f.key)) continue;
    const name = String(f.section || '').trim() || DEFAULT_SECTION;
    if (!(name in at)) { at[name] = out.length; out.push({ section: name, fields: [] }); }
    out[at[name]].fields.push(f);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Meetings
// ---------------------------------------------------------------------------
// Attendance on one meeting. Employees = attendees with an employee_id, visitors = the rest.
// Attended = signed. pct = signed employees / employees, rounded; null with no employees.
export function meetingAttendance(attendees = []) {
  const emp = (attendees || []).filter((a) => a.employee_id);
  const vis = (attendees || []).filter((a) => !a.employee_id);
  const signed = (l) => l.filter((a) => a.signed_at).length;
  const e = signed(emp);
  return {
    employees: emp.length, employeesSigned: e, visitors: vis.length, visitorsSigned: signed(vis),
    pct: emp.length ? Math.round((e / emp.length) * 100) : null,
  };
}
export const attendanceText = (a) => `Attendance: ${a.pct == null ? '—' : `${a.pct}%`}`;

// ---------------------------------------------------------------------------
// Outstanding items and their follow-ups
// ---------------------------------------------------------------------------
export const FOLLOWUP_STATUSES = ['Issue Reported', 'In Progress', 'On Hold', 'Corrected', 'No Issue'];
export const DEFAULT_STATUS = 'Issue Reported';
export const CLOSED_STATUSES = ['Corrected', 'No Issue', 'Closed'];
export const FOLLOWUP_KEY = '_followups';
export const DEFAULT_THRESHOLD = 5;
const OPEN_REPAIR = ['open', 'acknowledged', 'in_progress'];

export const isOutstanding = (status) => !CLOSED_STATUSES.includes(status || DEFAULT_STATUS);

// Names on an assignee list, for the table and the search box.
export const assigneeText = (list = []) => (list || []).map((a) => a.name || a.email).filter(Boolean).join(', ');

/*
 * One row per failed inspection item that is not resolved.
 *   forms     safety_form rows (submitted or locked count)
 *   templates safety_form_template rows
 *   preTrips  pre_trip_inspection rows
 *   equipment equipment rows (id, equipment_no, description)
 *   repairs   equipment_repair_request rows (id, status) for pre-trip links
 *   jobs      { job_number: job_name }
 *   names     { email: display name }
 *   today     YYYY-MM-DD
 * Rows that are closed (Corrected / No Issue / Closed) are left out unless all = true.
 */
export function outstandingItems({ forms = [], templates = [], preTrips = [], equipment = [], repairs = [], jobs = {}, names = {}, today, all = false } = {}) {
  const tById = Object.fromEntries(templates.map((t) => [t.id, t]));
  const eqById = Object.fromEntries(equipment.map((e) => [e.id, e]));
  const repById = Object.fromEntries(repairs.map((r) => [r.id, r]));
  const jobText = (n) => (n ? (jobs[n] ? `${n}: ${jobs[n]}` : String(n)) : '');
  const out = [];

  for (const f of forms) {
    if (!['submitted', 'locked'].includes(f.status)) continue;
    const t = tById[f.template_id];
    const fields = (t?.fields || []).filter((x) => !isReservedKey(x.key) && x.type === 'yesno');
    const fu = f.answers?.[FOLLOWUP_KEY] || {};
    const date = f.submitted_at || f.created_at || f.work_date;
    for (const q of fields) {
      if (f.answers?.[q.key] !== 'no') continue;
      const follow = fu[q.key] || {};
      const status = follow.status || DEFAULT_STATUS;
      if (!all && !isOutstanding(status)) continue;
      out.push({
        id: `${f.id}:${q.key}`, formId: f.id, fieldKey: q.key, source: 'form', editable: true,
        date, job_number: f.job_number || '', job: jobText(f.job_number),
        form: t?.name || 'Inspection', type: 'Facility', item: q.label,
        recorderEmail: f.submitted_by || '', recorder: recorderName(f.submitted_by, names),
        status, assignees: follow.assignees || [], assignee: assigneeText(follow.assignees),
        comments: follow.comments || [],
        days: daysBetween(date, today), since: daysBetween(follow.updated_at || date, today),
        view: `/safety/inspections/${f.id}#item-${q.key}`,
      });
    }
  }

  for (const p of preTrips) {
    const eq = eqById[p.equipment_id];
    const rep = p.repair_request_id ? repById[p.repair_request_id] : null;
    let status = DEFAULT_STATUS;
    if (rep && OPEN_REPAIR.includes(rep.status)) status = 'In Progress';
    else if (rep && rep.status === 'done') status = 'Corrected';
    if (!all && !isOutstanding(status)) continue;
    // A pre-trip has a day, not a time: its created time stands in for the time.
    const date = p.created_at || p.work_date;
    for (const [k, v] of Object.entries(p.items || {})) {
      if (!PRE_TRIP_FAIL.includes(lower(v))) continue;
      out.push({
        id: `pt-${p.id}:${k}`, formId: `pt-${p.id}`, fieldKey: k, source: 'pretrip', editable: false,
        date, job_number: p.job_number || '', job: jobText(p.job_number),
        form: 'Pre-Trip Inspection', type: 'Equipment',
        item: eq ? `${titleCase(k)} (${eq.equipment_no})` : titleCase(k),
        recorderEmail: p.inspector || '', recorder: recorderName(p.inspector, names),
        status, assignees: [], assignee: '', comments: [],
        days: daysBetween(date, today), since: daysBetween(p.updated_at || date, today),
        view: `/safety/inspections/pt-${p.id}#item-${k}`,
      });
    }
  }
  return out.sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

// Outstanding Items drawer filters. f = { range: {preset, from, to}, jobs, recorders, assignees }
export function filterOutstanding(rows, f = {}) {
  const jobs = f.jobs || [];
  const recs = (f.recorders || []).map(lower);
  const asg = (f.assignees || []).map(lower);
  const r = f.range || {};
  return rows.filter((x) => {
    if (!inRange(x.date, r.from, r.to)) return false;
    if (jobs.length && !jobs.includes(x.job_number)) return false;
    if (recs.length && !recs.includes(lower(x.recorderEmail))) return false;
    if (asg.length && !x.assignees.some((a) => asg.includes(lower(a.name)) || asg.includes(lower(a.email)))) return false;
    return true;
  });
}

// Bold red when a row has been open at least the threshold.
export const isOverdue = (days, threshold = DEFAULT_THRESHOLD) => Number(days) >= Number(threshold || 0);

/*
 * Apply one bulk edit to a form's answers, for the given question keys.
 *   change = { status?: string, assignees?: [..] | null (clear) | undefined (keep), comment?: string }
 * Returns a new answers object; every other answer is kept as it was.
 */
export function applyFollowup(answers = {}, keys = [], change = {}, by = '', at = new Date().toISOString()) {
  const fu = { ...(answers?.[FOLLOWUP_KEY] || {}) };
  for (const k of keys) {
    const cur = fu[k] || {};
    const next = { ...cur };
    if (change.status && change.status !== (cur.status || DEFAULT_STATUS)) {
      next.status = change.status;
      next.history = [...(cur.history || []), { by, at, status: change.status }];
    }
    if (change.assignees === null) next.assignees = [];
    else if (Array.isArray(change.assignees)) next.assignees = change.assignees;
    const text = String(change.comment || '').trim();
    if (text) next.comments = [...(cur.comments || []), { by, at, text }];
    next.updated_at = at;
    fu[k] = next;
  }
  return { ...answers, [FOLLOWUP_KEY]: fu };
}

// True when the bulk edit would change something.
export const followupChanges = (c = {}) => Boolean(c.status) || c.assignees === null
  || (Array.isArray(c.assignees) && c.assignees.length > 0) || Boolean(String(c.comment || '').trim());

// Free-text assignees already used in follow-ups (for the Assignees filter).
export function knownAssignees(rows = []) {
  const seen = new Map();
  for (const r of rows) for (const a of r.assignees || []) {
    const n = a.name || a.email;
    if (n && !seen.has(lower(n))) seen.set(lower(n), n);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

// ---------------------------------------------------------------------------
// History pages (Meetings, Inspections, Incidents, Observations)
// ---------------------------------------------------------------------------

// Rows on one row list that pass the history filter row. get = { date, job, recorder } readers.
export function filterHistory(rows, f = {}, get = {}) {
  const jobs = f.jobs || [];
  const recs = (f.recorders || []).map(lower);
  return rows.filter((x) => {
    if (!inRange(get.date(x), f.from, f.to)) return false;
    if (jobs.length && !jobs.includes(get.job(x))) return false;
    if (recs.length && !recs.includes(lower(get.recorder(x)))) return false;
    return true;
  });
}

// "a, b, c" or "3 selected" when the list would be too long for the link.
export function pickedText(labels = [], max = 40) {
  if (!labels.length) return 'Click to select';
  const s = labels.join(', ');
  return s.length > max ? `${labels.length} selected` : s;
}

// Meeting documents are job_doc rows (category "Safety Meeting") whose note starts "meeting:<id>".
export const MEETING_DOC_CATEGORY = 'Safety Meeting';
export const meetingDocNote = (id) => `meeting:${id}`;
export function docMeetingId(note) {
  const m = /^meeting:([^\s]+)/.exec(String(note || ''));
  return m ? m[1] : '';
}
// { meetingId: [docs] } from job_doc rows.
export function docsByMeeting(docs = []) {
  const out = {};
  for (const d of docs || []) {
    if (d.category && d.category !== MEETING_DOC_CATEGORY) continue;
    const id = docMeetingId(d.note);
    if (id) (out[id] ||= []).push(d);
  }
  return out;
}

// Meetings that match the Topics / Subjects / Type / Employees / View filters.
//   attendees: safety_meeting_attendee rows; v: { topics, subjects, type, employees, onsite, attended }
export function filterMeetings(meetings = [], attendees = [], v = {}, parse) {
  const byMeeting = {};
  for (const a of attendees || []) (byMeeting[a.meeting_id] ||= []).push(a);
  const emps = v.employees || [];
  return (meetings || []).filter((m) => {
    const { type, subject } = parse(m.topic);
    if (v.topics?.length && !v.topics.includes(m.topic)) return false;
    if (v.subjects?.length && !v.subjects.includes(subject)) return false;
    if (v.type && type !== v.type) return false;
    if (emps.length) {
      const mine = (byMeeting[m.id] || []).filter((a) => a.employee_id && emps.includes(a.employee_id));
      if (!mine.length) return false;
      if (v.attended && !mine.some((a) => a.signed_at)) return false;
    }
    return true;
  });
}

// ---------------------------------------------------------------------------
// Quick observations: rating, cause and type ride on a last line of the body
// ("— Rating 3/5 · Cause: Unsafe Act · Type: Caught In, On, or Between").
// ---------------------------------------------------------------------------
export const OBS_CAUSES = ['Unsafe Act', 'Unsafe Condition', 'Equipment', 'Environment', 'Other'];
export const OBS_TYPES = [
  'Caught In, On, or Between', 'Struck By', 'Fall', 'Slip, Trip', 'Electrical', 'Traffic / Work Zone', 'PPE',
  'Housekeeping', 'Lifting / Ergonomic', 'Environmental', 'Near Miss', 'Other',
];
const EXTRA = /\n— (Rating \d\/5|Cause: |Type: )[^\n]*$/;

export function observationLine({ rating, cause, type } = {}) {
  const parts = [];
  if (rating) parts.push(`Rating ${rating}/5`);
  if (cause) parts.push(`Cause: ${cause}`);
  if (type) parts.push(`Type: ${type}`);
  return parts.length ? `\n— ${parts.join(' · ')}` : '';
}

// { text, rating, cause, type } from a stored body.
export function splitObservation(body) {
  const s = String(body || '');
  const m = EXTRA.exec(s);
  if (!m) return { text: s, rating: null, cause: '', type: '' };
  const line = m[0].slice(3);
  const out = { text: s.slice(0, m.index), rating: null, cause: '', type: '' };
  for (const p of line.split(' · ')) {
    const r = /^Rating (\d)\/5$/.exec(p);
    if (r) out.rating = Number(r[1]);
    else if (p.startsWith('Cause: ')) out.cause = p.slice(7);
    else if (p.startsWith('Type: ')) out.type = p.slice(6);
  }
  return out;
}

// Kind of a quick observation: positive, or hazard (near miss when the type says so).
export const quickKind = (positive, type) => (positive ? 'positive' : type === 'Near Miss' ? 'near_miss' : 'hazard');
