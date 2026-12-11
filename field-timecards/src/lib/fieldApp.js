// Field App (iPad) helpers: pure functions so they can be tested without a screen.
import { parse, addDays, dow } from './dates.js';
import { getSetupValue } from './setupStore.js';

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

// Photo date filter.
export const FIELD_RANGES = [['today', 'Today'], ['week', 'This Week'], ['30', 'Last 30 Days']];
export function fieldRange(key, date, weekStart = 1) {
  if (key === 'week') {
    const back = (dow(date) - weekStart + 7) % 7;
    return { from: addDays(date, -back), to: date };
  }
  if (key === '30') return { from: addDays(date, -29), to: date };
  return { from: date, to: date };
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
