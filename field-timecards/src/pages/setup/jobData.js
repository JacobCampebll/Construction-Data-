// Job List / Job detail data that TACCon does not store as columns (FB-JOB, FB-JOBSET).
// Pure helpers so they can be tested without a database.
export const GLOBAL_RATES = 'Global rates';
export const JOB_SETUP_KEY = 'job_setup';
export const JOB_VIEW_KEY = 'taccon.setup.jobList.view';

// setting job_setup = { [job]: { equipment_rate_set, tm_labor_sheet, tm_equipment_sheet, markup_sheet,
//   premium_factor, warning_template, heavybid_code, notes } }. Labor stays in rate_set_job.
export const JOB_SETUP_FIELDS = ['equipment_rate_set', 'tm_labor_sheet', 'tm_equipment_sheet', 'markup_sheet', 'premium_factor', 'warning_template', 'heavybid_code', 'notes'];
export const EMPTY_JOB_SETUP = {
  equipment_rate_set: '', tm_labor_sheet: '', tm_equipment_sheet: '', markup_sheet: '',
  premium_factor: 1, warning_template: '', heavybid_code: '', notes: '',
};

export function jobSetupOf(all, job) {
  const v = all && typeof all === 'object' ? all[job] : null;
  return { ...EMPTY_JOB_SETUP, ...(v && typeof v === 'object' ? v : {}) };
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
 *   created: earliest cost_code.created_at; address1 / city: job_location (kind job, lowest sort);
 *   employeeSet: current rate_set_job set, else Setup Defaults labor set, else Global rates;
 *   equipmentSet: job_setup equipment set, else the default equipment set, else Global rates;
 *   tmLabor / tmEquipment: job_setup T&M sheets (names).
 */
export function jobExtras({ codes, locs, rsj, sets, sheets, settings } = {}, today) {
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
      const s = settings || {};
      const js = jobSetupOf(s[JOB_SETUP_KEY], job);
      x.employeeSet = nameOf(sets, currentRateSetId(rsj || [], job, today)) || nameOf(sets, s.default_labor_rate_set) || GLOBAL_RATES;
      x.equipmentSet = nameOf(sets, js.equipment_rate_set) || nameOf(sets, s.default_equipment_rate_set) || GLOBAL_RATES;
      x.tmLabor = nameOf(sheets, js.tm_labor_sheet) || '';
      x.tmEquipment = nameOf(sheets, js.tm_equipment_sheet) || '';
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
