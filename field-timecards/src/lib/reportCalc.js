// Pure helpers behind the report pages, kept apart so they can be tested.
import { addDays } from './dates.js';

const num = (v) => Number(v) || 0;

// "572100, 572200.01" -> ['572100', '572200.01']
export function parseList(text) {
  return String(text || '').split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
}

/*
 * FilterPanel value -> the filters the report queries take (see common() in reports/kit.jsx).
 * Jobs: 'active' (default, FB-A7) | 'tags' (By Job Tags) | 'custom' (one or more jobs) | 'all'
 * (reports with no Jobs section). ctx carries the lists the page has looked up:
 *   ctx.activeJobs: job numbers from activeJobNumbers(); ctx.tagJobs: job numbers carrying the
 *   picked job tags; ctx.tagCodes: cost codes carrying the picked cost code tags.
 * While a list is still loading it is undefined and the filter waits (pending: true).
 */
export function jobListOf(v = {}) {
  const list = Array.isArray(v.jobList) ? v.jobList.filter((j) => j?.job_number) : [];
  if (list.length) return list;
  return v.job?.job_number ? [v.job] : [];
}

export function toKit(v = {}, ctx = {}) {
  const mode = v.jobs || 'all';
  let job = null;
  let jobs;
  let pending = false;
  if (mode === 'custom') {
    const list = jobListOf(v);
    if (list.length === 1) job = list[0];
    else if (list.length > 1) jobs = list.map((j) => j.job_number);
  } else if (mode === 'active') {
    if (ctx.activeJobs) { jobs = ctx.activeJobs; } else pending = true;
  } else if (mode === 'tags') {
    if (!(v.jobTags || []).length) jobs = undefined;
    else if (ctx.tagJobs) jobs = ctx.tagJobs.length ? ctx.tagJobs : ['(none)'];
    else pending = true;
  }
  const foremenList = Array.isArray(v.foremenList) ? v.foremenList.filter(Boolean) : [];
  let codes = [];
  if (v.codes === 'custom') codes = parseList(v.codeText);
  else if (v.codes === 'tags' && (v.codeTags || []).length) {
    if (ctx.tagCodes) codes = ctx.tagCodes.length ? ctx.tagCodes : ['(none)'];
    else pending = true;
  }
  const out = {
    from: v.date?.from,
    to: v.date?.to,
    job,
    foreman: v.foremen === 'custom' && !foremenList.length ? v.foreman || '' : '',
    codes,
    scope: v.scope || 'active',
    text: '',
    tag: v.tag || '',
  };
  if (jobs) { out.jobs = jobs; if (mode === 'active') out.jobsActive = true; }
  if (v.foremen === 'custom' && foremenList.length) out.foremen = foremenList;
  if (pending) out.pending = true;
  return out;
}

const isoDay = (d) => {
  if (!d) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(String(d))) return String(d).slice(0, 10);
  const t = new Date(d);
  return Number.isNaN(t.getTime()) ? null : t.toISOString().slice(0, 10);
};

/*
 * FB-A7: v_jobs has no status, so a job is Active when it is not finished
 * (completion_date blank or today or later), or it was on the crew schedule in the
 * last 90 days, or it has any active cost code. Sorted, unique job numbers.
 * jobs: v_jobs rows { job_number, completion_date, last_scheduled }; codeJobs: job numbers
 * with an active cost code.
 */
export function activeJobNumbers(jobs = [], codeJobs = [], today) {
  const day = today || new Date().toISOString().slice(0, 10);
  const since = addDays(day, -90);
  const out = new Set();
  for (const j of jobs) {
    if (!j?.job_number) continue;
    const done = isoDay(j.completion_date);
    const sched = isoDay(j.last_scheduled);
    if (!done || done >= day || (sched && sched >= since)) out.add(j.job_number);
  }
  for (const n of codeJobs) if (n) out.add(n);
  return [...out].sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }));
}

// Every date from..to (inclusive), at most `max` days.
export function dateList(from, to, max = 62) {
  const out = [];
  if (!from || !to) return out;
  for (let d = from; d <= to && out.length < max; d = addDays(d, 1)) out.push(d);
  return out;
}

