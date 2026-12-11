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
// keys: which fields hold expected and actual (the Analyzing measure uses m_expected / m_actual).
export function varianceByJob(summary = [], { expected: ek = 'expected', actual: ak = 'actual_hours' } = {}) {
  const m = new Map();
  for (const r of summary) {
    if (r[ek] == null) continue;
    if (!m.has(r.job_number)) m.set(r.job_number, { job_number: r.job_number, job_name: r.job_name, expected: 0, actual: 0 });
    const x = m.get(r.job_number);
    x.expected += num(r[ek]);
    x.actual += num(r[ak]);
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

// ---------------------------------------------------------------------------
// FB-1: cost expectations. TACCon stores budget quantity and budget hours per cost code but no
// budget cost, so a dollar budget is derived from what the code has cost so far:
//   rate$ = job-to-date cost ÷ job-to-date labor hours on that code
//   Budgeted cost = budget hours × rate$
//   Expected hours = actual quantity × budget hours per unit; Expected cost = expected hours × rate$
// Without a budget or a rate the figures are 0.
// ---------------------------------------------------------------------------
export const COST_NOTE = 'Derived from budget hours × actual cost per hour (no budget cost stored)';
export const COST_TYPES = ['labor', 'equipment', 'material', 'sub'];

// v_cost_detail rows -> Map 'job|code' (or per `keyOf`) -> { labor, equipment, material, sub, total, laborHours, equipmentHours }.
// Quantity lines carry no cost and are skipped.
export function costByCode(rows = [], keyOf = (r) => `${r.job_number}|${r.cost_code}`) {
  const m = new Map();
  for (const r of rows) {
    if (!COST_TYPES.includes(r.line_type)) continue;
    const k = keyOf(r);
    const x = m.get(k) || { labor: 0, equipment: 0, material: 0, sub: 0, total: 0, laborHours: 0, equipmentHours: 0 };
    const c = num(r.cost);
    x[r.line_type] += c;
    x.total += c;
    if (r.line_type === 'labor') x.laborHours += num(r.hours);
    if (r.line_type === 'equipment') x.equipmentHours += num(r.hours);
    m.set(k, x);
  }
  for (const x of m.values()) for (const k of Object.keys(x)) x[k] = round(x[k], 2);
  return m;
}

/*
 * One cost code's expectations. Inputs (any may be missing):
 *   budget_qty, budget_hours: the setup budget; actual_qty: quantity in the period;
 *   jtd_cost: job-to-date cost (the measure's cost: all, labor, equipment…);
 *   jtd_hours: job-to-date labor hours on the code.
 */
export function costExpectations({ budget_qty, budget_hours, actual_qty = 0, jtd_cost = 0, jtd_hours = 0 } = {}) {
  const bq = num(budget_qty);
  const bh = num(budget_hours);
  const rate$ = num(jtd_hours) > 0 ? num(jtd_cost) / num(jtd_hours) : 0;
  const expectedHours = bq > 0 && bh > 0 ? (num(actual_qty) * bh) / bq : 0;
  return {
    rate: round(rate$, 4),
    budgetHours: round(bh, 2),
    expectedHours: round(expectedHours, 2),
    budgetCost: round(bh * rate$, 2),
    expectedCost: round(expectedHours * rate$, 2),
  };
}

/*
 * B1 Production Analysis measures. summary: productionSummary() rows (actual_qty, actual_hours,
 * equipment_hours, expected, budget_qty, budget_hours). ctx:
 *   range: costByCode() of the period's v_cost_detail rows (actual cost, office only)
 *   jtd:   costByCode() of the job-to-date v_cost_detail rows (rate$)
 *   jtdHours: Map 'job|code' -> job-to-date labor hours (v_cost_code_progress.hours_to_date)
 *   jtdEquip: Map 'job|code' -> { qty, equipmentHours } job to date (Equipment Hours rate)
 * Returns rows with m_expected, m_actual and m_variance (Expected − Actual) for the measure.
 */
export const MEASURES = [
  ['labor_hours', 'Labor Hours', 'hours'],
  ['total_cost', 'Total Cost', 'money'],
  ['labor_cost', 'Labor Cost', 'money'],
  ['equipment_cost', 'Equipment Cost', 'money'],
  ['labor_equipment_cost', 'Labor & Equipment Cost', 'money'],
  ['equipment_hours', 'Equipment Hours', 'hours'],
];
export const measureKind = (m) => (MEASURES.find(([k]) => k === m) || [])[2] || 'hours';
export const measureLabel = (m) => (MEASURES.find(([k]) => k === m) || [])[1] || 'Labor Hours';
const costOf = (x, measure) => {
  if (!x) return 0;
  if (measure === 'labor_cost') return x.labor;
  if (measure === 'equipment_cost') return x.equipment;
  if (measure === 'labor_equipment_cost') return x.labor + x.equipment;
  return x.total;
};

export function productionMeasure(summary = [], measure = 'labor_hours', ctx = {}) {
  return summary.map((r) => {
    const k = `${r.job_number}|${r.code}`;
    let expected = null;
    let actual = 0;
    if (measure === 'labor_hours') {
      expected = r.expected;
      actual = num(r.actual_hours);
    } else if (measure === 'equipment_hours') {
      const j = ctx.jtdEquip?.get(k);
      expected = j && num(j.qty) > 0 ? round((num(r.actual_qty) * num(j.equipmentHours)) / num(j.qty), 2) : null;
      actual = num(r.equipment_hours);
    } else {
      const e = costExpectations({
        budget_qty: r.budget_qty, budget_hours: r.budget_hours, actual_qty: r.actual_qty,
        jtd_cost: costOf(ctx.jtd?.get(k), measure), jtd_hours: ctx.jtdHours?.get(k),
      });
      expected = r.expected == null ? null : e.expectedCost;
      actual = costOf(ctx.range?.get(k), measure);
    }
    actual = round(actual, 2);
    return { ...r, m_expected: expected, m_actual: actual, m_variance: expected == null ? null : round(expected - actual, 2) };
  });
}

// ---------------------------------------------------------------------------
// FB-F: revisions from field.audit_log. A revision is a card sent back to draft after it was
// submitted, approved or sent to payroll (Revise / reopen). Status can arrive as before.status
// or as a flattened before_status (a slim select of before->>status).
// ---------------------------------------------------------------------------
const REVISABLE = new Set(['submitted', 'approved', 'sent_to_payroll']);
const statusOf = (r, side) => r?.[`${side}_status`] ?? r?.[side]?.status ?? null;
export const isReviseEvent = (r) => REVISABLE.has(statusOf(r, 'before')) && statusOf(r, 'after') === 'draft';

export function revisionCount(logRows = []) {
  return logRows.filter(isReviseEvent).length;
}

// Per card: { revisions, lastAt, lastBy, revisedAfterPayroll } from audit rows (any table).
export function cardRevisions(logRows = [], cards = []) {
  const out = new Map();
  const sent = new Map(cards.map((c) => [c.id, c.sent_to_payroll_at]));
  for (const r of logRows) {
    if (!r?.card_id) continue;
    const x = out.get(r.card_id) || { revisions: 0, lastAt: null, lastBy: null, revisedAfterPayroll: false };
    if (isReviseEvent(r)) {
      x.revisions += 1;
      const s = sent.get(r.card_id);
      if (s && new Date(r.at) > new Date(s)) x.revisedAfterPayroll = true;
    }
    if (!x.lastAt || new Date(r.at) > new Date(x.lastAt)) { x.lastAt = r.at; x.lastBy = r.actor; }
    out.set(r.card_id, x);
  }
  return out;
}

// ---------------------------------------------------------------------------
// End-Of-Job Review (B11–B15)
// ---------------------------------------------------------------------------
export const EOJ_TYPES = ['Labor', 'Equipment', 'Material', 'Supplies', 'Subcontracts', 'Misc/Custom'];

// A v_cost_detail line's cost type. costType: the material's cost_type (Supplies when it starts "suppl").
export function eojType(lineType, costType = '') {
  if (lineType === 'labor') return 'Labor';
  if (lineType === 'equipment') return 'Equipment';
  if (lineType === 'material') return /^suppl/i.test(String(costType || '').trim()) ? 'Supplies' : 'Material';
  if (lineType === 'sub') return 'Subcontracts';
  return 'Misc/Custom';
}

// Actual cost by type. matTypes: Map card_material id -> cost_type (v_cost_detail.source_id).
export function eojActuals(costRows = [], matTypes = new Map()) {
  const out = Object.fromEntries(EOJ_TYPES.map((t) => [t, 0]));
  for (const r of costRows) {
    if (r.line_type === 'quantity') continue;
    out[eojType(r.line_type, matTypes.get(r.source_id))] += num(r.cost);
  }
  for (const t of EOJ_TYPES) out[t] = round(out[t], 2);
  return out;
}

/*
 * FB-EOJ: estimated cost by type, as no HeavyBid estimate is connected.
 * source 'setup': Labor = Σ budget hours × job-to-date labor $ per labor hour; Equipment =
 *   Σ budget hours × job-to-date equipment $ per labor hour; the other types $0.
 * source 'mmr': the latest MMR phases whose unit is $; a phase's type comes from its name
 *   (labor, equip, suppl, mat, sub), anything else is Misc/Custom. Other units count $0.
 * jtd: { labor, equipment, laborHours } job to date.
 */
export function eojEstimates({ source = 'setup', progress = [], phases = [], jtd = {} } = {}) {
  const out = Object.fromEntries(EOJ_TYPES.map((t) => [t, 0]));
  if (source === 'mmr') {
    for (const p of phases) {
      if (!/^\s*\$\s*$/.test(String(p.unit || ''))) continue;
      const n = String(p.phase || '').toLowerCase();
      const t = /labor/.test(n) ? 'Labor' : /equip/.test(n) ? 'Equipment' : /suppl/.test(n) ? 'Supplies' : /mat/.test(n) ? 'Material' : /sub/.test(n) ? 'Subcontracts' : 'Misc/Custom';
      out[t] += num(p.budget);
    }
  } else {
    const hrs = progress.reduce((s, p) => s + num(p.budget_hours), 0);
    const lh = num(jtd.laborHours);
    out.Labor = lh > 0 ? (hrs * num(jtd.labor)) / lh : 0;
    out.Equipment = lh > 0 ? (hrs * num(jtd.equipment)) / lh : 0;
  }
  for (const t of EOJ_TYPES) out[t] = round(out[t], 2);
  return out;
}

// Totals table rows (B13): one per type plus Total; variance = Estimated − Actual.
export function eojTotals(est = {}, act = {}, types = EOJ_TYPES) {
  const rows = types.map((t) => ({ id: t, type: t, estimated: round(num(est[t]), 2), actual: round(num(act[t]), 2) }));
  const total = { id: 'Total', type: 'Total', estimated: round(rows.reduce((s, r) => s + r.estimated, 0), 2), actual: round(rows.reduce((s, r) => s + r.actual, 0), 2), total: true };
  return [...rows, total].map((r) => ({ ...r, variance: round(r.estimated - r.actual, 2) }));
}

// The code an MMR phase names: its first token ("572100 Asphalt" -> "572100").
const phaseCode = (phase) => String(phase || '').trim().split(/[\s:–-]+/)[0] || '';

/*
 * B15 Activities Without Matching Cost Codes:
 *   (a) MMR phases whose code matches no cost code on the job (either is a prefix of the other);
 *   (b) cost codes with actual cost or hours but no budget.
 * progress: v_cost_code_progress rows; actualByCode: Map code -> { cost, hours }.
 */
export function unmatchedActivities(phases = [], progress = [], actualByCode = new Map()) {
  const codes = progress.map((p) => String(p.code));
  const out = [];
  for (const p of phases) {
    const pc = phaseCode(p.phase);
    const hit = pc && codes.some((c) => c.startsWith(pc) || pc.startsWith(c));
    if (!hit) out.push({ id: `mmr:${p.phase}`, source: 'MMR phase', code: p.phase, description: '', unit: p.unit || '', budget: p.budget == null ? null : num(p.budget), actual: p.used == null ? null : num(p.used) });
  }
  for (const p of progress) {
    if (p.has_budget !== false) continue;
    const a = actualByCode.get(String(p.code)) || {};
    const actual = num(a.cost) || num(a.hours) || num(p.hours_to_date);
    if (!actual) continue;
    out.push({ id: `code:${p.code}`, source: 'Cost code with no budget', code: p.code, description: p.description || '', unit: p.unit || '', budget: null, actual: round(actual, 2), money: num(a.cost) > 0 });
  }
  return out;
}

// ---------------------------------------------------------------------------
// F6: one audit_log row as the change people read. names: { card_hours id -> "for X on Y" }.
// ---------------------------------------------------------------------------
const SKIP_KEYS = new Set(['updated_at', 'created_at', 'id', 'card_id', 'sort']);
const showVal = (v) => (v == null || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));
export function changeText(r, names = {}) {
  const b = r.before || {};
  const a = r.after || {};
  if (r.table_name === 'time_card' && r.action === 'update' && b.status !== a.status) {
    return `Status: ${showVal(b.status)} → ${showVal(a.status)}`;
  }
  if (r.table_name === 'card_hours') {
    const who = names[r.row_id] ? ` ${names[r.row_id]}` : '';
    if (r.action === 'update') return `Hours ${showVal(b.hours)} → ${showVal(a.hours)}${who}`;
    if (r.action === 'insert') return `Hours added: ${showVal(a.hours)}${who}`;
    return `Hours removed: ${showVal(b.hours)}${who}`;
  }
  const label = String(r.table_name || '').replace(/^card_/, '').replace(/_/g, ' ');
  if (r.action === 'insert') return `Added ${label}${a.code || a.item || a.name ? `: ${a.code || a.item || a.name}` : ''}`;
  if (r.action === 'delete') return `Removed ${label}${b.code || b.item || b.name ? `: ${b.code || b.item || b.name}` : ''}`;
  const keys = Object.keys(a).filter((k) => !SKIP_KEYS.has(k) && JSON.stringify(a[k]) !== JSON.stringify(b[k]));
  return keys.length ? keys.map((k) => `${k.replace(/_/g, ' ')}: ${showVal(b[k])} → ${showVal(a[k])}`).join('; ') : `Changed ${label}`;
}

// ===========================================================================
// Pass 3: Daily, Weekly, Detail, Signatures and Materials/Subs (Sections D, E, G)
// ===========================================================================

// ---------------------------------------------------------------------------
// D1: Daily Report options. Keys stored in the filter value's `options` list.
// Version 2 split "Diary + Pictures" into Diary and Pictures; an older list (no optionsV)
// that has Diary also gets Pictures, so saved filters keep showing pictures.
// ---------------------------------------------------------------------------
export const DAILY_OPTION_KEYS = ['accounting', 'diary', 'pictures', 'timecard', 'notes', 'matl', 'signatures', 'schedules', 'equipment', 'costs', 'expected'];
export const DAILY_DEFAULTS = ['diary', 'pictures', 'timecard', 'notes', 'matl', 'schedules', 'equipment'];
export const IMAGE_SIZES = [['thumbnail', 'Thumbnail'], ['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']];
export function dailyOptions(v = {}) {
  let list = Array.isArray(v.options) ? [...v.options] : [...DAILY_DEFAULTS];
  if (!v.optionsV && list.includes('diary') && !list.includes('pictures')) list.push('pictures');
  // Pictures need Diary.
  if (!list.includes('diary')) list = list.filter((k) => k !== 'pictures');
  return list.filter((k) => DAILY_OPTION_KEYS.includes(k));
}

// D4: the Daily Report prints one block per job per day; cards keep their order inside it.
export function dailyJobBlocks(fulls = []) {
  const m = new Map();
  for (const f of fulls) {
    const c = f.card || {};
    const k = `${c.work_date}|${c.job_number}`;
    if (!m.has(k)) m.set(k, { id: k, work_date: c.work_date, job_number: c.job_number, job_name: c.job_name || '', fulls: [] });
    m.get(k).fulls.push(f);
  }
  return [...m.values()].sort((a, b) => String(a.work_date).localeCompare(String(b.work_date))
    || String(a.job_number).localeCompare(String(b.job_number), undefined, { numeric: true }));
}
// "Daily Report - JOHN PREECE REC CENTER (125428)" and "Date: 12/10/2026".
export const dailyTitle = (b) => `Daily Report - ${String(b.job_name || '').toUpperCase()} (${b.job_number})`.replace(' -  (', ' - (');
export function mdyDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  return m ? `${Number(m[2])}/${Number(m[3])}/${m[1]}` : '';
}

