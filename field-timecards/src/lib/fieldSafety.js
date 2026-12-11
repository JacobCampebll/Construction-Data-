// Field App (iPad) safety helpers: meetings, forms, inspections, near misses and incidents.
// Pure functions so every rule can be tested on its own. Meetings use safety_meeting.status,
// safety_meeting.agenda and safety_meeting_attendee.signature_path; older meetings packed the
// same data into notes (FB-AGENDA / FB-SIG) and are still read.
import { parse, addDays } from './dates.js';
import { parseTopic, joinTopic, INCIDENT_TYPES, label as labelOf } from './safety.js';
import { occurrences, scheduledDone } from './safetySchedule.js';
import { FORM_KINDS } from './fieldOps.js';
import { easternDay } from './safetyData.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
const DAY_MS = 86400000;
const lower = (s) => String(s || '').trim().toLowerCase();
// Saved schedule events: one-off events are stored with repeat: null.
const schedOf = (events = []) => (events || []).filter((e) => e?.date).map((e) => ({ ...e, repeat: e.repeat || undefined }));

// "November 18, 2026"
export function longDate(date) {
  if (!date) return '';
  const d = parse(String(date).slice(0, 10));
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}
// "FRIDAY, NOVEMBER 27, 2026", or "TODAY, …" / "TOMORROW, …" / "YESTERDAY, …".
export function cardDate(date, today) {
  const d = parse(date);
  const word = date === today ? 'TODAY' : date === addDays(today, 1) ? 'TOMORROW' : date === addDays(today, -1) ? 'YESTERDAY' : WEEKDAYS[d.getUTCDay()];
  return `${word}, ${longDate(date).toUpperCase()}`;
}
export const daysAgo = (date, today) => Math.round((parse(today) - parse(date)) / DAY_MS);
// "12/02/26"
export function mmddyy(ts) {
  const d = easternDay(ts);
  if (!d) return '';
  const [y, m, day] = d.split('-');
  return `${m}/${day}/${y.slice(2)}`;
}

// ---------------------------------------------------------------------------
// Meeting agenda: safety_meeting.agenda (jsonb) is the list of subjects,
//   [{ type, subject, covered }]
// and the topic column keeps the first subject (so the desktop pages keep working). The notes
// column holds only the free notes text.
// Older meetings (FB-AGENDA / FB-SIG) packed the agenda and the signature paths into notes:
//   Agenda:
//   [x] Allen Co Safety — Caught between
//   [ ] Toolbox Talk — Ladders
//   Sig: <attendee id> <path>
// parseAgenda / formatAgenda still read and write that block for backward compatibility; new
// saves never write it.
// ---------------------------------------------------------------------------
export const AGENDA_HEAD = 'Agenda:';
const ITEM_RE = /^\[( |x|X)\]\s*(.*)$/;
const SIG_RE = /^Sig:\s*(\S+)\s+(\S+)\s*$/;

export function parseAgenda(notes) {
  const all = String(notes || '').replace(/\r\n/g, '\n');
  const lines = all.split('\n');
  const at = lines.findIndex((l) => l.trim() === AGENDA_HEAD);
  if (at < 0) return { text: all.trim(), items: [], sigs: {} };
  const items = [];
  const sigs = {};
  for (const l of lines.slice(at + 1)) {
    const s = l.trim();
    const m = ITEM_RE.exec(s);
    const g = SIG_RE.exec(s);
    if (m) { const p = parseTopic(m[2]); items.push({ covered: m[1] !== ' ', type: p.type, subject: p.subject }); } else if (g) sigs[g[1]] = g[2];
  }
  return { text: lines.slice(0, at).join('\n').trim(), items, sigs };
}

// The old packed notes (kept for reading tools and tests; the app no longer writes it).
export function formatAgenda(text, items = [], sigs = {}) {
  const head = String(text || '').trim();
  const list = (items || []).filter((i) => String(i.subject || i.type || '').trim());
  const sigLines = Object.entries(sigs || {}).filter(([, p]) => p).map(([id, p]) => `Sig: ${id} ${p}`);
  if (!list.length && !sigLines.length) return head;
  const block = [AGENDA_HEAD, ...list.map((i) => `[${i.covered ? 'x' : ' '}] ${joinTopic(i.type, i.subject)}`), ...sigLines].join('\n');
  return head ? `${head}\n\n${block}` : block;
}

