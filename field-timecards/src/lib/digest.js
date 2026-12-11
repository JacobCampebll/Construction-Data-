import { addDays, parse } from './dates.js';
import { pushPref, pullPrefs } from './userPrefs.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// Days in the feed, newest first: start, start-1, … (count days).
export const feedDays = (start, count) => Array.from({ length: count }, (_, i) => addDays(start, -i));

// Orange date badge text, e.g. "December 8, TODAY".
export function dayBadge(d, today) {
  const x = parse(d);
  const base = `${MONTHS[x.getUTCMonth()]} ${x.getUTCDate()}`;
  if (d === today) return `${base}, TODAY`;
  if (d === addDays(today, -1)) return `${base}, YESTERDAY`;
  const w = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'][x.getUTCDay()];
  return `${base}, ${w}`;
}

/*
 * Previous / next job from an ordered list of job numbers. With no job picked,
 * Next goes to the first job and Previous to the last. Returns null at either end.
 */
export function stepJob(list = [], current, dir) {
  if (!list.length) return null;
  if (!current) return dir > 0 ? list[0] : list[list.length - 1];
  const i = list.indexOf(current);
  if (i < 0) return dir > 0 ? list[0] : list[list.length - 1];
  const j = i + dir;
  return j < 0 || j >= list.length ? null : list[j];
}

// Group feed rows by work_date: { [date]: { cards, prod, mats, subs } }.
export function feedByDay({ cards = [], prod = [], mats = [], subs = [] } = {}) {
  const out = {};
  const day = (d) => (out[d] ||= { cards: [], prod: [], mats: [], subs: [] });
  for (const c of cards) day(c.work_date).cards.push(c);
  for (const p of prod) day(p.work_date).prod.push(p);
  for (const m of mats) day(m.work_date).mats.push(m);
  for (const s of subs) day(s.work_date).subs.push(s);
  return out;
}

// Add a diary entry to a card's diary text (kept as plain text, newest at the end).
export function appendDiary(existing, entry, stamp) {
  const text = String(entry || '').trim();
  if (!text) return existing ?? null;
  const line = stamp ? `${stamp}: ${text}` : text;
  return existing && String(existing).trim() ? `${String(existing).trimEnd()}\n\n${line}` : line;
}

// PM and Superintendent feeds. The names come from the job list (v_jobs.pm / .superintendent,
// from the Monday Morning Report), so no new role or table is needed.
export const PERSON_ROLES = { pm: 'PM', super: 'Superintendent' };
const roleCol = (role) => (role === 'super' ? 'superintendent' : 'pm');
const clean = (s) => String(s || '').trim().replace(/\s+/g, ' ');

