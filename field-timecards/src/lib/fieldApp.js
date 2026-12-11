// Field App (iPad) helpers: pure functions so they can be tested without a screen.
import { parse, addDays, dow, weekStartOf } from './dates.js';
import { getSetupValue } from './setupStore.js';
import { costCodeSummary, costExpectations } from './reportCalc.js';
import { groupByForeman } from './digest.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Date badge parts: orange month band, day number, then TODAY / YESTERDAY / weekday.
export function badgeParts(date, today) {
  const d = parse(date);
  const isToday = date === today;
  const word = isToday ? 'TODAY' : today && date === addDays(today, -1) ? 'YESTERDAY' : WEEKDAYS[dow(date)];
  return { month: MONTHS[d.getUTCMonth()], day: d.getUTCDate(), word, isToday };
}

export function badgeLabel(date, today) {
  const p = badgeParts(date, today);
  const when = p.isToday ? 'today' : p.word === 'YESTERDAY' ? 'yesterday' : p.word;
  return `${p.month} ${p.day}, ${when}. Change date`;
}

// Footer text: "Refreshed just now" / "Refreshed 5 min ago" / "Refreshed 2 hours ago" / "Refreshed 150 days ago".
export function refreshedText(ms, now = Date.now()) {
  if (!ms) return 'Not refreshed yet';
  const s = Math.max(0, Math.floor((now - ms) / 1000));
  if (s < 60) return 'Refreshed just now';
  const m = Math.floor(s / 60);
  if (m < 60) return `Refreshed ${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `Refreshed ${h} hour${h === 1 ? '' : 's'} ago`;
  const d = Math.floor(h / 24);
  return `Refreshed ${d} day${d === 1 ? '' : 's'} ago`;
}

// Great-circle distance in miles.
export function milesBetween(a, b) {
  const R = 3958.8;
  const rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// The job location row closest to a point (rows carry latitude / longitude), or null.
export function nearestLocation(lat, lon, rows = []) {
  let best = null;
  for (const r of rows) {
    const la = Number(r.latitude ?? r.lat);
    const lo = Number(r.longitude ?? r.lon);
    if (r.latitude == null && r.lat == null) continue;
    if (!Number.isFinite(la) || !Number.isFinite(lo)) continue;
    const miles = milesBetween({ lat, lon }, { lat: la, lon: lo });
    if (!best || miles < best.miles) best = { ...r, miles };
  }
  return best;
}

// Add " · near X" (or the coordinates) to the Working Conditions text, inside the limit.
export function appendLocation(text, place, max = 200) {
  const base = String(text || '').trim();
  const add = `${base ? ' · ' : ''}${place}`;
  return (base + add).slice(0, max);
}

export const placeText = (lat, lon, near) => (near?.name ? `near ${near.name}` : `${Number(lat).toFixed(5)}, ${Number(lon).toFixed(5)}`);

// Diary tag library: the office's list (setting diary_tags), else these.
export const DEFAULT_DIARY_TAGS = ['Weather delay', 'Equipment down', 'Rain out', 'Visitor', 'Inspector on site', 'Material short', 'Safety meeting', 'Utility conflict'];
export function diaryTagList(settings = {}) {
  const v = getSetupValue(settings, 'diary_tags', null);
  return Array.isArray(v) && v.length ? v.map(String) : DEFAULT_DIARY_TAGS;
}

// Photo date filter (Photos page segmented control).
export const PHOTO_RANGES = [['today', 'Today'], ['week', 'This Week'], ['30', 'Last 30 Days']];

/*
 * HeavyJob's Date Range list (Job Analysis, Time Card Review, Daily Digest), in its order.
 * fieldRange(key, today, weekStart, { start, custom }) -> { from, to }:
 *   To-Date runs from the job's first card (start) to today; Custom uses custom { from, to }.
 *   'week' and '30' are the Photos keys (This Week, Last 30 Days).
 */
export const FIELD_RANGES = [
  ['yesterday', 'Yesterday'], ['today', 'Today'], ['last7', 'Last 7 Days'], ['last30', 'Last 30 Days'],
  ['lastWeek', 'Last Week'], ['thisWeek', 'This Week'], ['toDate', 'To-Date'], ['custom', 'Custom'],
];
export const rangeLabel = (key) => (FIELD_RANGES.find(([k]) => k === key) || PHOTO_RANGES.find(([k]) => k === key) || [])[1] || 'Custom';

export function fieldRange(key, date, weekStart = 1, { start = null, custom = null } = {}) {
  const wk = weekStartOf(date, weekStart);
  switch (key) {
    case 'yesterday': { const y = addDays(date, -1); return { from: y, to: y }; }
    case 'last7': return { from: addDays(date, -6), to: date };
    case '30': case 'last30': return { from: addDays(date, -29), to: date };
    case 'lastWeek': return { from: addDays(wk, -7), to: addDays(wk, -1) };
    case 'week': case 'thisWeek': return { from: wk, to: date };
    case 'toDate': return { from: start || null, to: date };
    case 'custom': return { from: custom?.from || date, to: custom?.to || custom?.from || date };
    default: return { from: date, to: date };
  }
}

// "Dec 5" for list rows.
export function monthDay(date) {
  if (!date) return '';
  const d = parse(date);
  return `${MONTHS[d.getUTCMonth()].slice(0, 3)} ${d.getUTCDate()}`;
}

export const WORD_LIMIT = 200;

/*
 * Work Plan tiles, by section. Manager tools only for the office and PM / superintendent.
 * Each: { key, label, icon, to }.
 */
export const MANAGER_TILES = [
  { key: 'job-analysis', label: 'Job Analysis', icon: 'chart', to: '/field/job-analysis' },
  { key: 'time-card-review', label: 'Time Card Review', icon: 'timecard', to: '/field/time-card-review', overlay: 'check' },
  { key: 'daily-digest', label: 'Daily Digest', icon: 'newspaper', to: '/field/daily-digest' },
  { key: 'project-controls', label: 'Project Controls', icon: 'sitemap', to: '/field/project-controls' },
];
export const FIELD_ENTRY_TILES = [
  { key: 'diary', label: 'Diary', icon: 'book', to: '/field/diary' },
  { key: 'photos', label: 'Photos', icon: 'photo', to: '/field/photos' },
  { key: 'time-card', label: 'Time Card', icon: 'timecard', to: '/field/time-card' },
  { key: 'meetings', label: 'Meetings', icon: 'users', to: '/field/meetings' },
  { key: 'forms', label: 'Forms', icon: 'file', to: '/field/forms' },
  { key: 'materials', label: 'Materials & Subs', icon: 'equipment', to: '/field/materials' },
];
export const SAFETY_TILES = [
  { key: 'inspections', label: 'Inspections', icon: 'clipboard', to: '/field/inspections' },
  { key: 'near-miss', label: 'Near Miss', icon: 'alert', to: '/field/near-miss' },
  { key: 'incidents', label: 'Incidents', icon: 'medkit', to: '/field/incidents' },
  { key: 'observations', label: 'Observations', icon: 'eye', to: '/field/observations' },
];
// Allen tools in HeavyJob's third slot. They open the existing pages.
export const PLANNING_TILES = [
  { key: 'repairs', label: 'Repair Requests', icon: 'wrench', to: '/requests/repairs', leaves: true },
  { key: 'trucks', label: 'Truck Orders', icon: 'equipment', to: '/requests/trucks', leaves: true },
  { key: 'live', label: 'Live Allen Data', icon: 'gauge', to: '/live/ils', leaves: true },
  { key: 'field-links', label: 'Field Links', icon: 'globe', to: '/field-links', leaves: true },
  { key: 'job-notes', label: 'Job Notes', icon: 'editdoc', to: '/field/job-notes' },
];

export const seesManagerRow = ({ isOffice = false, caps = [] } = {}) => isOffice || caps.includes('pm') || caps.includes('superintendent');

export function workPlanSections({ isOffice = false, caps = [] } = {}) {
  const out = [];
  if (seesManagerRow({ isOffice, caps })) out.push({ key: 'manager', label: null, variant: 'solid', tiles: MANAGER_TILES });
  out.push({ key: 'field', label: 'FIELD ENTRY', variant: 'ring', tiles: FIELD_ENTRY_TILES });
  out.push({ key: 'safety', label: 'SAFETY REPORTING', variant: 'ring', tiles: SAFETY_TILES });
  out.push({ key: 'planning', label: 'PLANNING', variant: 'ring', tiles: PLANNING_TILES });
  return out;
}

// Pages HeavyJob has that open the existing full TACCon page in this pass.
export const FIELD_BRIDGES = {
  'job-analysis': { title: 'Job Analysis', to: '/reports/cost-code-summary', text: 'Cost code budgets, quantities and hours for the job.' },
  'time-card-review': { title: 'Time Card Review', to: '/cards', text: 'Review, approve and reject submitted time cards.' },
  'daily-digest': { title: 'Daily Digest', to: '/digest', text: 'Every foreman\'s day on the job: hours, diary, photos and safety.' },
  'project-controls': { title: 'Project Controls', to: '/change-orders', text: 'Change orders, T&M tickets and job setup.' },
  meetings: { title: 'Meetings', to: '/safety/meetings', text: 'Safety meetings, attendees and sign-in.' },
  forms: { title: 'Forms', to: '/safety/inspections', text: 'Fill in company forms for the job.' },
  inspections: { title: 'Inspections', to: '/safety/inspections', text: 'Inspections and their follow-ups.' },
  'near-miss': { title: 'Near Miss', to: '/safety/observations', text: 'Report a near miss as an observation.' },
  incidents: { title: 'Incidents', to: '/safety/incidents', text: 'Report and follow up on incidents.' },
  observations: { title: 'Observations', to: '/safety/observe', text: 'Quick safety observation.' },
};

/*
 * Add Items pick list (FB-JOBMAT). source 'job': materials and subs already used on this job
 * (v_material_detail / v_sub_detail, one row per name); 'library': the material list;
 * 'vendors': vendors, as subcontractors. Each: { key, type, name, unit, vendor, material_id,
 * vendor_id, cost_type, lastUsed }.
 */
export function addItemOptions(source, { jobMats = [], jobSubs = [], library = [], vendors = [] } = {}) {
  const byName = new Map();
  const put = (row) => {
    const k = `${row.type}|${row.name.toLowerCase()}`;
    const cur = byName.get(k);
    if (!cur || String(row.lastUsed || '') > String(cur.lastUsed || '')) byName.set(k, { ...cur, ...row, key: k });
  };
  if (source === 'job') {
    jobMats.filter((m) => m.item).forEach((m) => put({ type: 'material', name: m.item, unit: m.unit || '', vendor: m.vendor || '', cost_type: m.cost_type || null, lastUsed: m.work_date || '' }));
    jobSubs.filter((s) => s.subcontractor).forEach((s) => put({ type: 'sub', name: s.subcontractor, unit: s.unit || '', vendor: s.subcontractor, lastUsed: s.work_date || '' }));
  } else if (source === 'library') {
    const vname = Object.fromEntries(vendors.map((v) => [v.id, v.name]));
    library.forEach((m) => put({ type: 'material', name: m.description, unit: m.unit || '', vendor: vname[m.default_vendor_id] || '', material_id: m.id, vendor_id: m.default_vendor_id || null, cost_type: m.cost_type || null }));
  } else {
    vendors.forEach((v) => put({ type: 'sub', name: v.name, unit: '', vendor: v.name, vendor_id: v.id }));
  }
  return [...byName.values()];
}

export function filterItems(items = [], { type = 'all', sort = 'material', q = '' } = {}) {
  const s = q.trim().toLowerCase();
  const out = items.filter((i) => (type === 'all' || (type === 'materials' ? i.type === 'material' : i.type === 'sub'))
    && (!s || `${i.name} ${i.vendor} ${i.unit}`.toLowerCase().includes(s)));
  const by = {
    material: (a, b) => a.name.localeCompare(b.name),
    vendor: (a, b) => (a.vendor || '').localeCompare(b.vendor || '') || a.name.localeCompare(b.name),
    recent: (a, b) => String(b.lastUsed || '').localeCompare(String(a.lastUsed || '')) || a.name.localeCompare(b.name),
  }[sort] || ((a, b) => a.name.localeCompare(b.name));
  return out.sort(by);
}

// The card_material / card_sub row an Add Items line becomes.
export function addItemRow(item, line, cardId, sort = 0) {
  const num = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));
  if (item.type === 'sub') {
    return {
      table: 'card_sub',
      row: { card_id: cardId, sub_name: item.name, vendor_id: item.vendor_id || null, quantity: num(line.quantity), unit: line.unit || item.unit || null, card_cost_code_id: line.card_cost_code_id || null, sort },
    };
  }
  return {
    table: 'card_material',
    row: {
      card_id: cardId, item: item.name, material_id: item.material_id || null, cost_type: item.cost_type || null,
      vendor_id: item.vendor_id || null, vendor_name: item.vendor || null, quantity: num(line.quantity), unit: line.unit || item.unit || null,
      card_cost_code_id: line.card_cost_code_id || null, loads: line.loads === '' || line.loads == null ? null : Math.round(Number(line.loads)) || null,
      ticket_number: line.ticket_number || null, sort,
    },
  };
}

// ---------------------------------------------------------------------------
// Job Analysis (C3, C4): three gauges and the Performance Factor, from the job-to-date progress
// rows (v_cost_code_progress) and the range's production rows (v_production).
//   % of job completed  = Σ(min(qty to date / budget qty, 1) × budget hours) / Σ budget hours
//   % of labor hours used = Σ hours to date / Σ budget hours
//   % of budget spent   = Σ cost to date / Σ budget cost (budget cost derived per COST_NOTE;
//                         office only, null for everyone else)
//   Performance Factor  = expected hours / actual hours in the range (as Production Analysis)
// jtd: costByCode() Map 'job|code' -> { total } of job-to-date cost lines (office only).
// ---------------------------------------------------------------------------
const nz = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;

function gaugesOf(progress, prod, { jtd = null, office = false } = {}) {
  let bh = 0; let done = 0; let used = 0; let cost = 0; let budget$ = 0; let expected = 0; let actual = 0;
  for (const p of progress) {
    const b = nz(p.budget_hours);
    if (b <= 0) continue;
    bh += b;
    const bq = nz(p.budget_qty);
    if (bq > 0) done += Math.min(nz(p.qty_to_date) / bq, 1) * b;
    used += nz(p.hours_to_date);
    if (office && jtd) {
      const c = nz(jtd.get(`${p.job_number}|${p.code}`)?.total);
      const e = costExpectations({ budget_qty: p.budget_qty, budget_hours: b, jtd_cost: c, jtd_hours: p.hours_to_date });
      cost += c;
      budget$ += e.budgetCost;
    }
  }
  const byCode = new Map(progress.map((p) => [p.code, p]));
  for (const r of prod) {
    const p = byCode.get(r.code);
    const bq = nz(p?.budget_qty);
    const b = nz(p?.budget_hours);
    actual += nz(r.labor_hours);
    if (bq > 0 && b > 0) expected += (nz(r.quantity) * b) / bq;
  }
  return {
    completed: bh > 0 ? r1((100 * done) / bh) : 0,
    laborUsed: bh > 0 ? r1((100 * used) / bh) : 0,
    budgetSpent: office ? (budget$ > 0 ? r1((100 * cost) / budget$) : 0) : null,
    performance: actual > 0 ? r2(expected / actual) : null,
    expectedHours: r2(expected),
    actualHours: r2(actual),
  };
}

export function jobAnalysis({ progress = [], prod = [], from = null, to = null, jtd = null, office = false } = {}) {
  const inRange = prod.filter((r) => (!from || !r.work_date || r.work_date >= from) && (!to || !r.work_date || r.work_date <= to));
  const summary = costCodeSummary(progress, inRange.map((r) => ({ ...r, job_number: r.job_number || progress[0]?.job_number || '' })));
  const codes = summary.map((s) => {
    const p = progress.filter((x) => x.code === s.code);
    const g = gaugesOf(p.length ? p : [{ ...s }], inRange.filter((r) => r.code === s.code), { jtd, office });
    return { code: s.code, description: s.description || '', unit: s.unit || '', budget_qty: s.budget_qty ?? null, qty_to_date: nz(s.qty_to_date), period_qty: s.period_qty, period_hours: s.period_hours, ...g };
  });
  return { ...gaugesOf(progress, inRange, { jtd, office }), codes, total: codes.length };
}

// ---------------------------------------------------------------------------
// Time Card Review (C6): status choices and list grouping.
// ---------------------------------------------------------------------------
export const TCR_STATUS_OPTIONS = [
  ['approved', 'Approved'], ['reviewed', 'Reviewed'], ['rejected', 'Include Rejected'], ['submitted', 'Submitted'], ['draft', 'Draft'],
];
export const TCR_STATUS_DEFAULT = { approved: true, reviewed: true, rejected: false, submitted: true, draft: false };

// Reviewed = any sign-off stage set (superintendent, PM or accounting).
export const cardReviewed = (c) => Boolean(c?.accounting_reviewed_at || c?.accounting_reviewed_by || c?.super_approved_by || c?.pm_approved_by);

export function tcrFilter(cards = [], status = TCR_STATUS_DEFAULT) {
  return cards.filter((c) => {
    if (c.status === 'rejected') return Boolean(status.rejected);
    if (status.reviewed && cardReviewed(c)) return true;
    if (['approved', 'sent_to_payroll'].includes(c.status)) return Boolean(status.approved);
    if (c.status === 'submitted') return Boolean(status.submitted);
    if (c.status === 'draft') return Boolean(status.draft);
    return false;
  });
}

export function tcrStatusText(status = TCR_STATUS_DEFAULT) {
  const on = TCR_STATUS_OPTIONS.filter(([k]) => status[k]).map(([, l]) => l.replace('Include ', ''));
  return on.length ? on.join(', ') : 'None';
}

export const TCR_DISPLAY = [['date', 'Date'], ['foreman', 'Foreman'], ['job', 'Job']];

// Cards (newest first) under Date, Foreman or Job headers.
export function groupCards(cards = [], by = 'date') {
  const keyOf = {
    date: (c) => [c.work_date, monthDay(c.work_date)],
    foreman: (c) => [String(c.foreman_name || '').toUpperCase(), String(c.foreman_name || 'No foreman').toUpperCase()],
    job: (c) => [c.job_number, `${c.job_number} ${String(c.job_name || '').toUpperCase()}`.trim()],
  }[by] || ((c) => [c.work_date, monthDay(c.work_date)]);
  const m = new Map();
  for (const c of cards) {
    const [k, label] = keyOf(c);
    if (!m.has(k)) m.set(k, { key: k, label, cards: [] });
    m.get(k).cards.push(c);
  }
  const out = [...m.values()];
  if (by !== 'date') out.sort((a, b) => String(a.label).localeCompare(String(b.label)));
  return out;
}

// ---------------------------------------------------------------------------
// Daily Digest (C9): one entry per day and foreman, newest day first.
// ---------------------------------------------------------------------------
export function digestEntries(cards = []) {
  const days = [...new Set(cards.map((c) => c.work_date))].sort().reverse();
  return days.flatMap((d) => groupByForeman(cards.filter((c) => c.work_date === d), { byJob: true })
    .map((g) => ({ ...g, key: `${d}|${g.key}`, date: d })));
}

// Next / previous index inside a list, or null at either end.
export const stepIndex = (i, n, dir) => (i + dir >= 0 && i + dir < n ? i + dir : null);
