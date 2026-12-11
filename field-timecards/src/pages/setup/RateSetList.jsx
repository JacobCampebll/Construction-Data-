import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { db, must, friendly } from '../../lib/supabase.js';
import { fetchAllPages } from '../../lib/jobsData.js';
import { useLoad } from '../../components/ui.jsx';
import SetupList from '../../components/hj/SetupList.jsx';
import Icon from '../../components/hj/Icon.jsx';
import { RATE_TABLES, EditRow, useSettings } from '../Admin.jsx';
import { AddSetModal } from './RateSetParts.jsx';
import { loadJobSetups, jobSetupMap, JOB_SETUP_KEY } from './jobData.js';
import {
  GLOBAL_LABOR, GLOBAL_EQUIP, globalCode, isLaborSet, isEquipmentSet, laborJobCounts, equipmentJobCounts, tmJobCounts,
} from './rateSetData.js';

export const setDetailPath = (slug, code) => `/setup/${slug}/set/${encodeURIComponent(code)}`;
const soft = (p) => p.then((r) => (r.error ? [] : r.data || []), () => []);

// Everything a rate set list needs; a refused table reads as empty.
function useRateSetData() {
  return useLoad(async () => {
    const [sets, rates, jobs, rsj, setups] = await Promise.all([
      db.from('rate_set').select('*').order('name').then(must),
      soft(db.from('rate_set_rate').select('rate_set_id,kind').limit(20000)),
      fetchAllPages(() => db.from('v_jobs').select('job_number,on_monday_report').order('job_number')).catch(() => []),
      soft(db.from('rate_set_job').select('job_number,rate_set_id,effective_from').limit(20000)),
      loadJobSetups(),
    ]);
    return { sets, rates, jobs, rsj, setups };
  }, []);
}

/*
 * Setup › Employees › Rates (D2, HeavyJob 06): labor rate sets in a DataTables list. The first
 * row is the global set (pay class wages, every job without a rate set), then each rate set
 * that holds pay class rates (or no rates yet).
 */
export function LaborRateSetList() {
  const nav = useNavigate();
  const st = useSettings();
  const data = useRateSetData();
  const [adding, setAdding] = useState(false);
  const d = data.data || { sets: [], rates: [], jobs: [], rsj: [] };
  const counts = laborJobCounts(d.jobs, d.rsj);
  const gCode = globalCode(st.s?.default_labor_rate_set, d.sets, GLOBAL_LABOR);
  const rows = data.data ? [
    { id: 'global', code: gCode, description: 'All jobs without a rate set', jobs: counts.global, active: true, global: true },
    ...d.sets.filter((s) => isLaborSet(d.rates, s.id)).map((s) => ({ id: s.id, code: s.name, description: s.description || '', jobs: counts.of(s.id), active: s.active !== false })),
  ] : [];
  const open = (r) => nav(setDetailPath('employee-rates', r.code));
  async function add(v) {
    const { data: made, error } = await db.from('rate_set').insert({ ...v, active: true }).select('id,name').single();
    if (error) return friendly(error);
    setAdding(false);
    nav(setDetailPath('employee-rates', made?.name || v.name));
    return '';
  }
  return (
    <SetupList
      noun="Labor Rate Set" plural="Rate Sets" variant="datatables"
      onAdd={() => setAdding(true)}
      columns={[
        { key: 'code', label: 'Code' },
        { key: 'description', label: 'Description' },
        { key: 'jobs', label: 'Jobs', num: true },
      ]}
      rows={rows} loading={data.loading} error={data.error}
      rowAction={{ label: 'Details', icon: 'search', onClick: open }}
      help="Rates are seen only by office and admin users. Foremen never see a dollar amount."
    >
      {adding && <AddSetModal title="Add Labor Rate Set" onSave={add} onClose={() => setAdding(false)} />}
    </SetupList>
  );
}

/*
 * Setup › Equipment › Rates (E2, HeavyJob 12): the global EQUIP set first, then the rate sets
 * that hold equipment rates. Status Active / Inactive.
 */
