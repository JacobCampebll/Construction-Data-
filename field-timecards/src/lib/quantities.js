import { addDays, dow } from './dates.js';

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

const DAY3 = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const mdy = (d) => { const [y, m, day] = d.split('-'); return `${m}/${day}/${y}`; };

// HeavyJob's centered range label: "11/25/2026 - 12/08/2026".
export const rangeLabel = (from, to) => `${mdy(from)} - ${mdy(to)}`;

// Two-line x-axis label: weekday over mm/dd/yyyy.
export const dayAxisLines = (d) => [DAY3[dow(d)], mdy(d)];

const r2 = (v) => Math.round(v * 100) / 100;

/*
 * One series per cost code for the Quantities chart.
 * prod: card production rows { code, description, unit, work_date, quantity } for one job
 *       (all dates up to `to`, so cumulative values include work before `from`).
 * budgets: { code, description, unit, budget_qty } per cost code.
 * show: 'percent' (actual ÷ budgeted × 100) or 'quantity' (installed quantity).
 * cumulative: running total from the start of the job; otherwise each day on its own.
 * Codes with no budget are left out when show is 'percent'.
 */
export function quantitySeries(prod = [], budgets = [], { from, to, show = 'percent', cumulative = true, codes } = {}) {
  const days = dayRange(from, to);
  const budget = new Map(budgets.map((b) => [b.code, b]));
  const byCode = new Map();
  for (const r of prod) {
    if (r.quantity == null || !r.code) continue;
    if (codes && !codes.includes(r.code)) continue;
    let c = byCode.get(r.code);
    if (!c) byCode.set(r.code, (c = { code: r.code, description: r.description || budget.get(r.code)?.description || '', unit: r.unit || budget.get(r.code)?.unit || '', before: 0, byDay: {} }));
    const q = Number(r.quantity) || 0;
    if (r.work_date < from) c.before += q;
    else if (r.work_date <= to) c.byDay[r.work_date] = (c.byDay[r.work_date] || 0) + q;
  }
  const out = [];
  for (const c of byCode.values()) {
    const b = Number(budget.get(c.code)?.budget_qty || 0);
    if (show === 'percent' && !(b > 0)) continue;
    let run = cumulative ? c.before : 0;
    const points = days.map((d) => {
      const q = c.byDay[d] || 0;
      run = cumulative ? run + q : q;
      return { date: d, value: r2(show === 'percent' ? (run / b) * 100 : run) };
    });
    out.push({ code: c.code, description: c.description, unit: c.unit, budget: b, points });
  }
  return out.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
}

// Details tab rows from v_cost_code_progress (one job).
export function quantityDetails(progress = [], codes) {
  return progress
    .filter((p) => !codes || codes.includes(p.code))
    .map((p) => {
      const budget = p.budget_qty == null ? null : Number(p.budget_qty);
      const toDate = Number(p.qty_to_date || 0);
      return {
        code: p.code, description: p.description || '', unit: p.unit || '',
        budget_qty: budget, qty_to_date: r2(toDate),
        remaining: budget == null ? null : r2(budget - toDate),
        pct: budget > 0 ? r2((toDate / budget) * 100) : null,
        budget_hours: p.budget_hours == null ? null : Number(p.budget_hours),
        hours_to_date: r2(Number(p.hours_to_date || 0)),
      };
    })
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
}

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

// The last job the user opened (a card or Quantities), so Quantities can start on it.
const LAST_JOB_KEY = 'hj:last-job';
const local = () => (typeof localStorage === 'undefined' ? null : localStorage);
export function rememberJob(jobNumber, storage = local()) {
  if (!jobNumber || !storage) return;
  try { storage.setItem(LAST_JOB_KEY, String(jobNumber)); } catch { /* private mode */ }
}
export function lastJob(storage = local()) {
  if (!storage) return '';
  try { return storage.getItem(LAST_JOB_KEY) || ''; } catch { return ''; }
}