// Distinct names for one role, sorted, with how many jobs each has.
export function peopleFor(jobs = [], role) {
  const col = roleCol(role);
  const m = new Map();
  for (const j of jobs) {
    const n = clean(j[col]);
    if (!n) continue;
    const k = n.toLowerCase();
    const g = m.get(k) || { name: n, jobs: 0 };
    g.jobs += 1;
    m.set(k, g);
  }
  return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// Job numbers where that person is the PM / superintendent (case and spacing ignored).
export function jobsForPerson(jobs = [], role, name) {
  const col = roleCol(role);
  const want = clean(name).toLowerCase();
  if (!want) return [];
  return jobs.filter((j) => clean(j[col]).toLowerCase() === want).map((j) => j.job_number);
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/*
 * The meta line under a digest entry, as separate parts the page joins with " · ":
 * "Crew 6 · 54 labor h · 22 equipment h · 18 sign-offs missing". Parts with a tone are
 * shown as badges. n2 formats hour numbers.
 */
export function entryMeta(c, n2 = (v) => String(Number(v || 0))) {
  const out = [
    { key: 'crew', text: `Crew ${c.crew_count ?? 0}` },
    { key: 'labor', text: `${n2(c.labor_hours || 0)} labor h` },
    { key: 'equip', text: `${n2(c.equipment_hours || 0)} equipment h` },
  ];
  if (c.photo_count > 0) out.push({ key: 'photos', text: plural(c.photo_count, 'photo'), photos: true });
  if (c.signoffs_no > 0) out.push({ key: 'no', text: `${c.signoffs_no} 'No' sign-off ${c.signoffs_no === 1 ? 'answer' : 'answers'}`, tone: 'bad' });
  if (c.signoffs_missing > 0) out.push({ key: 'missing', text: `${plural(c.signoffs_missing, 'sign-off')} missing`, tone: 'warn' });
  return out;
}

// ---------------------------------------------------------------------------
// HeavyJob-style digest helpers (day block, weather strip, entries, diary, metrics)
// ---------------------------------------------------------------------------

// The feed starts with Today + Yesterday; LOAD MORE ENTRIES adds two older days at a time.
export const DIGEST_START_DAYS = 2;
export const DIGEST_MORE_DAYS = 2;

const WEEKDAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/*
 * Date block on the left of each day: orange month header, big day number and a label.
 * label is TODAY for today, else the full weekday name (no YESTERDAY, as in HeavyJob).
 */
export function dayBlock(d, today) {
  const x = parse(d);
  return { month: MONTHS[x.getUTCMonth()], day: x.getUTCDate(), label: d === today ? 'TODAY' : WEEKDAYS[x.getUTCDay()] };
}

// "Dec 10, 2026" for the band's Date selector.
export function shortDay(d) {
  if (!d) return '';
  const x = parse(d);
  return `${MONTHS_SHORT[x.getUTCMonth()]} ${x.getUTCDate()}, ${x.getUTCFullYear()}`;
}

const hourLabel = (h) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'AM' : 'PM'}`;

/*
 * The slots of the hourly weather strip for one day (10, as the labels HeavyJob shows):
 *   prior evening 6 PM, 10 PM (faded) | 2 AM … 10 PM every 4 hours | next morning 2 AM, 6 AM (faded).
 * Slots start with no reading (icon '?', temp null); lib/weather.js fillSlots adds Open-Meteo readings.
 */
export function weatherSlots(date) {
  const slot = (day, hour, group) => ({
    key: `${day}T${String(hour).padStart(2, '0')}`, date: day, hour, label: hourLabel(hour), group,
    faded: group !== 'day', icon: 'unknown', temp: null,
  });
  return [
    ...[18, 22].map((h) => slot(addDays(date, -1), h, 'prev')),
    ...[2, 6, 10, 14, 18, 22].map((h) => slot(date, h, 'day')),
    ...[2, 6].map((h) => slot(addDays(date, 1), h, 'next')),
  ];
}

/*
 * Variance arrow next to a metric. expected null/undefined (no budget) -> null, never invented.
 * dir 'up' (red, over expected) when actual > expected, else 'down' (green, under).
 */
export function variance(actual, expected) {
  if (expected == null || Number.isNaN(Number(expected))) return null;
  const a = Number(actual || 0);
  const e = Number(expected);
  return { value: Math.abs(e - a), dir: a > e ? 'up' : 'down' };
}

// Expected labor hours for a quantity from the cost code budget (budget_hours / budget_qty).
export function expectedLaborHours(quantity, budget = {}) {
  const bq = Number(budget?.budget_qty);
  const bh = budget?.budget_hours;
  if (!(bq > 0) || bh == null || Number.isNaN(Number(bh))) return null;
  return (Number(quantity || 0) * Number(bh)) / bq;
}

/*
 * Diary text <-> HeavyJob's Working Conditions / Notes / Tags (one text column on the card):
 *   "Working conditions: <text>"   first paragraph (optional)
 *   <blank line>
 *   <notes>
 *   "Tags: A, B"                   last line (optional)
 * Text with no prefix is all notes (diaries written before this format).
 */
const COND_PREFIX = 'Working conditions:';
const TAGS_PREFIX = 'Tags:';
export function parseDiary(text) {
  let s = String(text ?? '').replace(/\r\n/g, '\n').trim();
  const out = { conditions: '', notes: '', tags: [] };
  if (!s) return out;
  const lines = s.split('\n');
  const last = lines[lines.length - 1];
  if (last.startsWith(TAGS_PREFIX)) {
    out.tags = last.slice(TAGS_PREFIX.length).split(',').map((t) => t.trim()).filter(Boolean);
    s = lines.slice(0, -1).join('\n').trim();
  }
  if (s.startsWith(COND_PREFIX)) {
    const cut = s.indexOf('\n\n');
    out.conditions = (cut < 0 ? s.slice(COND_PREFIX.length) : s.slice(COND_PREFIX.length, cut)).trim();
    s = cut < 0 ? '' : s.slice(cut + 2).trim();
  }
  out.notes = s;
  return out;
}

export function formatDiary({ conditions = '', notes = '', tags = [] } = {}) {
  const parts = [];
  const c = String(conditions || '').replace(/\s*\n\s*/g, ' ').trim();
  const n = String(notes || '').trim();
  if (c) parts.push(`${COND_PREFIX} ${c}`);
  if (n) parts.push(n);
  let text = parts.join('\n\n');
  const t = (tags || []).map((x) => String(x).replace(/,/g, ' ').trim()).filter(Boolean);
  if (t.length) text = `${text}${text ? '\n\n' : ''}${TAGS_PREFIX} ${t.join(', ')}`;
  return text || null;
}

/*
 * One day's cards grouped by foreman (one ribbon each). Foremen are ordered by the earliest
 * created_at of their cards that day; cards inside a group by shift. With byJob, the group
 * key also has the job (All jobs view).
 */
export function groupByForeman(cards = [], { byJob = false } = {}) {
  const m = new Map();
  for (const c of cards) {
    const name = c.foreman_name || '';
    const key = byJob ? `${c.job_number}|${name}` : name;
    if (!m.has(key)) m.set(key, { key, foreman_name: name, job_number: c.job_number, job_name: c.job_name, foreman_email: c.foreman_email || '', cards: [] });
    const g = m.get(key);
    g.cards.push(c);
    if (!g.foreman_email && c.foreman_email) g.foreman_email = c.foreman_email;
  }
  const first = (g) => g.cards.reduce((a, c) => (c.created_at && (!a || c.created_at < a) ? c.created_at : a), '');
  const groups = [...m.values()];
  for (const g of groups) { g.first = first(g); g.cards.sort((a, b) => (a.shift || 1) - (b.shift || 1)); }
  return groups.sort((a, b) => (a.first || '￿').localeCompare(b.first || '￿') || a.key.localeCompare(b.key));
}

/*
 * "Time Card Equipment Without An Inspection": equipment on the card with no pre-trip that
 * work_date. cardEquipment: [{ equipment_id, equipment: { equipment_no, description } }];
 * preTrips: [{ equipment_id, work_date }]. Returns lines "LT-1479: 2026 Dodge Ram 2500".
 */
export function uninspectedEquipment(cardEquipment = [], preTrips = [], workDate) {
  const done = new Set(preTrips.filter((p) => !workDate || p.work_date === workDate).map((p) => p.equipment_id));
  const seen = new Set();
  const out = [];
  for (const e of cardEquipment) {
    if (!e.equipment_id || done.has(e.equipment_id) || seen.has(e.equipment_id)) continue;
    seen.add(e.equipment_id);
    const q = e.equipment || {};
    out.push({ equipment_id: e.equipment_id, text: [q.equipment_no, q.description].filter(Boolean).join(': ') || 'Equipment' });
  }
  return out;
}

// Contact bar: Mobile (formatted) and Other (digits) both from the one employee.phone.
export function contactInfo(emp, realEmail = () => true) {
  if (!emp) return null;
  const digits = String(emp.phone || '').replace(/\D/g, '');
  const ten = digits.length === 11 && digits[0] === '1' ? digits.slice(1) : digits;
  const mobile = ten.length === 10 ? `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}` : (emp.phone || '').trim();
  const email = emp.email && realEmail(emp.email) ? String(emp.email).trim() : '';
  if (!mobile && !email) return null;
  return { mobile, other: digits, email };
}

const TZ_E = 'America/New_York';
// "12/10/2026 6:38 AM" (seconds: "12/9/2026 5:18:52 PM"), Eastern time.
export function stamp(ts, { seconds = false } = {}) {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: TZ_E, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit',
    ...(seconds ? { second: '2-digit' } : {}), hour12: true,
  }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${Number(p.month)}/${Number(p.day)}/${p.year} ${Number(p.hour)}:${p.minute}${seconds ? `:${p.second}` : ''} ${String(p.dayPeriod).toUpperCase()}`;
}

