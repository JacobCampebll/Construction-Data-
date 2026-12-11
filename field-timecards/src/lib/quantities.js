import { addDays, dow } from './dates.js';
import { pushPref, pullPrefs } from './userPrefs.js';

// Every day from..to inclusive (YYYY-MM-DD).
export function dayRange(from, to, max = 400) {
  const out = [];
  for (let d = from; d && d <= to && out.length < max; d = addDays(d, 1)) out.push(d);
  return out;
}

export const isWeekend = (d) => { const w = dow(d); return w === 0 || w === 6; };

// Shift a range by its own length (◀ ▶ arrows).
export function shiftRange(from, to, dir) {
  const len = dayRange(from, to).length || 1;
  return { from: addDays(from, dir * len), to: addDays(to, dir * len) };
}

const DAY_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const mdy = (d) => { const [y, m, day] = d.split('-'); return `${m}/${day}/${y}`; };
export { mdy };

// HeavyJob's centered range label: "11/25/2026 - 12/08/2026".
export const rangeLabel = (from, to) => `${mdy(from)} - ${mdy(to)}`;

// Two-line x-axis label: full weekday over mm/dd/yyyy ("Wednesday" / "12/02/2026").
export const dayAxisLines = (d) => [DAY_FULL[dow(d)], mdy(d)];

// Ranges up to 21 days label every day; longer ones thin the labels to fit.
export const labelEvery = (days, width, minPx = 64) => (days <= 21 ? 1 : Math.max(1, Math.ceil(days / Math.max(4, Math.floor(width / minPx)))));

// The ▶ arrow is off while the range already ends today (or later).
export const atLatest = (to, today) => Boolean(to && today && to >= today);

/*
 * Y-axis ticks that scale to the data, with one nice step above the highest value
 * (a max of 20 gives 0, 2.5 … 22.5). No 100% floor.
 */
export function scaleTicks(max, count = 9) {
  const hi = Number(max) > 0 ? Number(max) : 1;
  const raw = hi / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw) || raw;
  const top = (Math.floor(hi / step + 1e-9) + 1) * step;
  const out = [];
  for (let t = 0; t <= top + step / 2; t += step) out.push(Number(t.toFixed(6)));
  return out;
}

const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;

/*
 * Show modes (HeavyJob's "Show:" list). key, label, y-axis title, and whether the values
 * are percentages. 'targets' (Actual vs Targets) draws its own two-panel chart.
 */
export const SHOW_MODES = [
  { key: 'qty_pct', label: 'Quantity Percent Complete', axis: 'Actual Qty / Budgeted Qty', pct: true },
  { key: 'hrs_pct', label: 'Labor Hour Percent Complete', axis: 'Actual Hours / Budgeted Hours', pct: true },
  { key: 'hrs', label: 'Labor Hours', axis: 'Labor Hours' },
  { key: 'hrs_per_unit', label: 'Labor Hours / Unit', axis: 'Labor Hours / Unit' },
  { key: 'units_per_hr', label: 'Units / Labor Hour', axis: 'Units / Labor Hour' },
  { key: 'targets', label: 'Actual vs Targets', axis: '' },
];
// Older links used ?show=percent / ?show=quantity.
const LEGACY_SHOW = { percent: 'qty_pct' };
export function showMode(key) {
  const k = LEGACY_SHOW[key] || key;
  return SHOW_MODES.find((m) => m.key === k)?.key || 'qty_pct';
}

// One value from running (or daily) quantity and hours totals.
function modeValue(show, qty, hrs, b) {
  switch (show) {
    case 'qty_pct': return b.qty > 0 ? r2((qty / b.qty) * 100) : null;
    case 'hrs_pct': return b.hrs > 0 ? r2((hrs / b.hrs) * 100) : null;
    case 'hrs': return r2(hrs);
    case 'hrs_per_unit': return qty ? r3(hrs / qty) : null;
    case 'units_per_hr': return hrs ? r3(qty / hrs) : null;
    case 'quantity': return r3(qty); // kept for older callers; not offered in the Show list
    default: return null;
  }
}