// The meeting's topic column: the first subject.
export const agendaTopic = (items = []) => (items[0] ? joinTopic(items[0].type, items[0].subject) : '');

// Subjects -> the safety_meeting.agenda value (blank subjects dropped).
export function agendaJson(items = []) {
  return (items || [])
    .filter((i) => String(i?.subject || i?.type || '').trim())
    .map((i) => ({ type: String(i.type || ''), subject: String(i.subject || ''), covered: Boolean(i.covered) }));
}

// safety_meeting.agenda -> subjects (null when the column is empty or not a list).
export function agendaFromJson(v) {
  if (!Array.isArray(v)) return null;
  return v.filter((i) => i && typeof i === 'object').map((i) => {
    const p = i.subject == null && i.topic ? parseTopic(i.topic) : { type: i.type || '', subject: i.subject || '' };
    return { covered: Boolean(i.covered), type: p.type || '', subject: p.subject || '' };
  });
}

/*
 * The agenda of a saved meeting: { text, items, sigs }.
 *   items: the agenda column; else the old notes block; else the topic as the one subject.
 *   text:  the free notes (an old packed block is left out).
 *   sigs:  signature paths found in old notes (FB-SIG), by attendee id; new ones live on the
 *          attendee row (see attendeeSignatures).
 */
export function meetingAgenda(meeting) {
  const a = parseAgenda(meeting?.notes);
  const fromCol = agendaFromJson(meeting?.agenda);
  if (fromCol) a.items = fromCol;
  if (!a.items.length && meeting?.topic) {
    const p = parseTopic(meeting.topic);
    a.items = [{ covered: false, type: p.type, subject: p.subject }];
  }
  return a;
}

// The row fields a meeting save writes: date, job, topic (first subject), agenda and free notes.
export function meetingRow({ date, job, items = [], text = '' } = {}) {
  return {
    meeting_date: date,
    job_number: job || null,
    topic: agendaTopic(items) || 'Safety meeting',
    agenda: agendaJson(items),
    notes: String(text || '').trim() || null,
  };
}

// Signature path per attendee id: safety_meeting_attendee.signature_path, else an old notes line.
export function attendeeSignatures(attendees = [], legacy = {}) {
  const out = {};
  for (const [id, p] of Object.entries(legacy || {})) if (p) out[id] = p;
  for (const a of attendees || []) if (a?.id && a.signature_path) out[a.id] = a.signature_path;
  return out;
}

// Attendees whose signature is only in old notes: [{ id, signature_path }] to write to the rows.
export function legacySignatureUpdates(attendees = [], legacy = {}) {
  return (attendees || [])
    .filter((a) => a?.id && !a.signature_path && legacy?.[a.id])
    .map((a) => ({ id: a.id, signature_path: legacy[a.id] }));
}

/*
 * Meeting state: safety_meeting.status when it is set ('open' | 'scheduled' | 'completed' |
 * 'cancelled'). An 'open' or empty status reads as completed once someone has signed in
 * (FB-MEETSTATE, which also covers meetings saved before the column).
 */
export const MEETING_STATUSES = ['open', 'scheduled', 'completed', 'cancelled'];
export function meetingState(meeting, signed = false) {
  const st = MEETING_STATUSES.includes(meeting?.status) ? meeting.status : null;
  if (st && st !== 'open') return st;
  return signed ? 'completed' : 'open';
}
// The status a send writes: completed once someone attended, else it stays open.
export const sendStatus = (attendees = []) => ((attendees || []).some((a) => a?.signed_at) ? 'completed' : 'open');

/*
 * Meetings Open / Scheduled / Completed:
 *   overdue           scheduled meeting events in the last 14 days with no meeting held ({ ev, on, days })
 *   inProgress        meetings whose state is open (status open / empty with no one signed in)
 *   scheduled         scheduled meeting events today through the next 7 days, not yet held
 *   scheduledMeetings meetings saved with status scheduled
 *   completed         completed meetings (status, or at least one signature), newest first
 * Cancelled meetings are left out. events: the saved schedule (setting safety_schedule_events);
 * held: every meeting in the window. job: the job being worked on: events for other jobs are left out.
 */