/*
 * D8: a card's Materials, Subcontract Items and Expenses as HeavyJob's two tables.
 *   received:  { code, description, unit, quantity }      (card_material received or blank, and subs)
 *   installed: { costCode, costDescription, code, description, unit, quantity } (installed)
 * materials: Map/object material_id -> { code, description }. MSE Code = the material's code,
 * else the line's item; a sub's MSE Code is the sub's name.
 */
export function dailyMse({ mats = [], subs = [], cols = [] } = {}, materials = {}) {
  const mat = (id) => (materials instanceof Map ? materials.get(id) : materials[id]) || null;
  const col = new Map(cols.map((c) => [c.id, c]));
  const received = [];
  const installed = [];
  for (const m of mats) {
    const ref = mat(m.material_id);
    const line = { id: m.id, code: ref?.code || m.item || '', description: ref?.description || m.item || '', unit: m.unit || '', quantity: num(m.quantity) };
    if (String(m.received_installed || '').toLowerCase() === 'installed') {
      const c = col.get(m.card_cost_code_id) || {};
      installed.push({ ...line, costCode: c.code || '', costDescription: c.description || '' });
    } else received.push(line);
  }
  for (const s of subs) {
    received.push({ id: s.id, code: s.sub_name || s.subcontractor || '', description: s.description || '', unit: s.unit || '', quantity: num(s.quantity) });
  }
  return { received, installed };
}