export function EquipmentRateSetList() {
  const nav = useNavigate();
  const st = useSettings();
  const data = useRateSetData();
  const [adding, setAdding] = useState(false);
  const d = data.data || { sets: [], rates: [], jobs: [], rsj: [] };
  const counts = equipmentJobCounts(d.jobs, { ...jobSetupMap([], st.s?.[JOB_SETUP_KEY]), ...(d.setups || {}) }, d.sets);
  const gCode = globalCode(st.s?.default_equipment_rate_set, d.sets, GLOBAL_EQUIP);
  const rows = data.data ? [
    { id: 'global', code: gCode, description: 'All equipment', jobs: counts.global, active: true, global: true },
    ...d.sets.filter((s) => isEquipmentSet(d.rates, s.id)).map((s) => ({ id: s.id, code: s.name, description: s.description || '', jobs: counts.of(s.id), active: s.active !== false })),
  ] : [];
  async function add(v) {
    const { data: made, error } = await db.from('rate_set').insert({ ...v, active: true }).select('id,name').single();
    if (error) return friendly(error);
    setAdding(false);
    nav(setDetailPath('equipment-rates', made?.name || v.name));
    return '';
  }
  return (
    <SetupList
      noun="Equipment Rate Set" plural="Rate Sets" variant="grid"
      onAdd={() => setAdding(true)}
      columns={[
        { key: 'code', label: 'Code' },
        { key: 'description', label: 'Description' },
        { key: 'jobs', label: 'Jobs', num: true },
        { key: 'status', label: 'Status', get: (r) => (r.active ? 'Active' : 'Inactive'), filterSelect: true },
      ]}
      rows={rows} loading={data.loading} error={data.error}
      onDetails={(r) => nav(setDetailPath('equipment-rates', r.code))}
      exportName="equipment_rate_sets"
      help="Rates are seen only by office and admin users. Foremen never see a dollar amount."
    >
      {adding && <AddSetModal title="Add Equipment Rate Set" onSave={add} onClose={() => setAdding(false)} />}
    </SetupList>
  );
}

/*
 * Setup › Employees / Equipment › T&M Rates (D6, E4, HeavyJob 07, 13): T&M rate sheets as
 * rate sets. A right "Use Filter" button shows the filter row. Details opens the sheet.
 */
export function TmRateSetList({ kind = 'labor' }) {
  const nav = useNavigate();
  const st = useSettings();
  const slug = kind === 'equipment' ? 'equipment-tm-rates' : 'employee-tm-rates';
  const [filters, setFilters] = useState(false);
  const [adding, setAdding] = useState(false);
  const data = useLoad(async () => {
    const [sheets, cos, setups] = await Promise.all([
      db.from('tm_rate_sheet').select('*').order('name').then(must),
      soft(db.from('change_order').select('job_number,tm_sheet_id').limit(20000)),
      loadJobSetups(),
    ]);
    return { sheets, cos, setups };
  }, []);
  const d = data.data || { sheets: [], cos: [] };
  const jobsOf = tmJobCounts({ ...jobSetupMap([], st.s?.[JOB_SETUP_KEY]), ...(d.setups || {}) }, d.cos, d.sheets, kind);
  const rows = d.sheets.map((s) => ({ ...s, code: s.name, description: s.note || '', jobs: jobsOf(s.id) }));
  return (
    <SetupList
      noun="T&M Rate Set" plural="Rate Sets" variant="grid"
      onAdd={() => setAdding(true)}
      columns={[
        { key: 'code', label: 'Code' },
        { key: 'description', label: 'Description' },
        { key: 'jobs', label: 'Jobs', num: true },
      ]}
      rows={rows} loading={data.loading} error={data.error}
      emptyText=""
      headRight={(
        <button type="button" className="btn hj-btn outline hj-use-filter" aria-pressed={filters} onClick={() => setFilters((f) => !f)}>
          <Icon name="funnel" size={12} />Use Filter
        </button>
      )}
      gridOptions={{
        filterRow: filters, columnChooser: false,
        rowAction: { label: 'Details', icon: 'search', onClick: (r) => nav(setDetailPath(slug, r.name)) },
      }}
      exportName={`${slug.replace(/-/g, '_')}`}
      help="T&M billing rates. Office only; foremen never see these rates."
    >
      {adding && (
        <EditRow
          name="tm_rate_sheet" cfg={RATE_TABLES.tm_rate_sheet} row={{}} refs={{}}
          onClose={() => setAdding(false)} onSaved={() => { setAdding(false); data.reload(); }}
        />
      )}
    </SetupList>
  );
}