export function meetingBuckets({ meetings = [], attendees = [], events = [], held = meetings, today, job = '' } = {}) {
  const signed = new Set(attendees.filter((a) => a.signed_at).map((a) => a.meeting_id));
  const forJob = (ev) => ev.event === 'meeting_company' || !ev.schedule_for || ev.schedule_for !== 'jobs' || !job || (ev.targets || []).includes(job);
  const liveHeld = (held || []).filter((m) => m?.status !== 'cancelled');
  const occ = occurrences(schedOf(events).filter((e) => e.event !== 'inspection' && forJob(e)), addDays(today, -14), addDays(today, 7))
    .filter((o) => !scheduledDone(o, o.on, liveHeld, parseTopic));
  const byDate = (a, b) => String(b.meeting_date).localeCompare(String(a.meeting_date)) || String(b.created_at || '').localeCompare(String(a.created_at || ''));
  const state = (m) => meetingState(m, signed.has(m.id));
  return {
    overdue: occ.filter((o) => o.on < today).map((o) => ({ ...o, days: daysAgo(o.on, today) })).sort((a, b) => a.on.localeCompare(b.on)),
    inProgress: meetings.filter((m) => state(m) === 'open').sort(byDate),
    scheduled: occ.filter((o) => o.on >= today).sort((a, b) => a.on.localeCompare(b.on)),
    scheduledMeetings: meetings.filter((m) => state(m) === 'scheduled').sort((a, b) => String(a.meeting_date).localeCompare(String(b.meeting_date))),
    completed: meetings.filter((m) => state(m) === 'completed').sort(byDate),
  };
}

// Pull In Crew / Select Employees: only people not already on the meeting, once each.
export function newAttendees(existing = [], people = []) {
  const have = new Set(existing.filter((a) => a.employee_id).map((a) => a.employee_id));
  const out = [];
  for (const p of people) {
    if (!p?.id || have.has(p.id)) continue;
    have.add(p.id);
    out.push(p);
  }
  return out;
}

// Employee picker search: name or number.
export function searchEmployees(list = [], q = '') {
  const s = lower(q);
  if (!s) return list;
  return list.filter((e) => `${e.first_name || ''} ${e.last_name || ''} ${e.last_name || ''}, ${e.first_name || ''} ${e.employee_no || ''}`.toLowerCase().includes(s));
}
// "BILL HARDIN"
export const upperName = (e) => `${e.first_name || ''} ${e.last_name || ''}`.trim().toUpperCase() || String(e.employee_no || '');

// ---------------------------------------------------------------------------
// Forms
// ---------------------------------------------------------------------------
// Inspection kinds (Inspections › + Add Inspection): everything but JSA and Other.
export const INSPECTION_KINDS = ['safety', 'traffic_control', 'erosion', 'grading', 'pipe', 'grading_pipe'];
export const FORM_GROUPS_KEY = 'form_template_groups';

// Filled forms grouped by work day, newest first: [{ date, label, forms }].
export function formsByDate(forms = []) {
  const map = new Map();
  for (const f of [...forms].sort((a, b) => String(b.work_date).localeCompare(String(a.work_date)) || String(b.created_at || '').localeCompare(String(a.created_at || '')))) {
    const d = f.work_date || easternDay(f.created_at);
    if (!map.has(d)) map.set(d, []);
    map.get(d).push(f);
  }
  return [...map.entries()].map(([date, list]) => ({ date, label: longDate(date), forms: list }));
}
export const formSent = (f) => f.status === 'submitted' || f.status === 'locked';

/*
 * Add Form list (FB-FORMGROUP): active templates grouped by the office's group names
 * (setting form_template_groups { templateName: group }), else by the kind's label.
 * kinds: only these kinds; q: search on the name.
 */