// D3: expected labor hours for a quantity at the cost code's budget hours per unit.
export function expectedHoursFor(qty, budget = {}) {
  const bq = num(budget.budget_qty);
  const bh = num(budget.budget_hours);
  if (!bq || !bh) return 0;
  return round(num(qty) * (bh / bq), 2);
}

// ---------------------------------------------------------------------------
// E4, E6: hour buckets. paid: Set or object of hour codes that are paid (hour_code.paid).
//   Entered  = hours on job cost codes
//   Non-Work = hours on unpaid hour codes
//   Paid     = Entered + paid hour-code hours
//   All      = Entered + every hour-code hour
// ---------------------------------------------------------------------------
const isPaid = (paid, code) => (paid instanceof Set ? paid.has(code) : paid instanceof Map ? Boolean(paid.get(code)) : Boolean(paid?.[code]));
export function weeklyHourBuckets(rows = [], paid = new Set()) {
  let entered = 0;
  let paidHc = 0;
  let unpaidHc = 0;
  for (const r of rows) {
    const h = num(r.hours);
    if (!r.is_hour_code) entered += h;
    else if (isPaid(paid, r.cost_code)) paidHc += h;
    else unpaidHc += h;
  }
  return {
    entered: round(entered, 2), nonWork: round(unpaidHc, 2),
    paid: round(entered + paidHc, 2), all: round(entered + paidHc + unpaidHc, 2),
  };
}

