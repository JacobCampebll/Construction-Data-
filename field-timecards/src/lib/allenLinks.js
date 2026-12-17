// Crew Schedule, QC lot summary and the fleet roster: pure helpers over read-only Allen data.
// Used by Live Allen Data (desktop) and the Field App (iPad). Nothing here writes.
import { addDays, weekStartOf } from './dates.js';
import { safeUrl } from './integrations.js';

// Open QC-Hub (Allen's QC entry app). Opened in a new tab, read-only from TACCon's side.
export const QC_HUB_URL = 'https://allen-qc-entry.netlify.app/';

export const MOTIVE_NOT_LIVE = 'Live locations from Motive are not connected yet. This is the fleet roster only.';

// ---------------------------------------------------------------------------
// Crew Schedule (2026SCHDL), from field.v_crew_schedule_jobs: one row per crew-job part.
// ---------------------------------------------------------------------------
export const MATCH_TEXT = {
  confirmed: 'Matched',
  suggested: 'Suggested',
  choose: 'Pick a job',
  no_match: 'No match',
  not_a_job: 'Not a job',
};
export const matchText = (s) => MATCH_TEXT[s] || 'No match';

// The seven days of the week that holds `date`.
export function scheduleWeek(date, weekStart = 1) {
  const from = weekStartOf(date, weekStart);
  return { from, to: addDays(from, 6) };
}

export const foremanKeyOf = (name) => String(name || '').trim().toUpperCase();

// Rows -> one entry per schedule line, its crew-job parts in order.
export function scheduleEntries(rows = []) {
  const m = new Map();
  for (const r of rows) {
    const id = r.crew_schedule_id ?? `${r.work_date}|${r.foreman_key}|${r.line_no}`;
    let e = m.get(id);
    if (!e) {
      m.set(id, (e = {
        id, work_date: r.work_date, foreman_name: r.foreman_name || '', foreman_key: r.foreman_key || foremanKeyOf(r.foreman_name),
        superintendent_code: r.superintendent_code || '', line_no: r.line_no ?? 0, parts: [],
      }));
    }
    e.parts.push({
      ord: Number(r.ord) || 0, text: r.crew_job_text || '', job_number: r.job_number || null, job_name: r.job_name || '',
      customer: r.customer || '', match_state: r.match_state || 'no_match',
    });
  }
  return [...m.values()].map((e) => {
    const parts = e.parts.sort((a, b) => a.ord - b.ord);
    return { ...e, parts, crew_text: parts.map((p) => p.text).filter(Boolean).join(' / ') };
  });
}

// Entries that name a job (any part matched to it).
export const entriesForJob = (entries = [], jobNo) => (jobNo ? entries.filter((e) => e.parts.some((p) => p.job_number === jobNo)) : entries);

/*
 * Days (oldest first) -> foremen -> entries. The signed-in foreman (myKey) comes first on each day,
 * then foremen by name. Each foreman: { key, foreman_name, superintendent_code, mine, entries }.
 */
export function groupSchedule(entries = [], { myKey = '' } = {}) {
  const me = foremanKeyOf(myKey);
  const days = new Map();
  for (const e of entries) {
    if (!days.has(e.work_date)) days.set(e.work_date, new Map());
    const fm = days.get(e.work_date);
    const k = e.foreman_key || foremanKeyOf(e.foreman_name);
    if (!fm.has(k)) fm.set(k, { key: k, foreman_name: e.foreman_name, superintendent_code: e.superintendent_code, mine: Boolean(me) && k === me, entries: [] });
    fm.get(k).entries.push(e);
  }
  return [...days.entries()].sort(([a], [b]) => String(a).localeCompare(String(b))).map(([date, fm]) => ({
    date,
    foremen: [...fm.values()]
      .map((f) => ({ ...f, entries: f.entries.sort((a, b) => a.line_no - b.line_no) }))
      .sort((a, b) => (b.mine - a.mine) || a.foreman_name.localeCompare(b.foreman_name)),
  }));
}