/*
 * Who last changed a card's diary: the newest audit_log row whose diary differs between
 * before and after, else the card's updated_at and foreman. rows: [{ row_id, actor, at, before, after }]
 * (before/after may be the jsonb objects or the diary text already picked out as b / a).
 */
export function diaryChangedBy(card, rows = [], nameOf = (x) => x) {
  const pick = (r, side) => (r[side === 'before' ? 'b' : 'a'] !== undefined ? r[side === 'before' ? 'b' : 'a'] : r[side]?.diary);
  const hits = rows.filter((r) => String(r.row_id) === String(card.id) && (pick(r, 'before') ?? null) !== (pick(r, 'after') ?? null))
    .sort((x, y) => String(y.at).localeCompare(String(x.at)));
  if (hits.length) return { who: nameOf(hits[0].actor) || card.foreman_name || '', at: hits[0].at };
  return { who: card.foreman_name || '', at: card.updated_at || card.created_at || null };
}

/*
 * Time Card bar line by status: Submitted -> paper plane "Submitted by X on <date time>",
 * Approved -> check "Approved by …", Draft -> "Not submitted", Sent -> "Sent to Payroll",
 * Rejected -> red "Rejected by …". nameOf maps an email to a display name ('' hides "by").
 */
export function timeCardLine(card, nameOf = (x) => x) {
  const by = (verb, who, at) => {
    const n = who ? nameOf(who) : '';
    const when = stamp(at, { seconds: true });
    return `${verb}${n ? ` by ${n}` : ''}${when ? ` on ${when}` : ''}`;
  };
  switch (card?.status) {
    case 'submitted': return { kind: 'submitted', icon: 'plane', text: by('Submitted', card.submitted_by, card.submitted_at) };
    case 'approved': return { kind: 'approved', icon: 'check', text: by('Approved', card.approved_by, card.approved_at) };
    case 'sent_to_payroll': return { kind: 'sent', icon: 'dollar', text: 'Sent to Payroll' };
    case 'rejected': return { kind: 'rejected', icon: 'x', text: by('Rejected', card.rejected_by, card.rejected_at) };
    default: return { kind: 'draft', icon: 'circle', text: 'Not submitted' };
  }
}