export function templateGroups(templates = [], groups = {}, { q = '', kinds = null } = {}) {
  const s = lower(q);
  const map = new Map();
  for (const t of [...templates].sort((a, b) => String(a.name).localeCompare(String(b.name)))) {
    if (t.active === false) continue;
    if (kinds && !kinds.includes(t.kind)) continue;
    if (s && !lower(t.name).includes(s)) continue;
    const g = String(groups?.[t.name] || '').trim() || labelOf(FORM_KINDS, t.kind);
    if (!map.has(g)) map.set(g, []);
    map.get(g).push(t);
  }
  return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([group, list]) => ({ group, templates: list }));
}

// ---------------------------------------------------------------------------
// Inspections Open / Scheduled / Completed
// ---------------------------------------------------------------------------
// rows: { id, source: 'form'|'trip', status, counts, followedUp } as built by inspectionRows().
export function inspectionBuckets({ rows = [], events = [], today, job = '' } = {}) {
  const forJob = (ev) => !ev.schedule_for || ev.schedule_for !== 'jobs' || !job || (ev.targets || []).includes(job);
  return {
    open: rows.filter((r) => r.status === 'draft' || (r.source === 'trip' && r.counts?.failed > 0 && !r.followedUp)),
    scheduled: occurrences(schedOf(events).filter((e) => e.event === 'inspection' && forJob(e)), today, addDays(today, 14)).sort((a, b) => a.on.localeCompare(b.on)),
    completed: rows.filter((r) => r.status !== 'draft' && !(r.source === 'trip' && r.counts?.failed > 0 && !r.followedUp)),
  };
}

// ---------------------------------------------------------------------------
// Near miss (FB-NEARMISS): a safety_incident of type near_miss; the categories in details.near_miss
// ---------------------------------------------------------------------------
export const MAX_PHOTOS = 15;
export const NEAR_MISS_OPTIONS = {
  type: ['Struck by', 'Caught between', 'Fall', 'Slip/Trip', 'Vehicle/Equipment', 'Electrical', 'Fire', 'Chemical', 'Other'],
  severity: ['Minor first aid', 'Medical treatment', 'Lost time', 'Fatality possible'],
  probability: ['Rare', 'Unlikely', 'Possible', 'Likely', 'Almost certain'],
  exposure: ['1', '2–5', '6–10', '10+'],
  unsafe_act: ['No PPE', 'Bypassed guard', 'Wrong tool', 'Rushing', 'Distracted', 'Improper lifting', 'Other'],
  unsafe_condition: ['Poor housekeeping', 'Bad footing', 'Low light', 'Weather', 'Traffic', 'Defective equipment', 'Other'],
  action_taken: ['Stopped work', 'Removed hazard', 'Coached employee', 'Reported to supervisor', 'Other'],
};
// The seven selectors in HeavyJob's three bordered groups. Equipment options come from the equipment list.
export const NEAR_MISS_FIELDS = [
  [{ key: 'type', label: 'Type', prompt: 'What kind of near miss was it?' }],
  [
    { key: 'severity', label: 'Severity', prompt: 'How bad would an accident have been?' },
    { key: 'probability', label: 'Probability', prompt: 'What are the odds of this occurring?' },
    { key: 'exposure', label: 'Exposure', prompt: 'How many people were potentially at risk?' },
  ],
  [
    { key: 'unsafe_act', label: 'Unsafe Act', prompt: 'What unsafe act just happened?' },
    { key: 'unsafe_condition', label: 'Unsafe Condition', prompt: 'What was the condition that made this act unsafe?' },
    { key: 'equipment', label: 'Equipment', prompt: 'What kind of equipment was involved?' },
  ],
];
export const NEAR_MISS_SEVERITY = { 'Minor first aid': 'minor', 'Medical treatment': 'recordable', 'Lost time': 'lost_time', 'Fatality possible': 'serious' };

const iso = (local) => (local ? new Date(local).toISOString() : null);
const t = (v) => String(v ?? '').trim();

export function validateNearMiss(f) {
  const errs = [];
  if (!f.occurred_at) errs.push('When did it happen?');
  if (!t(f.description)) errs.push('Describe what happened.');
  if (!t(f.location)) errs.push('Where on the job site?');
  return errs;
}

