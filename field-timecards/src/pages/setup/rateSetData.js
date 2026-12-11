// Rate set pages (Setup › Employees / Equipment › Rates, D2–D7, E2–E5). Pure helpers, no database.
import Papa from 'papaparse';
import { jobSetupOf, jobSetupMap, JOB_SETUP_KEY } from './jobData.js';

export const GLOBAL_LABOR = 'GLOBAL';
export const GLOBAL_EQUIP = 'EQUIP';
export const BASE_DATE = '2000-01-01';
// rate_set_rate.shift (1-4, default 1): a blank rate on Shift 2-4 uses the Shift 1 rate.
export const SHIFTS = [1, 2, 3, 4];
export const SHIFT_BLANK_NOTE = 'Blank rates use the Shift 1 rate.';
export const GLOBAL_SHIFT_NOTE = 'The global rates are one rate for every shift. Use a named rate set for shift rates.';
export const shiftOf = (r) => Number(r?.shift) || 1;
export const shiftKey = (id, shift = 1) => `${id}|${Number(shift) || 1}`;
export const splitShiftKey = (k) => { const [id, s] = String(k).split('|'); return [id, Number(s) || 1]; };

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

// setups: { [job]: setup } from the job_setup table (loadJobSetups). Old callers that pass the
// settings object (with the job_setup blob) still work.
const asSetups = (x) => (x && typeof x === 'object' && x[JOB_SETUP_KEY] && typeof x[JOB_SETUP_KEY] === 'object' ? jobSetupMap([], x[JOB_SETUP_KEY]) : x || {});

// Jobs per equipment set: job_setup.equipment_rate_set (FB-JOBSET), by set id or name.
export function equipmentJobCounts(jobs = [], setups = {}, sets = []) {
  const all = asSetups(setups);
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
export function tmJobCounts(setups = {}, changeOrders = [], sheets = [], kind = 'labor') {
  const all = asSetups(setups);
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

// Rows to insert for a dated save: one per changed key, never touching older rows. A key is the
// pay class / equipment id, or "id|shift" (shiftKey) for Shift 2-4; e.shift also sets the shift.
// Labor rows carry rate, ot_rate, ot2_rate, fringe; equipment rows carry the Total rate and
// Ownership (Rate 2) / Operating (Rate 3).
export function datedRateRows({ setId, kind, edits = {}, date }) {
  const col = kind === 'equipment' ? 'equipment_id' : 'pay_class_id';
  return Object.entries(edits)
    .filter(([, e]) => numOrNull(e.rate) != null)
    .map(([key, e]) => {
      const [id, keyShift] = splitShiftKey(key);
      const base = {
        rate_set_id: setId, kind, pay_class_id: null, equipment_id: null, [col]: id, shift: Number(e.shift) || keyShift, effective_from: date,
        rate: numOrNull(e.rate), ot_rate: numOrNull(e.ot_rate), fringe: numOrNull(e.fringe),
      };
      return kind === 'equipment'
        ? { ...base, ownership_rate: numOrNull(e.own ?? e.ownership_rate), operating_rate: numOrNull(e.op ?? e.operating_rate) }
        : { ...base, ot2_rate: numOrNull(e.ot2_rate) };
    });
}

// Copy: every row of the viewed version under the new set, dated as they were.
export function copyRateRows(current = {}, newSetId) {
  return Object.values(current).map((r) => ({
    rate_set_id: newSetId, kind: r.kind, pay_class_id: r.pay_class_id || null, equipment_id: r.equipment_id || null,
    shift: shiftOf(r), effective_from: day(r.effective_from), rate: r.rate, ot_rate: r.ot_rate ?? null, ot2_rate: r.ot2_rate ?? null, fringe: r.fringe ?? null,
    ownership_rate: r.ownership_rate ?? null, operating_rate: r.operating_rate ?? null,
  }));
}

export const copyName = (name, taken = []) => {
  let n = `${name} COPY`;
  for (let i = 2; taken.includes(n); i += 1) n = `${name} COPY ${i}`;
  return n;
};

const norm = (s) => String(s ?? '').trim().toLowerCase();
const parse = (text) => Papa.parse(String(text || ''), { header: true, skipEmptyLines: true, transformHeader: (h) => norm(h).replace(/[^a-z0-9]+/g, '_') }).data;

// Import CSV pay_class,rate,ot_rate,fringe[,ot2_rate][,shift] → { edits: { [pay_class_id or id|shift]: {...} }, bad: [line] }.
export function parseLaborRateCsv(text, payClasses = []) {
  const edits = {}; const bad = [];
  parse(text).forEach((r, i) => {
    const pc = payClasses.find((p) => norm(p.code) === norm(r.pay_class ?? r.code));
    if (!pc || numOrNull(r.rate) == null) { bad.push(i + 2); return; }
    const sh = Number(r.shift) || 1;
    const row = { rate: numOrNull(r.rate), ot_rate: numOrNull(r.ot_rate), fringe: numOrNull(r.fringe) };
    if (r.ot2_rate != null && r.ot2_rate !== '') row.ot2_rate = numOrNull(r.ot2_rate);
    edits[sh > 1 && sh <= 4 ? shiftKey(pc.id, sh) : pc.id] = row;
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

// Ownership (Rate 2) + Operating (Rate 3) = Total when both are given (rate_set_rate.ownership_rate / operating_rate).
export function splitTotal(e = {}) {
  const own = numOrNull(e.own);
  const op = numOrNull(e.op);
  return own != null && op != null ? Math.round((own + op) * 100) / 100 : numOrNull(e.rate);
}

// A set rate below the global base wage (Minimum Base Rates tab, FB-MINBASE).
export const belowBase = (setRate, base) => numOrNull(setRate) != null && numOrNull(base) != null && Number(setRate) < Number(base);