/*
 * E1, E4: the printable Weekly Time Card Report, one row per employee or unit.
 * Each day: { hours (job cost codes), codes: { E0: 10 } (hour-code hours) }.
 * weekSum = job hours; combined = weekSum + paid hour-code hours (FB-E: no overtime split).
 * includeHourCodes false leaves hour-code rows out altogether. Rows dated outside `days` are skipped.
 */
export function weeklySheet(rows = [], kind = 'employee', days = [], { paid = new Set(), includeHourCodes = true } = {}) {
  const emp = kind === 'employee';
  const m = new Map();
  const inRange = days.length ? new Set(days) : null;
  for (const r of rows) {
    if ((r.row_type || kind) !== kind) continue;
    if (r.is_hour_code && !includeHourCodes) continue;
    if (inRange && !inRange.has(r.work_date)) continue;
    const id = emp ? r.employee_id : r.equipment_id;
    if (!m.has(id)) {
      m.set(id, {
        id, no: emp ? r.employee_no : r.equipment_no, name: emp ? r.employee_name : r.equipment_description,
        days: Object.fromEntries(days.map((d) => [d, { hours: 0, codes: {} }])), weekSum: 0, combined: 0,
      });
    }
    const t = m.get(id);
    const day = t.days[r.work_date] || (t.days[r.work_date] = { hours: 0, codes: {} });
    const h = num(r.hours);
    if (r.is_hour_code) {
      day.codes[r.cost_code] = round((day.codes[r.cost_code] || 0) + h, 2);
      if (isPaid(paid, r.cost_code)) t.combined = round(t.combined + h, 2);
    } else {
      day.hours = round(day.hours + h, 2);
      t.weekSum = round(t.weekSum + h, 2);
      t.combined = round(t.combined + h, 2);
    }
  }
  return [...m.values()];
}
// The Total row of a weekly sheet (linked equipment rows are not counted twice).
export function weeklySheetTotal(list = [], days = []) {
  const own = list.filter((r) => !r.linkedTo);
  const out = { id: 'total', total: true, days: {}, weekSum: 0, combined: 0 };
  for (const d of days) {
    const codes = {};
    let hours = 0;
    for (const r of own) {
      const x = r.days[d] || {};
      hours += num(x.hours);
      for (const [c, h] of Object.entries(x.codes || {})) codes[c] = round((codes[c] || 0) + h, 2);
    }
    out.days[d] = { hours: round(hours, 2), codes };
  }
  out.weekSum = round(own.reduce((s, r) => s + num(r.weekSum), 0), 2);
  out.combined = round(own.reduce((s, r) => s + num(r.combined), 0), 2);
  return out;
}
// "LAST, FIRST (07345)" or "First Last (07345)" (E3 Display name by).
export function personLabel(name, no, by = 'last') {
  const s = String(name || '').trim();
  const [last, first] = s.includes(',') ? s.split(',').map((x) => x.trim()) : [s, ''];
  const shown = by === 'first' ? `${first} ${last}`.trim() : (first ? `${last}, ${first}` : last).toUpperCase();
  return no ? `${shown} (${no})` : shown;
}

