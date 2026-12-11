// Job List / Job detail per-job setup (FB-JOB, FB-JOBSET): the field.job_setup table, one row
// per job_number (office writes, members read). Pure helpers plus the small read / write calls.
import { db } from '../../lib/supabase.js';

export const GLOBAL_RATES = 'Global rates';
// The old shared setting (one JSON blob for every job). Still read as a fallback for jobs that
// have no job_setup row yet; never written any more.
export const JOB_SETUP_KEY = 'job_setup';
export const JOB_SETUP_TABLE = 'job_setup';
export const JOB_VIEW_KEY = 'taccon.setup.jobList.view';

// field.job_setup columns the app edits. Labor stays in rate_set_job.
export const JOB_SETUP_FIELDS = ['equipment_rate_set', 'tm_labor_sheet', 'tm_equipment_sheet', 'markup_sheet', 'premium_factor', 'warning_template', 'heavybid_code', 'notes'];
export const JOB_ADDRESS_FIELDS = ['address1', 'address2', 'city', 'state', 'zip'];
export const EMPTY_JOB_SETUP = {
  equipment_rate_set: '', tm_labor_sheet: '', tm_equipment_sheet: '', markup_sheet: '',
  premium_factor: 1, warning_template: '', heavybid_code: '', notes: '',
  address1: '', address2: '', city: '', state: '', zip: '', extra: {},
};

// all: { [job]: setup } (from jobSetupMap / loadJobSetups). Unknown job -> the empty setup.
export function jobSetupOf(all, job) {
  const v = all && typeof all === 'object' ? all[job] : null;
  return { ...EMPTY_JOB_SETUP, ...(v && typeof v === 'object' ? v : {}) };
}

// A job_setup row -> the app's setup object (nulls read as '').
export function rowToSetup(row = {}) {
  const out = { ...EMPTY_JOB_SETUP };
  for (const k of [...JOB_SETUP_FIELDS, ...JOB_ADDRESS_FIELDS]) {
    if (row[k] != null) out[k] = k === 'premium_factor' ? Number(row[k]) : row[k];
  }
  out.extra = row.extra && typeof row.extra === 'object' ? row.extra : {};
  return out;
}

// The app's setup object -> a job_setup row (only real columns; blanks saved as null).
export function setupToRow(job, entry = {}, email) {
  const row = { job_number: job };
  for (const k of [...JOB_SETUP_FIELDS, ...JOB_ADDRESS_FIELDS]) {
    if (!(k in entry)) continue;
    const v = entry[k];
    if (k === 'premium_factor') row[k] = v === '' || v == null || Number.isNaN(Number(v)) ? 1 : Number(v);
    else row[k] = v === '' || v == null ? null : String(v);
  }
  if (entry.extra && typeof entry.extra === 'object') row.extra = entry.extra;
  if (email) row.updated_by = email;
  return row;
}

// { [job]: setup } from job_setup rows; the old setting fills only jobs with no row (read fallback).
export function jobSetupMap(rows = [], legacy = null) {
  const out = {};
  if (legacy && typeof legacy === 'object') {
    for (const [job, v] of Object.entries(legacy)) if (v && typeof v === 'object') out[job] = { ...EMPTY_JOB_SETUP, ...v };
  }
  for (const r of rows || []) if (r?.job_number) out[r.job_number] = rowToSetup(r);
  return out;
}

// Every job's setup ({ [job]: setup }); legacy is the old setting value, if loaded. A refused read
// gives just the legacy values.
export async function loadJobSetups(legacy = null, client = db) {
  if (!client) return jobSetupMap([], legacy);
  try {
    const { data, error } = await client.from(JOB_SETUP_TABLE).select('*').limit(20000);
    return jobSetupMap(error ? [] : data || [], legacy);
  } catch { return jobSetupMap([], legacy); }
}

// One job's setup (null when unreadable).
export async function loadJobSetup(job, legacy = null, client = db) {
  if (!client || !job) return null;
  try {
    const { data, error } = await client.from(JOB_SETUP_TABLE).select('*').eq('job_number', job).maybeSingle();
    if (error) return null;
    return data ? rowToSetup(data) : jobSetupOf(legacy, job);
  } catch { return null; }
}