// ---------------------------------------------------------------------------
// Cost Code Options (the orange gear tab) and the metrics box
// ---------------------------------------------------------------------------
export const CC_OPTION_SECTIONS = [
  { key: 'main', label: 'MAIN', items: [
    { key: 'total_cost', label: 'Total Cost', icon: 'dollar', caption: 'total cost', cost: true },
    { key: 'quantity', label: 'Production Quantity', icon: 'quantities', caption: 'production quantity' },
    { key: 'pf', label: 'Performance Factor', icon: 'gauge', caption: 'performance factor' },
  ] },
  { key: 'labor', label: 'LABOR', items: [
    { key: 'labor_cost', label: 'Cost', icon: 'dollar', caption: 'labor cost', cost: true },
    { key: 'labor_hours', label: 'Hours', icon: 'timecard', caption: 'labor hours' },
  ] },
  { key: 'equipment', label: 'EQUIPMENT', items: [
    { key: 'equip_cost', label: 'Cost', icon: 'dollar', caption: 'equipment cost', cost: true },
    { key: 'equip_hours', label: 'Hours', icon: 'equipment', caption: 'equipment hours' },
  ] },
  { key: 'matsubs', label: 'MATERIALS & SUBS', items: [
    { key: 'material', label: 'Material', icon: 'clipboard', caption: 'material' },
    { key: 'sub', label: 'Subcontract', icon: 'users', caption: 'subcontract' },
    { key: 'supplies', label: 'Supplies', icon: 'wrench', caption: 'supplies', disabled: true },
    { key: 'misc1', label: 'Misc 1', icon: 'file', caption: 'misc 1', disabled: true },
    { key: 'misc2', label: 'Misc 2', icon: 'file', caption: 'misc 2', disabled: true },
    { key: 'misc3', label: 'Misc 3', icon: 'file', caption: 'misc 3', disabled: true },
  ] },
];
export const CC_OPTIONS = CC_OPTION_SECTIONS.flatMap((s) => s.items);
export const CC_DEFAULTS = ['total_cost', 'quantity', 'labor_hours', 'equip_hours'];
export const CC_UNTRACKED = 'Not tracked in TACCon yet';
const CC_KEY = 'hj:digest-cc-options';
const store = () => (typeof localStorage === 'undefined' ? null : localStorage);