/*
 * FB-E2: an Accounting Code for an employee or unit: its external_id when it has one (the
 * payroll / accounting system's key), else the employee number without leading zeros, or the
 * digits of the equipment number.
 */
export function accountingCode(kind, rec = {}) {
  if (rec.external_id) return String(rec.external_id);
  if (kind === 'employee') return String(rec.employee_no || '').replace(/^0+(?=\d)/, '');
  return String(rec.equipment_no || '').replace(/\D+/g, '');
}

/*
 * E5, E8: the Weekly Employee / Equipment Hours grid. One row per
 *   employee × foreman × job × cost code × pay class (employees)
 *   equipment × foreman × job × cost code (equipment).
 * rows: v_hours_detail rows. ctx: { paid, foremanCode: Map card_id -> code, costed: Set of hours
 * ids with a rate (equipment Total Costed) }. Each row: days { d: hours }, dayCard { d: card_id },
 * and the buckets (employees) or entered / costed (equipment).
 */
export function weeklyHoursGrid(rows = [], kind = 'employee', days = [], { paid = new Set(), foremanCode = new Map(), costed = null } = {}) {
  const emp = kind === 'employee';
  const m = new Map();
  for (const r of rows) {
    if ((r.row_type || kind) !== kind) continue;
    const who = emp ? r.employee_id : r.equipment_id;
    const fcode = foremanCode.get?.(r.card_id) || '';
    const k = [who, fcode || r.foreman_name, r.job_number, r.cost_code, emp ? r.pay_class || '' : ''].join('|');
    if (!m.has(k)) {
      m.set(k, {
        id: k, who, no: emp ? r.employee_no : r.equipment_no, name: emp ? r.employee_name : r.equipment_description,
        foreman_code: fcode, foreman_name: r.foreman_name || '', job_number: r.job_number, job_name: r.job_name || '',
        cost_code: r.cost_code, cost_code_description: r.cost_code_description || '', is_hour_code: Boolean(r.is_hour_code),
        pay_class: emp ? r.pay_class || '' : '', days: Object.fromEntries(days.map((d) => [d, 0])), dayCard: {}, lines: [], costed: 0,
      });
    }
    const t = m.get(k);
    t.days[r.work_date] = round((t.days[r.work_date] || 0) + num(r.hours), 2);
    if (!t.dayCard[r.work_date]) t.dayCard[r.work_date] = r.card_id;
    t.lines.push(r);
    if (costed && costed.has(r.id)) t.costed = round(t.costed + num(r.hours), 2);
  }
  return [...m.values()].map(({ lines, ...t }) => {
    const b = weeklyHourBuckets(lines, paid);
    return emp ? { ...t, ...b } : { ...t, entered: b.all, costed: costed ? t.costed : b.all };
  });
}