// Near miss form -> safety_incident row.
export function nearMissRow(f, { job = null, photoPaths = [] } = {}) {
  return {
    occurred_at: iso(f.occurred_at),
    incident_type: 'near_miss',
    severity: NEAR_MISS_SEVERITY[f.severity] || 'minor',
    location: t(f.location) || null,
    description: t(f.description),
    job_number: job || null,
    photo_paths: photoPaths,
    details: {
      source: 'field_near_miss',
      near_miss: {
        type: f.type || null, severity: f.severity || null, probability: f.probability || null, exposure: f.exposure || null,
        unsafe_act: f.unsafe_act || null, unsafe_condition: f.unsafe_condition || null, equipment: f.equipment || null,
        action_taken: f.action_taken || null, corrective_action: t(f.corrective_action) || null,
        employee_ids: (f.employees || []).map((e) => e.id),
      },
    },
  };
}

// ---------------------------------------------------------------------------
// Incidents (FB-INCIDENT, FB-INCFORMS, FB-INCFILES): the columns the table has, the rest in details
// ---------------------------------------------------------------------------
const F = (label, type = 'text') => ({ key: label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/(^_|_$)/g, ''), label, type });
export const INCIDENT_FORM_TYPES = [
  { key: 'company_equipment', label: 'Company Owned Equipment', fields: [F('Unit no.'), F('Damage description', 'textarea'), F('Operator'), F('Drivable?', 'check')] },
  { key: 'employee_injury', label: 'Employee Injury', fields: [F('Employee'), F('Body part'), F('Injury type'), F('First aid given?', 'check'), F('Medical facility')] },
  { key: 'employee_involved', label: 'Employee Involved Form', fields: [F('Employee'), F('Role'), F('Statement', 'textarea')] },
  { key: 'environment', label: 'Environment', fields: [F('Substance'), F('Approx. quantity'), F('Contained?', 'check'), F('Agency notified?', 'check')] },
  { key: 'other_equipment', label: 'Other Equipment', fields: [F('Owner'), F('Unit/Plate'), F('Damage', 'textarea')] },
  { key: 'property', label: 'Property', fields: [F('Owner'), F('Address'), F('Damage', 'textarea')] },
  { key: 'sub_visitor', label: 'Subcontractor/Visitor', fields: [F('Name'), F('Company'), F('Phone'), F('Injured?', 'check')] },
  { key: 'theft', label: 'Theft Report', fields: [F('Items', 'textarea'), { ...F('Est. value', 'number'), office: true }, F('Police report no.')] },
  { key: 'utility_strike', label: 'Utility Strike', fields: [F('Utility type'), F('Locate ticket no.'), F('Marked?', 'check'), F('Owner notified?', 'check')] },
  { key: 'vehicle', label: 'Vehicle', fields: [F('Unit no.'), F('Driver'), F('Other party'), F('Police report no.'), F('Towed?', 'check')] },
  { key: 'witness', label: 'Witness Statement', fields: [F('Name'), F('Phone'), F('Statement', 'textarea')] },
];
export const incidentFormType = (key) => INCIDENT_FORM_TYPES.find((x) => x.key === key) || null;

export const US_STATES = ['AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY'];

const person = () => ({ name: '', phone: '', email: '' });
export function blankIncident(now) {
  return {
    occurred_at: now, incident_type: 'other', severity: 'minor', injured_employee_id: '', description: '', location: '',
    address: { line1: '', line2: '', city: '', state: '', zip: '', country: 'USA' }, lat: null, lon: null, weather: '',
    person_in_charge: person(), person_most_familiar: person(), same_as_pic: false, forms: [], notes: [], attachments: [],
  };
}

// A saved incident back into the form.
export function incidentToForm(inc, toLocal = (v) => v) {
  const d = inc?.details || {};
  const b = blankIncident(toLocal(inc?.occurred_at));
  return {
    ...b,
    incident_type: inc.incident_type || 'other', severity: inc.severity || 'minor', injured_employee_id: inc.injured_employee_id || '',
    description: inc.description || '', location: inc.location || '',
    address: { ...b.address, ...(d.address || {}) }, lat: d.lat ?? null, lon: d.lon ?? null, weather: d.weather || '',
    person_in_charge: { ...b.person_in_charge, ...(d.person_in_charge || {}) },
    person_most_familiar: { ...b.person_most_familiar, ...(d.person_most_familiar || {}) },
    same_as_pic: !!d.same_as_pic, forms: d.forms || [], notes: d.notes || [], attachments: d.attachments || [],
  };
}

