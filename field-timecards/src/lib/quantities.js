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
      };
    })
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
}