/*
 * One series per cost code for the Quantities chart.
 * prod: card production rows { code, description, unit, work_date, quantity, labor_hours } for one job
 *       (all dates up to `to`, so cumulative values include work before `from`).
 * budgets: { code, description, unit, budget_qty, budget_hours } per cost code.
 * show: a SHOW_MODES key (qty_pct, hrs_pct, hrs, hrs_per_unit, units_per_hr).
 * cumulative: running totals from the start of the job; otherwise each day on its own.
 * Only codes with quantity or hours inside the range are charted. Non-cumulative points are
 * null on days without production (the chart joins the dots across them); cumulative lines
 * start at the first day with any activity. Percent modes skip codes without that budget.
 */
export function quantitySeries(prod = [], budgets = [], { from, to, show = 'qty_pct', cumulative = false, codes } = {}) {
  const mode = show === 'quantity' ? 'quantity' : showMode(show);
  const days = dayRange(from, to);
  const budget = new Map(budgets.map((b) => [b.code, b]));
  const byCode = new Map();
  for (const r of prod) {
    if (!r.code || (r.quantity == null && r.labor_hours == null)) continue;
    if (codes && !codes.includes(r.code)) continue;
    let c = byCode.get(r.code);
    if (!c) byCode.set(r.code, (c = { code: r.code, description: r.description || budget.get(r.code)?.description || '', unit: r.unit || budget.get(r.code)?.unit || '', qBefore: 0, hBefore: 0, byDay: {}, active: false }));
    const q = Number(r.quantity) || 0;
    const h = Number(r.labor_hours) || 0;
    if (r.work_date < from) { c.qBefore += q; c.hBefore += h; }
    else if (r.work_date <= to) {
      const d = (c.byDay[r.work_date] ||= { q: 0, h: 0 });
      d.q += q; d.h += h;
      if (q || h) c.active = true;
    }
  }
  const out = [];
  for (const c of byCode.values()) {
    if (!c.active) continue;
    const bq = Number(budget.get(c.code)?.budget_qty || 0);
    const bh = Number(budget.get(c.code)?.budget_hours || 0);
    if (mode === 'qty_pct' && !(bq > 0)) continue;
    if (mode === 'hrs_pct' && !(bh > 0)) continue;
    let rq = c.qBefore; let rh = c.hBefore;
    let started = Boolean(rq || rh);
    const points = days.map((d) => {
      const day = c.byDay[d];
      if (cumulative) {
        if (day) { rq += day.q; rh += day.h; if (day.q || day.h) started = true; }
        return { date: d, value: started ? modeValue(mode, rq, rh, { qty: bq, hrs: bh }) : null };
      }
      return { date: d, value: day ? modeValue(mode, day.q, day.h, { qty: bq, hrs: bh }) : null };
    });
    out.push({ code: c.code, description: c.description, unit: c.unit, budget: bq, budget_hours: bh, points });
  }
  return out.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
}

/*
 * Codes with quantity or hours between from and to (the chart's code set), optionally
 * limited to `codes`.
 */
