// Rate set pages (Setup › Employees / Equipment › Rates, D2–D7, E2–E5). Pure helpers, no database.
import Papa from 'papaparse';
import { jobSetupOf, JOB_SETUP_KEY } from './jobData.js';

export const GLOBAL_LABOR = 'GLOBAL';
export const GLOBAL_EQUIP = 'EQUIP';
export const BASE_DATE = '2000-01-01';
export const SHIFT_NOTE = 'Same as Shift 1 (shift rates are not stored yet)';
export const SHIFT4_TIP = 'Shift 4 rates need a database change; they are not stored yet.';

const day = (v) => (v ? String(v).slice(0, 10) : BASE_DATE);
export const usDate = (d) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || ''));
  return m ? `${m[2]}/${m[3]}/${m[1]}` : '';
};
const prevDay = (d) => {
  const t = new Date(`${d}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() - 1);
  return t.toISOString().slice(0, 10);
};
export const numOrNull = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));
export const fmtRate = (v) => (v == null || v === '' ? '' : Number(v).toFixed(2));

// The global row's code: the Setup Defaults name when it is free text (not another set's name), else GLOBAL / EQUIP.
export function globalCode(setting, sets = [], fallback = GLOBAL_LABOR) {
  const v = typeof setting === 'string' ? setting.trim() : '';
  if (!v || sets.some((s) => s.id === v || s.name === v)) return fallback;
  return v;
}

// Kinds of rates a set holds.
export function setKinds(rates = [], setId) {
  const k = new Set();
  for (const r of rates) if (r.rate_set_id === setId) k.add(r.kind);
  return k;
}
// Labor sets: any pay class rate, or no rates yet. Equipment sets: any equipment rate.
export const isLaborSet = (rates, id) => { const k = setKinds(rates, id); return k.has('pay_class') || k.size === 0; };
export const isEquipmentSet = (rates, id) => setKinds(rates, id).has('equipment');

const mmrJobs = (jobs = []) => [...new Set(jobs.filter((j) => j.on_monday_report !== false).map((j) => j.job_number))];

// Jobs per labor set (distinct rate_set_job job numbers) and the global row's count.
export function laborJobCounts(jobs = [], rsj = []) {
  const per = {};
  const any = new Set();
  for (const r of rsj) { (per[r.rate_set_id] ||= new Set()).add(r.job_number); any.add(r.job_number); }
  const global = mmrJobs(jobs).filter((j) => !any.has(j)).length;
  return { global, of: (id) => per[id]?.size || 0, jobsOf: (id) => [...(per[id] || [])].sort() };
}

// Jobs per equipment set: job_setup[job].equipment_rate_set (FB-JOBSET), by set id or name.
export function equipmentJobCounts(jobs = [], settings = {}, sets = []) {
  const all = settings?.[JOB_SETUP_KEY] || {};
  const per = {};
  const withSet = new Set();
  for (const job of Object.keys(all)) {
    const v = jobSetupOf(all, job).equipment_rate_set;
    const set = v && sets.find((s) => s.id === v || s.name === v);
    if (!set) continue;
    (per[set.id] ||= new Set()).add(job);
    withSet.add(job);
  }
  const global = mmrJobs(jobs).filter((j) => !withSet.has(j)).length;
  return { global, of: (id) => per[id]?.size || 0, jobsOf: (id) => [...(per[id] || [])].sort() };
}

// T&M sheet jobs: job_setup T&M sheets plus change orders priced with the sheet.
export function tmJobCounts(settings = {}, changeOrders = [], sheets = [], kind = 'labor') {
  const all = settings?.[JOB_SETUP_KEY] || {};
  const field = kind === 'equipment' ? 'tm_equipment_sheet' : 'tm_labor_sheet';
  const per = {};
  const add = (id, job) => { if (id && job) (per[id] ||= new Set()).add(job); };
  for (const job of Object.keys(all)) {
    const v = jobSetupOf(all, job)[field];
    const s = v && sheets.find((x) => x.id === v || x.name === v);
    if (s) add(s.id, job);
  }
  for (const co of changeOrders || []) add(co.tm_sheet_id, co.job_number);
  return (id) => per[id]?.size || 0;
}

// Distinct start dates, newest first, as the "VIEWING CURRENT RATES" options.
export function rateVersions(rows = [], dateKey = 'effective_from') {
  const dates = [...new Set(rows.map((r) => day(r[dateKey])))].sort().reverse();
  if (!dates.length) return [['current', 'Current']];
  return dates.map((d, i) => {
    const from = d === BASE_DATE ? 'Start' : usDate(d);
    if (i === 0) return ['current', `${from} - Current`];
    return [d, `${from} - ${usDate(prevDay(dates[i - 1]))}`];
  });
}

// Latest row per key dated on or before `asOf` ('current' = latest of all).
export function ratesAsOf(rows = [], keyOf, asOf = 'current', dateKey = 'effective_from') {
  const out = {};
  for (const r of rows) {
    const k = keyOf(r);
    if (!k) continue;
    const d = day(r[dateKey]);
    if (asOf !== 'current' && d > asOf) continue;
    if (!out[k] || d >= day(out[k][dateKey])) out[k] = r;
  }
  return out;
}

// Rows to insert for a dated save: one per changed key, never touching older rows.
export function datedRateRows({ setId, kind, edits = {}, date }) {
  const col = kind === 'equipment' ? 'equipment_id' : 'pay_class_id';
  return Object.entries(edits)
    .filter(([, e]) => numOrNull(e.rate) != null)
    .map(([id, e]) => ({
      rate_set_id: setId, kind, pay_class_id: null, equipment_id: null, [col]: id, effective_from: date,
      rate: numOrNull(e.rate), ot_rate: numOrNull(e.ot_rate), fringe: numOrNull(e.fringe),
    }));
}

// Copy: every row of the viewed version under the new set, dated as they were.
export function copyRateRows(current = {}, newSetId) {
  return Object.values(current).map((r) => ({
    rate_set_id: newSetId, kind: r.kind, pay_class_id: r.pay_class_id || null, equipment_id: r.equipment_id || null,
    effective_from: day(r.effective_from), rate: r.rate, ot_rate: r.ot_rate ?? null, fringe: r.fringe ?? null,
  }));
}

export const copyName = (name, taken = []) => {
  let n = `${name} COPY`;
  for (let i = 2; taken.includes(n); i += 1) n = `${name} COPY ${i}`;
  return n;
};

const norm = (s) => String(s ?? '').trim().toLowerCase();
const parse = (text) => Papa.parse(String(text || ''), { header: true, skipEmptyLines: true, transformHeader: (h) => norm(h).replace(/[^a-z0-9]+/g, '_') }).data;

// Import CSV pay_class,rate,ot_rate,fringe → { edits: { [pay_class_id]: {...} }, bad: [line] }.
export function parseLaborRateCsv(text, payClasses = []) {
  const edits = {}; const bad = [];
  parse(text).forEach((r, i) => {
    const pc = payClasses.find((p) => norm(p.code) === norm(r.pay_class ?? r.code));
    if (!pc || numOrNull(r.rate) == null) { bad.push(i + 2); return; }
    edits[pc.id] = { rate: numOrNull(r.rate), ot_rate: numOrNull(r.ot_rate), fringe: numOrNull(r.fringe) };
  });
  return { edits, bad };
}

// Import CSV equipment_no,total[,ownership,operating] → edits by equipment id (E5).
export function parseEquipmentRateCsv(text, equipment = []) {
  const edits = {}; const bad = [];
  parse(text).forEach((r, i) => {
    const q = equipment.find((e) => norm(e.equipment_no) === norm(r.equipment_no ?? r.code));
    const own = numOrNull(r.ownership ?? r.own);
    const op = numOrNull(r.operating ?? r.op);
    const total = numOrNull(r.total ?? r.rate) ?? (own != null && op != null ? own + op : null);
    if (!q || total == null) { bad.push(i + 2); return; }
    edits[q.id] = { rate: total, own, op };
  });
  return { edits, bad };
}

// Ownership + Operating = Total when both are given (FB-EQRATE).
export function splitTotal(e = {}) {
  const own = numOrNull(e.own);
  const op = numOrNull(e.op);
  return own != null && op != null ? Math.round((own + op) * 100) / 100 : numOrNull(e.rate);
}

// A set rate below the global base wage (Minimum Base Rates tab, FB-MINBASE).
export const belowBase = (setRate, base) => numOrNull(setRate) != null && numOrNull(base) != null && Number(setRate) < Number(base);