/*
 * FB-G7: a card employee's hours as they stood at time `at`, from the current card_hours rows and
 * the audit_log rows for them. current: Map hours id -> hours; log: audit rows (table card_hours)
 * for that card employee. Changes after `at` are undone, newest first.
 */
export function hoursAsOf(current = new Map(), log = [], at) {
  const m = new Map(current);
  if (!at) return round([...m.values()].reduce((s, h) => s + num(h), 0), 2);
  const when = new Date(at).getTime();
  const later = log.filter((r) => new Date(r.at).getTime() > when).sort((a, b) => new Date(b.at) - new Date(a.at));
  for (const r of later) {
    const id = r.row_id || r.after?.id || r.before?.id;
    if (r.action === 'insert') m.delete(id);
    else if (r.before) m.set(id, num(r.before.hours));
  }
  return round([...m.values()].reduce((s, h) => s + num(h), 0), 2);
}

/*
 * G6: Signatures by employee and day. rows: v_signoff_detail rows. hours: Map
 * 'employee_id|work_date' -> { sign (hours at sign-off, null when not signed), card (current) }.
 * Answers for one question across the day's cards: No wins, else the first answer given.
 */
export function signaturesByEmployeeDay(rows = [], include = 'both', hours = new Map()) {
  const qs = new Map();
  const people = new Map();
  for (const r of rows) {
    if (r.question_id && !qs.has(r.question_id)) qs.set(r.question_id, { id: r.question_id, prompt: r.prompt, sort: r.sort ?? 0 });
    const k = `${r.employee_id}|${r.work_date}`;
    if (!people.has(k)) {
      people.set(k, {
        id: k, card_id: r.card_id, card_ids: [], work_date: r.work_date, employee_id: r.employee_id, employee_no: r.employee_no,
        employee_name: r.employee_name, foreman_name: r.foreman_name, jobs: [], answers: {}, notes: [], answered: false,
      });
    }
    const p = people.get(k);
    if (!p.card_ids.includes(r.card_id)) p.card_ids.push(r.card_id);
    if (r.job_number && !p.jobs.some((j) => j.job_number === r.job_number)) p.jobs.push({ job_number: r.job_number, job_name: r.job_name || '' });
    if (r.question_id && r.answer) {
      const cur = p.answers[r.question_id];
      p.answers[r.question_id] = cur === 'no' || r.answer === 'no' ? 'no' : cur || r.answer;
      p.answered = true;
    } else if (r.question_id && !(r.question_id in p.answers)) p.answers[r.question_id] = null;
    if (r.note) p.notes.push(r.note);
  }
  const questions = [...qs.values()].sort((a, b) => a.sort - b.sort);
  const list = [...people.values()].map((p) => {
    const h = hours.get(p.id) || {};
    const sign = h.sign == null ? null : round(h.sign, 2);
    const card = h.card == null ? null : round(h.card, 2);
    return {
      ...p, signed: questions.length > 0 && questions.every((q) => p.answers[q.id]),
      sign_hours: sign, card_hours: card, match: sign != null && card != null && Math.abs(sign - card) <= 0.01,
    };
  });
  const kept = include === 'signed' ? list.filter((p) => p.signed) : include === 'unsigned' ? list.filter((p) => !p.signed) : list;
  return { questions, rows: kept };
}