// ---------------------------------------------------------------------------
// Production Analysis
// prod: v_production rows; budgets: v_cost_code_progress rows (job_number, code, budget_qty, budget_hours)
// Expected = actual quantity at the budgeted hours per unit. Performance factor = expected ÷ actual hours.
// ---------------------------------------------------------------------------
export function productionSummary(prod = [], budgets = []) {
  const budget = new Map(budgets.map((b) => [`${b.job_number}|${b.code}`, b]));
  const m = new Map();
  for (const r of prod) {
    const k = `${r.job_number}|${r.code}`;
    if (!m.has(k)) {
      m.set(k, {
        id: k, job_number: r.job_number, job_name: r.job_name || '', code: r.code, description: r.description || '',
        unit: r.unit || '', actual_qty: 0, actual_hours: 0, equipment_hours: 0,
      });
    }
    const x = m.get(k);
    x.actual_qty += num(r.quantity);
    x.actual_hours += num(r.labor_hours);
    x.equipment_hours += num(r.equipment_hours);
    if (!x.unit && r.unit) x.unit = r.unit;
  }
  return [...m.values()].map((x) => {
    const b = budget.get(x.id);
    const bq = b?.budget_qty == null ? null : num(b.budget_qty);
    const bh = b?.budget_hours == null ? null : num(b.budget_hours);
    const completion = bq ? round((100 * x.actual_qty) / bq, 1) : null;
    const expected = bq && bh != null ? round((x.actual_qty * bh) / bq, 2) : null;
    const pf = expected != null && x.actual_hours > 0 ? round(expected / x.actual_hours, 2) : null;
    return { ...x, actual_qty: round(x.actual_qty, 3), actual_hours: round(x.actual_hours, 2), budget_qty: bq, budget_hours: bh, completion, expected, performance: pf };
  }).sort((a, b) => a.job_number.localeCompare(b.job_number) || String(a.code).localeCompare(String(b.code), undefined, { numeric: true }));
}

// Expected − Actual hours by job, only where there is a budget to compare with.
export function varianceByJob(summary = []) {
  const m = new Map();
  for (const r of summary) {
    if (r.expected == null) continue;
    if (!m.has(r.job_number)) m.set(r.job_number, { job_number: r.job_number, job_name: r.job_name, expected: 0, actual: 0 });
    const x = m.get(r.job_number);
    x.expected += r.expected;
    x.actual += r.actual_hours;
  }
  return [...m.values()].map((x) => ({ ...x, expected: round(x.expected, 2), actual: round(x.actual, 2), variance: round(x.expected - x.actual, 2) }));
}

export function round(v, places = 2) {
  const f = 10 ** places;
  return Math.round(Number(v) * f) / f;
}

// ---------------------------------------------------------------------------
// Weekly / Employee Hours / Equipment Hours: one row per person or unit, a column per day.
// ---------------------------------------------------------------------------
export function weeklyTable(rows = [], kind = 'employee', days = []) {
  const emp = kind === 'employee';
  const m = new Map();
  for (const r of rows) {
    if ((r.row_type || kind) !== kind) continue;
    const id = emp ? r.employee_id : r.equipment_id;
    if (!m.has(id)) {
      m.set(id, {
        id, no: emp ? r.employee_no : r.equipment_no, name: emp ? r.employee_name : r.equipment_description,
        cls: r.pay_class || '', days: {}, total: 0, jobs: new Set(),
      });
    }
    const t = m.get(id);
    t.days[r.work_date] = round((t.days[r.work_date] || 0) + num(r.hours), 2);
    t.total = round(t.total + num(r.hours), 2);
    if (r.job_number) t.jobs.add(r.job_number);
  }
  const out = [...m.values()].map((t) => ({ ...t, jobs: [...t.jobs].sort() }));
  for (const t of out) for (const d of days) if (!(d in t.days)) t.days[d] = 0;
  return out;
}

export function sortPeople(rows, by = 'name') {
  const key = by === 'code' ? (r) => String(r.no || '') : (r) => String(r.name || '');
  return [...rows].sort((a, b) => key(a).localeCompare(key(b), undefined, { numeric: true }));
}