export function activeCodes(prod = [], from, to, codes) {
  const set = new Set();
  for (const r of prod) {
    if (!r.code || r.work_date < from || r.work_date > to) continue;
    if (codes && !codes.includes(r.code)) continue;
    if (Number(r.quantity) || Number(r.labor_hours)) set.add(r.code);
  }
  return [...set].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

/*
 * Details tab: per cost code, one row per date with production in range, newest first.
 * Returns [{ code, description, unit, rows: [{ date, quantity, unit, labor_hours, cards: [ids] }] }]
 * in the order of `codes`.
 */
export function quantityDayRows(prod = [], codes = [], from, to) {
  const byCode = new Map(codes.map((c) => [c, { code: c, description: '', unit: '', days: new Map() }]));
  for (const r of prod) {
    const c = byCode.get(r.code);
    if (!c || r.work_date < from || r.work_date > to) continue;
    if (!c.description && r.description) c.description = r.description;
    if (!c.unit && r.unit) c.unit = r.unit;
    let d = c.days.get(r.work_date);
    if (!d) c.days.set(r.work_date, (d = { date: r.work_date, quantity: 0, unit: r.unit || '', labor_hours: 0, cards: [] }));
    d.quantity += Number(r.quantity) || 0;
    d.labor_hours += Number(r.labor_hours) || 0;
    if (r.card_id && !d.cards.includes(r.card_id)) d.cards.push(r.card_id);
  }
  return [...byCode.values()].map((c) => ({
    code: c.code, description: c.description, unit: c.unit,
    rows: [...c.days.values()]
      .map((d) => ({ ...d, quantity: r3(d.quantity), labor_hours: r2(d.labor_hours), unit: d.unit || c.unit }))
      .sort((a, b) => (a.date < b.date ? 1 : -1)),
  }));
}

// a ÷ b, or null when either side is missing or b is zero.
const ratio = (a, b, round = r3) => (a == null || b == null || !Number(b) ? null : round(Number(a) / Number(b)));

// Cost code table rows from v_cost_code_progress (one job), with hours and rate columns.
export function quantityDetails(progress = [], codes) {
  return progress
    .filter((p) => !codes || codes.includes(p.code))
    .map((p) => {
      const budget = p.budget_qty == null ? null : Number(p.budget_qty);
      const toDate = Number(p.qty_to_date || 0);
      const bh = p.budget_hours == null ? null : Number(p.budget_hours);
      const hrs = r2(Number(p.hours_to_date || 0));
      return {
        code: p.code, description: p.description || '', unit: p.unit || '',
        budget_qty: budget, qty_to_date: r3(toDate),
        remaining: budget == null ? null : r3(budget - toDate),
        pct: budget > 0 ? r2((toDate / budget) * 100) : null,
        budget_hours: bh,
        hours_to_date: hrs,
        remaining_hours: bh == null ? null : r2(bh - hrs),
        budget_hpu: ratio(bh, budget),
        todate_hpu: ratio(hrs, toDate),
        budget_uph: ratio(budget, bh),
        todate_uph: ratio(toDate, hrs),
      };
    })
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
}

/*
 * The applied cost code set from the filter: null = all codes.
 * sel: { mode: 'all' | 'tags' | 'custom', codes: [...], tags: [...] }
 * codesByTag: { tagId: [codes] } for this job.
 */
export function resolveCodes(sel, codesByTag = {}) {
  if (!sel || sel.mode === 'all') return null;
  if (sel.mode === 'custom') return [...(sel.codes || [])];
  const out = new Set();
  for (const t of sel.tags || []) for (const c of codesByTag[t] || []) out.add(c);
  return [...out];
}

// Cost code filter as the URL holds it: ?codes=a,b  ?ctags=id1,id2  (old links: ?code=a).
const csvList = (v) => (v ? v.split(',').map((x) => x.trim()).filter(Boolean) : []);
export function readCodeFilter(params) {
  const tags = csvList(params.get('ctags'));
  if (tags.length) return { mode: 'tags', tags, codes: [] };
  const codes = csvList(params.get('codes'));
  if (!codes.length && params.get('code')) codes.push(params.get('code'));
  if (codes.length) return { mode: 'custom', codes, tags: [] };
  return { mode: 'all', codes: [], tags: [] };
}
export function writeCodeFilter(sel, p) {
  p.delete('code'); p.delete('codes'); p.delete('ctags');
  if (sel?.mode === 'custom' && sel.codes.length) p.set('codes', sel.codes.join(','));
  if (sel?.mode === 'tags' && sel.tags.length) p.set('ctags', sel.tags.join(','));
  return p;
}
export const sameCodeFilter = (a, b) => (a?.mode || 'all') === (b?.mode || 'all')
  && (a?.codes || []).join(',') === (b?.codes || []).join(',')
  && (a?.tags || []).join(',') === (b?.tags || []).join(',');

/*
 * Flexible phase grouping (client side, no table needed).
 * rows: quantityDetails rows (one per cost code) plus optional budget_hours / hours_to_date.
 * mode: 'none' | 'prefix' | 'unit' | 'tag'
 *   prefix: first `prefixLen` characters of the code, or the part before the first
 *           separator (. - space /) when prefixLen is 'segment'
 *   unit:   unit of measure (a stand-in for category until cost codes carry one)
 *   tag:    transaction tags on the cost code (tagsByCode: { code: [tag names] });
 *           a code with two tags shows in both groups, untagged codes in "Untagged"
 * Quantities only add up inside one unit, so a group with mixed units shows units 'Mixed'
 * and leaves its quantity totals blank; hours always add up.
 */
export function phaseGroupKey(code, prefixLen) {
  const c = String(code || '');
  if (prefixLen === 'segment') {
    const m = c.match(/^[^.\-\s/]+/);
    return m ? m[0] : c;
  }
  const n = Math.max(1, Number(prefixLen) || 1);
  return c.slice(0, n);
}

export function groupPhases(rows = [], mode = 'none', { prefixLen = 1, tagsByCode = {} } = {}) {
  if (mode === 'none') return null;
  const groups = new Map();
  const add = (key, label, r) => {
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, label, codes: [], units: new Set(), budget_qty: 0, qty_to_date: 0, budget_hours: 0, hours_to_date: 0, hasBudget: false }));
    g.codes.push(r);
    g.units.add(r.unit || '');
    if (r.budget_qty != null) { g.budget_qty += Number(r.budget_qty); g.hasBudget = true; }
    g.qty_to_date += Number(r.qty_to_date || 0);
    g.budget_hours += Number(r.budget_hours || 0);
    g.hours_to_date += Number(r.hours_to_date || 0);
  };
  for (const r of rows) {
    if (mode === 'prefix') { const k = phaseGroupKey(r.code, prefixLen); add(k, `${k}…`, r); }
    else if (mode === 'unit') { const u = r.unit || ''; add(u || '—', u || 'No unit', r); }
    else if (mode === 'tag' || mode === 'phase_group') {
      const tags = tagsByCode[r.code] || [];
      if (!tags.length) add('￿', mode === 'tag' ? 'Untagged' : 'Not in a phase group', r);
      for (const t of tags) add(t, t, r);
    }
  }
  return [...groups.values()].map((g) => {
    const mixed = g.units.size > 1;
    const budget = g.hasBudget && !mixed ? r2(g.budget_qty) : null;
    const toDate = mixed ? null : r2(g.qty_to_date);
    return {
      key: g.key, label: g.label, count: g.codes.length,
      codes: g.codes.map((c) => c.code),
      unit: mixed ? 'Mixed' : [...g.units][0] || '',
      budget_qty: budget, qty_to_date: toDate,
      remaining: budget == null || toDate == null ? null : r2(budget - toDate),
      pct: budget > 0 && toDate != null ? r2((toDate / budget) * 100) : null,
      budget_hours: r2(g.budget_hours), hours_to_date: r2(g.hours_to_date),
      hours_pct: g.budget_hours > 0 ? r2((g.hours_to_date / g.budget_hours) * 100) : null,
    };
  }).sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }));
}

// The last job the user opened (a card or Quantities), so Quantities can start on it. Kept in
// this browser and in user_pref, so it follows the user to another device (lib/userPrefs.js).
const LAST_JOB_KEY = 'hj:last-job';
const local = () => (typeof localStorage === 'undefined' ? null : localStorage);
export function rememberJob(jobNumber, storage = local()) {
  if (!jobNumber || !storage) return;
  try { storage.setItem(LAST_JOB_KEY, String(jobNumber)); } catch { /* private mode */ }
  if (storage === local()) pushPref(LAST_JOB_KEY, String(jobNumber));
}
export function lastJob(storage = local()) {
  if (!storage) return '';
  if (storage === local()) pullPrefs();
  try { return storage.getItem(LAST_JOB_KEY) || ''; } catch { return ''; }
}