// Kept in this browser and in user_pref (follows the user to another device, lib/userPrefs.js).
export function loadCcOptions(storage = store()) {
  if (storage && storage === store()) pullPrefs();
  try {
    const v = JSON.parse(storage?.getItem(CC_KEY) || 'null');
    if (Array.isArray(v)) return CC_OPTIONS.filter((o) => !o.disabled && v.includes(o.key)).map((o) => o.key);
  } catch { /* bad value */ }
  return [...CC_DEFAULTS];
}
export function saveCcOptions(keys, storage = store()) {
  try { storage?.setItem(CC_KEY, JSON.stringify(keys)); } catch { /* private mode */ }
  if (storage && storage === store()) pushPref(CC_KEY, keys);
}

const money = (v) => `$${Math.round(Number(v || 0)).toLocaleString('en-US')}`;
const fix = (v, d) => Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });

/*
 * Rows of the metrics box for one cost code, in panel order, for the selected options.
 *   prod: v_production row (quantity, unit, labor_hours, equipment_hours)
 *   budget: cost_code row (budget_qty, budget_hours) or null
 *   costs: v_cost_detail lines for this card cost code ({ line_type, cost })
 *   mats / subs: v_material_detail / v_sub_detail rows for this cost code (quantity fallback)
 * Cost rows are left out when showCost is false (office only); untracked buckets never show.
 */
export function metricRows(selected = CC_DEFAULTS, { prod = {}, budget = null, costs = [], mats = [], subs = [] } = {}, { showCost = true } = {}) {
  const costOf = (types) => costs.filter((c) => types.includes(c.line_type)).reduce((a, c) => a + Number(c.cost || 0), 0);
  const hasCost = (types) => costs.some((c) => types.includes(c.line_type) && c.cost != null);
  const expLabor = expectedLaborHours(prod.quantity, budget);
  const labor = Number(prod.labor_hours || 0);
  const qtyText = (list) => list.map((m) => `${fix(m.quantity, 2)}${m.unit ? ` ${m.unit}` : ''}`).join(', ');
  const rows = [];
  for (const o of CC_OPTIONS) {
    if (!selected.includes(o.key) || o.disabled) continue;
    if (o.cost && !showCost) continue;
    const row = { key: o.key, icon: o.icon, caption: o.caption, variance: null };
    switch (o.key) {
      case 'total_cost': row.value = money(costOf(['labor', 'equipment', 'material', 'sub'])); break;
      case 'quantity': row.value = `${fix(prod.quantity, 2)}${prod.unit ? ` ${prod.unit}` : ''}`; break;
      case 'pf':
        if (expLabor == null || !(labor > 0)) continue;
        row.value = fix(expLabor / labor, 2); break;
      case 'labor_cost': row.value = money(costOf(['labor'])); break;
      case 'labor_hours': row.value = `${fix(labor, 1)} hrs`; row.variance = variance(labor, expLabor); break;
      case 'equip_cost': row.value = money(costOf(['equipment'])); break;
      case 'equip_hours': row.value = `${fix(prod.equipment_hours, 1)} hrs`; break;
      case 'material':
        if (showCost && hasCost(['material'])) row.value = money(costOf(['material']));
        else if (mats.length) row.value = qtyText(mats);
        else row.value = showCost ? money(0) : '—';
        break;
      case 'sub':
        if (showCost && hasCost(['sub'])) row.value = money(costOf(['sub']));
        else if (subs.length) row.value = qtyText(subs);
        else row.value = showCost ? money(0) : '—';
        break;
      default: continue;
    }
    rows.push(row);
  }
  return rows;
}