// ---------------------------------------------------------------------------
// Signatures: one row per employee on a card, a column per question.
// include: 'signed' (every question answered) | 'unsigned' (something missing) | 'both'
// ---------------------------------------------------------------------------
export function signaturePivot(rows = [], include = 'both') {
  const qs = new Map();
  const people = new Map();
  for (const r of rows) {
    if (r.question_id && !qs.has(r.question_id)) qs.set(r.question_id, { id: r.question_id, prompt: r.prompt, sort: r.sort ?? 0 });
    const k = `${r.card_id}|${r.employee_id}`;
    if (!people.has(k)) {
      people.set(k, {
        id: k, card_id: r.card_id, work_date: r.work_date, job_number: r.job_number, job_name: r.job_name,
        foreman_name: r.foreman_name, employee_no: r.employee_no, employee_name: r.employee_name, answers: {}, notes: [],
      });
    }
    const p = people.get(k);
    if (r.question_id) p.answers[r.question_id] = r.answer || null;
    if (r.note) p.notes.push(r.note);
  }
  const questions = [...qs.values()].sort((a, b) => a.sort - b.sort);
  const list = [...people.values()].map((p) => ({ ...p, signed: questions.every((q) => p.answers[q.id]) }));
  const kept = include === 'signed' ? list.filter((p) => p.signed) : include === 'unsigned' ? list.filter((p) => !p.signed) : list;
  return { questions, rows: kept };
}

// ---------------------------------------------------------------------------
// Materials and Subs in one list.
// ---------------------------------------------------------------------------
export function mergeMatSubs(mats = [], subs = []) {
  return [
    ...mats.map((m) => ({
      ...m, id: `m-${m.id}`, type: 'Material', name: m.item, description: m.material_code || '', vendor: m.vendor || '',
      hours: null, workers: null,
    })),
    ...subs.map((s) => ({
      ...s, id: `s-${s.id}`, type: 'Subcontract', name: s.subcontractor, description: s.description || '', vendor: s.subcontractor || '',
      loads: null, received_installed: '',
    })),
  ].sort((a, b) => String(a.work_date).localeCompare(String(b.work_date)) || a.type.localeCompare(b.type));
}

// Distinct units of measure in a list; more than one means quantity totals mix units.
export const mixedUnits = (rows = []) => new Set(rows.map((r) => (r.unit || '').trim().toLowerCase()).filter(Boolean)).size > 1;

// A card changed after it went to payroll (a minute's grace for the send itself).
export function revisedSincePayroll(card) {
  if (!card?.sent_to_payroll_at || !card.updated_at) return false;
  return new Date(card.updated_at) - new Date(card.sent_to_payroll_at) > 60000;
}

// ---------------------------------------------------------------------------
// Cost Code Summary: job-to-date progress (v_cost_code_progress) with this period's quantity and hours.
// includeAll keeps cost codes with no time in the period (every code set up for the job).
// ---------------------------------------------------------------------------
export function costCodeSummary(progress = [], prod = [], includeAll = false, codes = []) {
  const period = new Map();
  for (const r of prod) {
    const k = `${r.job_number}|${r.code}`;
    const x = period.get(k) || { qty: 0, hours: 0, unit: r.unit, description: r.description, job_name: r.job_name };
    x.qty += num(r.quantity);
    x.hours += num(r.labor_hours);
    period.set(k, x);
  }
  const want = codes.map((c) => c.toLowerCase());
  const keep = (code) => !want.length || want.some((w) => String(code).toLowerCase().startsWith(w));
  const seen = new Set();
  const out = [];
  for (const p of progress) {
    const k = `${p.job_number}|${p.code}`;
    seen.add(k);
    const x = period.get(k);
    if (!keep(p.code) || (!includeAll && !x)) continue;
    out.push({ ...p, id: k, period_qty: x ? round(x.qty, 3) : 0, period_hours: x ? round(x.hours, 2) : 0 });
  }
  // Codes with time in the period that the progress view did not return.
  for (const [k, x] of period) {
    if (seen.has(k)) continue;
    const [job_number, code] = k.split('|');
    if (!keep(code)) continue;
    out.push({ id: k, job_number, code, description: x.description, unit: x.unit, has_budget: false, period_qty: round(x.qty, 3), period_hours: round(x.hours, 2) });
  }
  return out.sort((a, b) => a.job_number.localeCompare(b.job_number) || String(a.code).localeCompare(String(b.code), undefined, { numeric: true }));
}
