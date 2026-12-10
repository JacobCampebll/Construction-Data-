import { addDays } from './dates.js';

/*
 * Daily production targets per cost code, kept in field.setting until TACCon has its own
 * table. One row per job:
 *   key   'production_targets:<job_number>'
 *   value { "<code>": { "<YYYY-MM-DD>": { "qty": n, "hours": n, "note": "…" } } }
 * Anyone signed in can read settings; only admins can save them (existing rules).
 */
export const TARGET_DAYS = 14;
export const targetsKey = (jobNumber) => `production_targets:${jobNumber}`;

export async function loadTargets(db, jobNumber) {
  if (!jobNumber) return {};
  const key = targetsKey(jobNumber);
  const { data, error } = await db.from('setting').select('key,value').eq('key', key).maybeSingle();
  if (error) throw error;
  return data && data.key === key && data.value && typeof data.value === 'object' ? data.value : {};
}

export async function saveTargets(db, jobNumber, all) {
  const { error } = await db.from('setting').upsert({ key: targetsKey(jobNumber), value: all }, { onConflict: 'key' });
  if (error) throw error;
}

// The 14 dates a target sheet covers: today … today+13.
export const targetDates = (today, n = TARGET_DAYS) => Array.from({ length: n }, (_, i) => addDays(today, i));

const num = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? 0 : Number(v));

// Editable rows for one code: [{ date, qty, hours, note }] for the 14 dates, prefilled from saved targets.
export function targetRows(targets, code, today) {
  const saved = targets?.[code] || {};
  return targetDates(today).map((date) => ({
    date,
    qty: num(saved[date]?.qty),
    hours: num(saved[date]?.hours),
    note: saved[date]?.note || '',
  }));
}

/*
 * The whole settings value with one code's rows merged in. Rows with no quantity, hours
 * or note are dropped; dates outside the sheet are kept as they were.
 */
export function mergeTargets(targets, code, rows) {
  const next = { ...(targets || {}) };
  const day = { ...(next[code] || {}) };
  for (const r of rows) {
    const qty = num(r.qty); const hours = num(r.hours); const note = String(r.note || '').trim();
    if (qty || hours || note) day[r.date] = { qty, hours, ...(note ? { note } : {}) };
    else delete day[r.date];
  }
  if (Object.keys(day).length) next[code] = day; else delete next[code];
  return next;
}

// A row is valid when quantity and hours are blank or non-negative numbers.
export const validTarget = (r) => [r.qty, r.hours].every((v) => v === '' || v == null || (!Number.isNaN(Number(v)) && Number(v) >= 0));

// "2 Week Target" columns: the sum of daily targets for today … today+13.
export function twoWeekTotals(targets, code, today) {
  const saved = targets?.[code] || {};
  let qty = 0; let hours = 0;
  for (const d of targetDates(today)) { qty += num(saved[d]?.qty); hours += num(saved[d]?.hours); }
  return { qty: Math.round(qty * 1000) / 1000, hours: Math.round(hours * 100) / 100 };
}

// Daily target values for a date list (Actual vs Targets chart): { qty: [...], hours: [...] }.
export function targetSeries(targets, code, days) {
  const saved = targets?.[code] || {};
  return { qty: days.map((d) => num(saved[d]?.qty)), hours: days.map((d) => num(saved[d]?.hours)) };
}

/*
 * The Production Targets modal's summary grid for one cost code (a quantityDetails row):
 * Quantity / Hours / Rate × Budget / To-Date / Remaining / % Complete. Rate = qty ÷ hours.
 */
export function targetSummary(row) {
  const has = (v) => v != null && !Number.isNaN(Number(v));
  const div = (a, b) => (has(a) && has(b) && Number(b) ? Number(a) / Number(b) : null);
  const bq = has(row?.budget_qty) ? Number(row.budget_qty) : null;
  const tq = has(row?.qty_to_date) ? Number(row.qty_to_date) : null;
  const bh = has(row?.budget_hours) ? Number(row.budget_hours) : null;
  const th = has(row?.hours_to_date) ? Number(row.hours_to_date) : null;
  const rq = bq != null && tq != null ? bq - tq : null;
  const rh = bh != null && th != null ? bh - th : null;
  return {
    qty: { budget: bq, toDate: tq, remaining: rq, pct: bq ? (tq / bq) * 100 : null },
    hours: { budget: bh, toDate: th, remaining: rh, pct: bh ? (th / bh) * 100 : null },
    rate: { budget: div(bq, bh), toDate: div(tq, th), remaining: div(rq, rh) },
  };
}
