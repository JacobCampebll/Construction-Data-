// Read-only views over Allen data that already sits in the same Supabase project.
//
// Nothing here writes, and no grant or policy was changed to make it work. Each source
// says what a signed-in TACCon user can see today, from a catalog check of grants,
// RLS policies and view options (2026-12-09):
//   open        RLS policy "true" for authenticated (or a field view): every signed-in user
//   allen_staff policy / view filter public.qc_is_allen_staff(): only users who signed in
//               with Microsoft on the Allen tenant (@theallen.com). TACCon signs in with Microsoft, so
//               these show; an old emailed-link session gets no rows until it signs in again.
//   blocked     RLS on with no policy for authenticated, or no SELECT grant: no rows for anyone.
// A blocked or empty source shows an access note instead of data. Rows are never made up.

export const ACCESS_TEXT = {
  open: 'Readable by every signed-in user.',
  allen_staff: 'Readable when signed in with your Allen Microsoft account. If this shows no rows, sign out and sign back in with Microsoft.',
  blocked: 'Not readable by TACCon users: the table has no read policy for signed-in users. An admin would have to add one; TACCon does not change it.',
};

// schema 'field' sources are TACCon views over Allen tables; 'public' are Allen's own.
export const ALLEN_SOURCES = {
  plant_tickets: { schema: 'field', table: 'v_plant_tickets', access: 'open', label: 'ILS plant tickets (all Allen jobs)', human: "From Allen's ILS plant tickets", jobCol: 'job_number' },
  ils_recent: { schema: 'public', table: 'ils_app_recent_tickets', access: 'allen_staff', label: 'ILS tickets, today and yesterday', human: "Live from Allen's ILS · updates every few minutes", jobCol: 'job_code' },
  ils_mix_daily: { schema: 'public', table: 'ils_app_mix_daily', access: 'allen_staff', label: 'ILS tons by plant and mix per day', human: "From Allen's ILS" },
  qc_volumetrics: { schema: 'public', table: 'v_volumetric_summary', access: 'open', label: 'QC volumetric tests', human: "From Allen's QC lab data", jobCol: 'allen_job_number' },
  qc_tests_daily: { schema: 'public', table: 'v_qc_tests_daily', access: 'open', label: 'QC tests per plant per day', human: "From Allen's QC lab data" },
  mix_designs: { schema: 'public', table: 'mix_designs', access: 'open', label: 'Mix designs (JMF)', human: "From Allen's QC lab data" },
  cores: { schema: 'public', table: 'cores', access: 'open', label: 'Cores', human: "From Allen's QC lab data" },
  po_orders: { schema: 'public', table: 'po_orders', access: 'blocked', label: 'Purchase orders', human: "From Allen's purchase orders" },
  po_lines: { schema: 'public', table: 'po_lines', access: 'blocked', label: 'PO lines', human: "From Allen's purchase orders" },
  qt_purchase_orders: { schema: 'public', table: 'qt_purchase_orders', access: 'allen_staff', label: 'Quote-tool purchase orders', human: "From Allen's quote tool" },
  plant_weather: { schema: 'public', table: 'plant_weather_daily', access: 'blocked', label: 'Plant weather (daily)', human: 'Weather recorded at the plants' },
  rainout: { schema: 'public', table: 'rainout', access: 'allen_staff', label: 'Rainouts', human: 'Rainouts logged by the crews', jobCol: 'job_number' },
  tw_vehicles: { schema: 'public', table: 'tw_vehicles', access: 'open', label: 'Fleet vehicles with Motive IDs', human: "From Allen's fleet list" },
  crew_schedule: { schema: 'field', table: 'v_crew_schedule', access: 'open', label: 'Crew schedule (2026SCHDL)', human: "From Allen's crew schedule" },
  crew_schedule_jobs: { schema: 'field', table: 'v_crew_schedule_jobs', access: 'open', label: 'Crew schedule', human: "From Allen's crew schedule (2026SCHDL), matched to TACCon jobs", jobCol: 'job_number' },
  kytc_bid_items: { schema: 'public', table: 'contract_bid_items', access: 'open', label: 'KYTC bid items', human: 'From the KYTC proposal' },
  kytc_pages: { schema: 'public', table: 'proposal_pages', access: 'open', label: 'KYTC proposal pages', human: 'From the KYTC proposal' },
  kytc_addenda: { schema: 'public', table: 'proposal_addenda', access: 'open', label: 'KYTC addenda', human: 'From the KYTC proposal' },
  equipment: { schema: 'field', table: 'equipment', access: 'open', label: 'TACCon equipment', human: 'TACCon equipment list' },
};

/*
 * Run a read-only query on one source. build(q) adds select/filters to db.schema(..).from(..).
 * Returns { rows, state, note }:
 *   state 'ok'      rows came back
 *   state 'empty'   query worked, no rows (note explains why if access is limited)
 *   state 'blocked' the database refused (no grant, schema not served) - note says so
 */