export function validateFieldIncident(f) {
  const errs = [];
  if (!f.occurred_at) errs.push('When did the incident happen?');
  if (!t(f.description)) errs.push('What happened?');
  if (!t(f.location)) errs.push('Where on the job site?');
  if (!f.incident_type) errs.push('Pick a type.');
  return errs;
}

// Incident form -> safety_incident row. prior: the saved details, so keys this form does not know stay.
export function incidentRow(f, { job = null, photoPaths, prior = {} } = {}) {
  const pmf = f.same_as_pic ? { ...f.person_in_charge } : f.person_most_familiar;
  const row = {
    occurred_at: iso(f.occurred_at),
    incident_type: f.incident_type || 'other',
    severity: f.severity || 'minor',
    location: t(f.location) || null,
    description: t(f.description),
    job_number: job || null,
    injured_employee_id: f.incident_type === 'injury' ? f.injured_employee_id || null : null,
    details: {
      ...prior,
      source: prior.source || 'field_incident',
      address: { ...f.address }, lat: f.lat ?? null, lon: f.lon ?? null, weather: f.weather || '',
      person_in_charge: { ...f.person_in_charge }, person_most_familiar: { ...pmf }, same_as_pic: !!f.same_as_pic,
      forms: f.forms || [], notes: f.notes || [], attachments: f.attachments || [],
    },
  };
  if (photoPaths) row.photo_paths = photoPaths;
  return row;
}

// Incidents list: status chip text. Open / under review read "Sent".
export const incidentChip = (status) => (status === 'locked' ? 'Locked' : status === 'closed' ? 'Closed' : 'Sent');

/*
 * Incidents filters: { from, to, types: [], statuses: [] }. activeFilters counts the ones in use
 * (the Filters badge).
 */
export function filterIncidents(list = [], f = {}) {
  return list.filter((i) => {
    const d = easternDay(i.occurred_at);
    if (f.from && d < f.from) return false;
    if (f.to && d > f.to) return false;
    if (f.types?.length && !f.types.includes(i.incident_type)) return false;
    if (f.statuses?.length && !f.statuses.includes(i.status)) return false;
    return true;
  });
}
export const activeFilters = (f = {}) => (f.from || f.to ? 1 : 0) + (f.types?.length ? 1 : 0) + (f.statuses?.length ? 1 : 0);

// Grouped by job, jobs in number order, newest first inside: [{ job, label, items }].
export function incidentGroups(list = [], names = {}) {
  const map = new Map();
  for (const i of [...list].sort((a, b) => String(b.occurred_at).localeCompare(String(a.occurred_at)))) {
    const k = i.job_number || '';
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(i);
  }
  return [...map.entries()].sort((a, b) => (a[0] || '~').localeCompare(b[0] || '~'))
    .map(([job, items]) => ({ job, label: job ? `${job} ${String(names[job] || '').toUpperCase()}`.trim() : 'NO JOB', items }));
}

export const incidentTypeText = (k) => labelOf(INCIDENT_TYPES, k);

// Field details block on the desktop incident page: [label, text] for every details key.
export function detailLines(details) {
  const out = [];
  const arr = (l) => l.map((x) => (x && typeof x === 'object' ? x.text || x.name || incidentFormType(x.type)?.label || x.type || '' : String(x))).filter(Boolean).join('; ');
  const text = (v) => (v == null ? '' : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : Array.isArray(v) ? arr(v) : typeof v === 'object'
    ? Object.entries(v).filter(([, x]) => x !== '' && x != null && !(Array.isArray(x) && !x.length)).map(([k, x]) => `${k.replace(/_/g, ' ')}: ${Array.isArray(x) ? x.join(', ') : x}`).join('; ')
    : String(v));
  for (const [k, v] of Object.entries(details || {})) {
    const s = text(v);
    if (s) out.push([k.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()), s]);
  }
  return out;
}