/*
 * G11: Materials and Subs as HeavyJob lists them: Received or Installed quantity (blank
 * received_installed counts as Received), the Matl-Sub-Expense resource and the cost type.
 */
export const isMaterialType = (t) => !t || /^materials?$/i.test(String(t).trim());
export function splitMatSubs(mats = [], subs = []) {
  return [
    ...mats.map((m) => {
      const inst = String(m.received_installed || '').toLowerCase() === 'installed';
      return {
        ...m, id: `m-${m.id}`, type: 'Material', cost_type: isMaterialType(m.cost_type) ? 'Material' : m.cost_type,
        resource_code: m.material_code || m.item || '', resource_description: m.item || '',
        received: inst ? null : num(m.quantity), installed: inst ? num(m.quantity) : null, workers: null, hours: null,
      };
    }),
    ...subs.map((s) => ({
      ...s, id: `s-${s.id}`, type: 'Subcontract', cost_type: 'Subcontract', vendor: s.subcontractor || '',
      resource_code: s.subcontractor || '', resource_description: s.description || '',
      received: num(s.quantity), installed: null, loads: null,
    })),
  ];
}

/*
 * G3: does an hour code count toward a total? flag: labor_cost | total_hours | approvals |
 * overtime | productivity. Uses hour_code.affects_<flag> when the database has the flags,
 * else today's rule (paid codes count).
 */
export function hourCodeCounts(code, flag = 'total_hours') {
  if (!code || typeof code !== 'object') return false;
  const k = `affects_${flag}`;
  if (k in code && code[k] != null) return Boolean(code[k]);
  return Boolean(code.paid);
}