// ---------------------------------------------------------------------------
// QC lot summary, from non-voided public.v_volumetric_summary rows.
// ---------------------------------------------------------------------------
const r2 = (v) => Math.round(v * 100) / 100;
const avg = (a) => (a.length ? r2(a.reduce((s, v) => s + v, 0) / a.length) : null);

export function qcLotSummary(rows = []) {
  const m = new Map();
  for (const r of rows) {
    if (r.voided_at) continue;
    const lot = r.lot_number ?? null;
    const jmf = r.jmf_number || '';
    const k = `${jmf}|${lot ?? ''}`;
    let g = m.get(k);
    if (!g) {
      m.set(k, (g = { key: k, lot_number: lot, jmf_number: jmf, mix_type: r.mix_type || '', tests: 0, sublots: new Set(), voids: [], vma: [], ac: [], acceptance: 0, process_control: 0, last: null }));
    }
    g.tests += 1;
    if (r.sublot_number != null) g.sublots.add(String(r.sublot_number));
    if (r.air_voids != null) g.voids.push(Number(r.air_voids));
    if (r.vma != null) g.vma.push(Number(r.vma));
    if (r.ac_pct != null) g.ac.push(Number(r.ac_pct));
    if (r.is_process_control) g.process_control += 1; else g.acceptance += 1;
    const d = r.sampled_at ? String(r.sampled_at).slice(0, 10) : null;
    if (d && (!g.last || d > g.last)) g.last = d;
    if (!g.mix_type && r.mix_type) g.mix_type = r.mix_type;
  }
  return [...m.values()].map((g) => ({
    key: g.key, lot_number: g.lot_number, lot_label: g.lot_number == null ? 'No lot' : `Lot ${g.lot_number}`, jmf_number: g.jmf_number, mix_type: g.mix_type,
    tests: g.tests, sublots: g.sublots.size, air_voids: avg(g.voids), vma: avg(g.vma), ac_pct: avg(g.ac),
    acceptance: g.acceptance, process_control: g.process_control, last: g.last,
  })).sort((a, b) => a.jmf_number.localeCompare(b.jmf_number, undefined, { numeric: true })
    || (a.lot_number == null) - (b.lot_number == null)
    || Number(a.lot_number) - Number(b.lot_number));
}

// ---------------------------------------------------------------------------
// Fleet roster: public.tw_vehicles joined to field.equipment on unit number.
// ---------------------------------------------------------------------------
const unitKey = (u) => String(u ?? '').trim().toUpperCase();

export function fleetRoster(vehicles = [], equipment = []) {
  const eq = new Map(equipment.map((e) => [unitKey(e.equipment_no), e]));
  return vehicles.map((v) => {
    const e = eq.get(unitKey(v.number));
    return {
      key: v.id ?? v.number, unit: String(v.number ?? ''), description: e?.description || '', category: e?.category || '',
      make: v.make || '', model: v.model || '', model_year: v.model_year || '', division: v.division || '',
      motive: v.motive_vehicle_id != null, motive_vehicle_id: v.motive_vehicle_id ?? null, active: v.active !== false, in_taccon: Boolean(e),
    };
  }).sort((a, b) => a.unit.localeCompare(b.unit, undefined, { numeric: true }));
}

export function filterRoster(rows = [], q = '') {
  const s = q.trim().toLowerCase();
  if (!s) return rows;
  return rows.filter((r) => `${r.unit} ${r.description} ${r.category} ${r.make} ${r.model} ${r.model_year} ${r.division}`.toLowerCase().includes(s));
}

export function rosterCounts(rows = []) {
  return { units: rows.length, motive: rows.filter((r) => r.motive).length, inTaccon: rows.filter((r) => r.in_taccon).length, active: rows.filter((r) => r.active).length };
}

// The Motive Field Link (Tools → Field Links), or '' when none is set.
export const motiveLink = (fieldLinks) => safeUrl(fieldLinks?.motive);