// Save (upsert) one or more jobs' setup. patch is the fields to change, applied over each
// job's current setup (current: { [job]: setup }). Throws a readable Error when refused.
export async function saveJobSetups(jobs = [], patch = {}, { current = {}, email, client = db } = {}) {
  const rows = jobs.map((j) => setupToRow(j, { ...jobSetupOf(current, j), ...patch }, email));
  if (!rows.length) return [];
  const { data, error } = await client.from(JOB_SETUP_TABLE).upsert(rows, { onConflict: 'job_number' }).select();
  if (error) throw new Error(/row-level security|permission/i.test(error.message || '') ? 'Only the office can change job setup.' : error.message || String(error));
  return data || rows;
}

// The rate set a job uses today: the latest rate_set_job row dated today or earlier.
export function currentRateSetId(rows = [], job, today) {
  const day = today || new Date().toISOString().slice(0, 10);
  let best = null;
  for (const r of rows) {
    if (r.job_number !== job) continue;
    const d = String(r.effective_from || '2000-01-01').slice(0, 10);
    if (d <= day && (!best || d > best.d)) best = { d, id: r.rate_set_id };
  }
  return best?.id || null;
}

const nameOf = (list = [], v) => {
  if (v == null || v === '') return null;
  const hit = list.find((x) => x.id === v || x.name === v);
  return hit ? hit.name : null;
};

const isoDay = (v) => (v ? String(v).slice(0, 10) : '');

/*
 * Per job, the Beta columns' values:
 *   created: earliest cost_code.created_at; address1 / city: job_setup address, else job_location
 *   (kind job, lowest sort);
 *   employeeSet: current rate_set_job set, else Setup Defaults labor set, else Global rates;
 *   equipmentSet: job_setup equipment set, else the default equipment set, else Global rates;
 *   tmLabor / tmEquipment: job_setup T&M sheets (names).
 */
export function jobExtras({ codes, locs, rsj, sets, sheets, settings, setups } = {}, today) {
  const out = {};
  const get = (j) => (out[j] ||= { created: '', address1: '', city: '', employeeSet: '', equipmentSet: '', tmLabor: '', tmEquipment: '' });
  for (const c of codes || []) {
    if (!c?.job_number) continue;
    const x = get(c.job_number);
    const d = isoDay(c.created_at);
    if (d && (!x.created || d < x.created)) x.created = d;
  }
  const seen = new Set();
  for (const l of [...(locs || [])].filter((l) => (l.kind || 'job') === 'job').sort((a, b) => (a.sort || 0) - (b.sort || 0))) {
    if (!l?.job_number || seen.has(l.job_number)) continue;
    seen.add(l.job_number);
    const x = get(l.job_number);
    x.address1 = [l.road_name, l.route_number].filter((v) => String(v ?? '').trim()).join(' ');
    x.city = l.city || '';
  }
  return {
    of(job) {
      const x = { ...(out[job] || get(job)) };
      // setups: { [job]: setup } from job_setup (loadJobSetups); the old setting is only a fallback.
      const s = settings || {};
      const js = jobSetupOf(setups || jobSetupMap([], s[JOB_SETUP_KEY]), job);
      x.employeeSet = nameOf(sets, currentRateSetId(rsj || [], job, today)) || nameOf(sets, s.default_labor_rate_set) || GLOBAL_RATES;
      x.equipmentSet = nameOf(sets, js.equipment_rate_set) || nameOf(sets, s.default_equipment_rate_set) || GLOBAL_RATES;
      x.tmLabor = nameOf(sheets, js.tm_labor_sheet) || '';
      x.tmEquipment = nameOf(sheets, js.tm_equipment_sheet) || '';
      if (js.address1) x.address1 = js.address1;
      if (js.city) x.city = js.city;
      return x;
    },
  };
}

// "100100" / localStorage → 'beta' | 'classic' (Beta by default).
export function readJobView() {
  try { return localStorage.getItem(JOB_VIEW_KEY) === 'classic' ? 'classic' : 'beta'; } catch { return 'beta'; }
}
export function saveJobView(v) {
  try { localStorage.setItem(JOB_VIEW_KEY, v); } catch { /* private mode */ }
}

// Address line for the job header: "Road Route, City" or null.
export function addressLine(loc) {
  if (!loc) return null;
  const road = [loc.road_name, loc.route_number].filter((v) => String(v ?? '').trim()).join(' ');
  const line = [road, loc.city, loc.county ? `${loc.county} County` : ''].filter(Boolean).join(', ');
  return line || null;
}

export async function soft(q) {
  try { const r = await q; return r?.error ? null : r?.data ?? null; } catch { return null; }
}