export async function readSource(db, key, build) {
  const src = ALLEN_SOURCES[key];
  if (!src) throw new Error(`Unknown source ${key}`);
  const base = src.schema === 'field' || typeof db.schema !== 'function' ? db : db.schema(src.schema);
  let res;
  try {
    res = await build(base.from(src.table));
  } catch (e) {
    res = { data: null, error: e };
  }
  return sourceResult(src, res);
}

// Same as readSource, paging 1000 rows at a time (the Data API returns at most 1000 per call),
// so totals such as tons to date are not cut short. Stops at `max` rows.
export async function readSourceAll(db, key, build, max = 20000) {
  const out = [];
  for (let from = 0; from < max; from += 1000) {
    const r = await readSource(db, key, (q) => build(q).range(from, from + 999));
    if (r.state === 'blocked') return r;
    out.push(...r.rows);
    if (r.rows.length < 1000) return out.length ? { rows: out, state: 'ok', note: ALLEN_SOURCES[key].access === 'allen_staff' ? ACCESS_TEXT.allen_staff : '' } : r;
  }
  return { rows: out, state: 'ok', note: `Showing the first ${max} rows.` };
}

export function sourceResult(src, { data, error } = {}) {
  if (error) {
    const msg = error.message || String(error);
    const why = /permission denied|42501/i.test(msg) ? ACCESS_TEXT.blocked
      : /schema must be one of|invalid schema|PGRST106/i.test(msg) ? 'This Allen data is not shared with TACCon yet. An admin can turn it on.'
        : 'Could not read this data right now. Try again in a few minutes.';
    return { rows: [], state: 'blocked', note: why };
  }
  const rows = data || [];
  if (rows.length) return { rows, state: 'ok', note: src.access === 'allen_staff' ? ACCESS_TEXT.allen_staff : '' };
  const note = src.access === 'open' ? 'No rows for this filter.' : ACCESS_TEXT[src.access];
  return { rows: [], state: src.access === 'blocked' ? 'blocked' : 'empty', note };
}

const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;

// Tons to date by phase and mix for one job's plant tickets.
export function ilsByPhase(tickets = []) {
  const m = new Map();
  for (const t of tickets) {
    const k = `${t.phase_code || ''}|${t.mix_code || ''}`;
    let g = m.get(k);
    if (!g) m.set(k, (g = { key: k, phase_code: t.phase_code || '', mix_code: t.mix_code || '', mix_description: t.mix_description || '', tons: 0, tickets: 0, first: null, last: null }));
    g.tons += Number(t.tons) || 0;
    g.tickets += 1;
    const d = t.ticket_date || (t.date_out ? String(t.date_out).slice(0, 10) : null);
    if (d && (!g.first || d < g.first)) g.first = d;
    if (d && (!g.last || d > g.last)) g.last = d;
  }
  return [...m.values()].map((g) => ({ ...g, tons: r2(g.tons) }))
    .sort((a, b) => a.phase_code.localeCompare(b.phase_code, undefined, { numeric: true }) || a.mix_code.localeCompare(b.mix_code));
}

// Tons per day (newest first) for the ILS chart strip.
export function ilsByDay(tickets = []) {
  const m = new Map();
  for (const t of tickets) {
    const d = t.ticket_date || (t.date_out ? String(t.date_out).slice(0, 10) : null);
    if (!d) continue;
    const g = m.get(d) || { date: d, tons: 0, tickets: 0 };
    g.tons += Number(t.tons) || 0;
    g.tickets += 1;
    m.set(d, g);
  }
  return [...m.values()].map((g) => ({ ...g, tons: r2(g.tons) })).sort((a, b) => b.date.localeCompare(a.date));
}

// QC volumetric rows: averages per mix, voided tests left out.
export function qcByMix(rows = []) {
  const m = new Map();
  for (const r of rows) {
    if (r.voided_at) continue;
    const k = r.jmf_number || r.mix_type || r.legacy_mix_desc || '—';
    const g = m.get(k) || { mix: k, mix_type: r.mix_type || '', tests: 0, voids: [], vma: [], ac: [], last: null };
    g.tests += 1;
    if (r.air_voids != null) g.voids.push(Number(r.air_voids));
    if (r.vma != null) g.vma.push(Number(r.vma));
    if (r.ac_pct != null) g.ac.push(Number(r.ac_pct));
    const d = r.sampled_at ? String(r.sampled_at).slice(0, 10) : null;
    if (d && (!g.last || d > g.last)) g.last = d;
    m.set(k, g);
  }
  const avg = (a) => (a.length ? r2(a.reduce((s, v) => s + v, 0) / a.length) : null);
  return [...m.values()].map((g) => ({ mix: g.mix, mix_type: g.mix_type, tests: g.tests, air_voids: avg(g.voids), vma: avg(g.vma), ac_pct: avg(g.ac), last: g.last }))
    .sort((a, b) => String(a.mix).localeCompare(String(b.mix)));
}

// Does a PO belong to a job? po_orders has free-text project and the KYTC CID.
export function poMatchesJob(po, job) {
  if (!job) return true;
  const hay = `${po.project || ''} ${po.kytc_cid || ''}`.toLowerCase();
  return [job.job_number, job.cid].filter(Boolean).some((k) => hay.includes(String(k).toLowerCase()));
}
