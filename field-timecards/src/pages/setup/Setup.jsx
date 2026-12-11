import { useMemo, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { db, must } from '../../lib/supabase.js';
import { useLoad, ErrorNote } from '../../components/ui.jsx';
import { toCsv, download } from '../../lib/csv.js';
import { SETUP_TREE, ALLEN_ADMIN, findSetup, setupPath, setupTitle } from '../../lib/setupList.js';
import DataGrid from '../../components/hj/DataGrid.jsx';
import FilterStrip from '../../components/hj/FilterStrip.jsx';
import { AddButton } from '../../components/hj/Buttons.jsx';
import MenuButton from '../../components/hj/MenuButton.jsx';
import Icon from '../../components/hj/Icon.jsx';
import { filterActive } from '../../components/hj/SetupList.jsx';
import ScheduleJobs from '../admin/ScheduleJobs.jsx';
import Tags from '../admin/Tags.jsx';
import ListSync from '../admin/ListSync.jsx';
import {
  TABLES, RatePage, TableAdmin, EditRow, ImportCsv, Users, loadRefMaps,
} from '../Admin.jsx';
import ExportAccounting from './ExportAccounting.jsx';
import { HourCodes } from './HourCodes.jsx';
import { Preferences, PREF_TABS } from './Preferences.jsx';
import { IntegrationsHub } from '../Integrations.jsx';
import Capabilities from './Capabilities.jsx';
import PhaseGroups from './PhaseGroups.jsx';
import RateSets from './RateSets.jsx';
import JobList from './JobList.jsx';
import JobDetail from './JobDetail.jsx';
import SetupFilters from './SetupFilters.jsx';
import WorkersComp from './WorkersComp.jsx';
import { LaborRateSetList, EquipmentRateSetList, TmRateSetList } from './RateSetList.jsx';
import LaborRateSetDetail from './LaborRateSetDetail.jsx';
import EquipmentRateSetDetail from './EquipmentRateSetDetail.jsx';
import TmRateSetDetail from './TmRateSetDetail.jsx';

// ---------------------------------------------------------------------------
// Library Materials (F2, HeavyJob 15): title, + ADD MATERIAL, a text EXPORT TO EXCEL button,
// SEARCH and FILTERS strip, checkbox column; Import Materials sits in the ⋯ menu.
// ---------------------------------------------------------------------------
// FB-HB: HeavyBid code = external_id of materials that came from HeavyBid.
export const materialHeavyBid = (r) => (r?.source === 'heavybid' && r.external_id ? String(r.external_id) : '');
const STATUS_LABEL = { active: 'Active', inactive: 'Inactive', all: 'All' };
export function materialFilterText(status = 'active', types = []) {
  if (status === 'active' && !types.length) return 'No filters applied';
  return [STATUS_LABEL[status] || 'Active', ...types].join(', ');
}

export function LibraryMaterials() {
  const cfg = TABLES.material;
  const [edit, setEdit] = useState(null);
  const [importing, setImporting] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState('active');
  const [types, setTypes] = useState([]);
  const [sel, setSel] = useState(new Set());
  const data = useLoad(async () => {
    const [rows, refs] = await Promise.all([db.from('material').select('*').order('code').limit(5000).then(must), loadRefMaps(cfg)]);
    return { rows, refs };
  }, []);
  const all = data.data?.rows || [];
  const costTypes = [...new Set(all.map((r) => r.cost_type).filter(Boolean))].sort();
  const s = q.trim().toLowerCase();
  const rows = filterActive(all, active)
    .filter((r) => !types.length || types.includes(r.cost_type))
    .filter((r) => !s || [r.code, r.description, r.cost_type, materialHeavyBid(r)].some((x) => String(x || '').toLowerCase().includes(s)));
  const allOn = rows.length > 0 && rows.every((r) => sel.has(r.id));
  const toggle = (id) => setSel((x) => { const n = new Set(x); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const flipType = (t) => setTypes((x) => (x.includes(t) ? x.filter((y) => y !== t) : [...x, t]));
  const columns = [
    {
      key: 'sel', label: <input type="checkbox" aria-label="Select all" checked={allOn} onChange={() => setSel(allOn ? new Set() : new Set(rows.map((r) => r.id)))} />,
      sortable: false, filterable: false, width: 32, render: (r) => <input type="checkbox" aria-label={`Select ${r.code}`} checked={sel.has(r.id)} onChange={() => toggle(r.id)} />,
    },
    { key: 'code', label: 'CODE', render: (r) => <button type="button" className="hj-link-btn" onClick={() => setEdit(r)}>{r.code}</button> },
    { key: 'description', label: 'DESCRIPTION' },
    { key: 'cost_type', label: 'COST TYPE' },
    { key: 'heavybid', label: 'HEAVYBID CODE', get: materialHeavyBid },
  ];
  function exportExcel() {
    const out = sel.size ? all.filter((r) => sel.has(r.id)) : rows;
    download('library_materials.csv', toCsv(out, [
      { label: 'Code', key: 'code' }, { label: 'Description', key: 'description' }, { label: 'Cost type', key: 'cost_type' },
      { label: 'HeavyBid code', get: materialHeavyBid }, { label: 'Unit', key: 'unit' }, { label: 'Active', get: (r) => (r.active ? 'Yes' : 'No') },
    ]));
  }
  function template() {
    download('material_template.csv', toCsv([], [...cfg.fields.map((f) => ({ label: f.csv || f.k })), { label: 'external_id' }]));
  }
  return (
    <section className="hj-library">
      <div className="hj-setup-head">
        <div className="hj-setup-actions">
          <AddButton onClick={() => setEdit({})}>ADD MATERIAL</AddButton>
          <button type="button" className="hj-text-btn" onClick={exportExcel}><Icon name="download" size={13} />EXPORT TO EXCEL</button>
        </div>
        <MenuButton
          className="hj-overflow-menu" icon="more" ariaLabel="More material actions" label="" variant="link"
          items={[
            { key: 'import', label: 'Import Materials', icon: 'cloud', onClick: () => setImporting(true) },
            { key: 'template', label: 'Download CSV template', icon: 'download', onClick: template },
          ]}
        />
      </div>
      <FilterStrip
        className="hj-setup-strip"
        cells={[
          { key: 'search', label: 'SEARCH', value: (
            <span className="hj-strip-search">
              <Icon name="search" size={13} />
              <input className="hj-strip-input" aria-label="Search materials" placeholder="Search potential library materials..." value={q} onChange={(e) => setQ(e.target.value)} />
            </span>
          ) },
          {
            key: 'filters', label: 'FILTERS', icon: 'funnel', title: 'Material filters', value: materialFilterText(active, types),
            popover: (
              <div className="stack hj-material-filters">
                <label>Status
                  <select aria-label="Material filters" value={active} onChange={(e) => setActive(e.target.value)}>
                    <option value="active">Active</option><option value="inactive">Inactive</option><option value="all">All</option>
                  </select>
                </label>
                {costTypes.length > 0 && (
                  <fieldset className="hj-check-list">
                    <legend>Cost Type</legend>
                    {costTypes.map((t) => <label key={t} className="check"><input type="checkbox" checked={types.includes(t)} onChange={() => flipType(t)} /> {t}</label>)}
                  </fieldset>
                )}
                <button type="button" className="hj-link-btn" onClick={() => { setActive('active'); setTypes([]); }}>Clear filters</button>
              </div>
            ),
          },
        ]}
      >
        {sel.size > 0 && <span className="small">{sel.size} selected</span>}
      </FilterStrip>
      <ErrorNote error={data.error} />
      <DataGrid
        columns={columns} rows={rows} loading={data.loading} hideToolbar filterRow={false}
        initialSort={{ key: 'code', dir: 'asc' }}
        rowClassName={(r) => `${r.active === false ? 'dim' : ''} ${sel.has(r.id) ? 'selected' : ''}`}
        paging={{ pageSize: 50, sizes: [25, 50, 100, 500] }} className="hj-setup-grid"
      />
      {edit && <EditRow name="material" cfg={cfg} row={edit} refs={data.data?.refs || {}} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); data.reload(); }} />}
      {importing && <ImportCsv name="material" cfg={cfg} onClose={() => setImporting(false)} onDone={data.reload} />}
    </section>
  );
}

// Non-Work Hour Codes (G) and Preferences (I) live in their own files.
export { HourCodes, Preferences, PREF_TABS };

// ---------------------------------------------------------------------------
// Pages by route slug.
// ---------------------------------------------------------------------------
export const SETUP_PAGES = {
  jobs: () => <JobList />,
  'setup-filters': () => <SetupFilters />,
  tags: () => <Tags />,
  employees: () => <TableAdmin name="employee" cfg={TABLES.employee} variant="classic" />,
  'employee-rates': () => <LaborRateSetList />,
  'employee-tm-rates': () => <TmRateSetList kind="labor" />,
  'pay-classes': () => <TableAdmin name="pay_class" cfg={TABLES.pay_class} variant="grid" />,
  'cost-adjustments': () => <RatePage tables={['cost_adjustment']} />,
  'workers-comp': () => <WorkersComp />,
  departments: () => <TableAdmin name="department" cfg={TABLES.department} />,
  equipment: () => <TableAdmin name="equipment" cfg={TABLES.equipment} variant="classic" />,
  'equipment-rates': () => <EquipmentRateSetList />,
  'equipment-tm-rates': () => <TmRateSetList kind="equipment" />,
  vendors: () => <TableAdmin name="vendor" cfg={TABLES.vendor} variant="datatables" />,
  materials: () => <LibraryMaterials />,
  'material-costs': () => <RatePage tables={['material_rate']} />,
  'hour-codes': () => <HourCodes />,
  export: () => <ExportAccounting />,
  preferences: () => <Preferences />,
  'list-sync': () => <ListSync />,
  integrations: () => <IntegrationsHub />,
  users: () => <Users />,
  capabilities: () => <Capabilities />,
  'phase-groups': () => <PhaseGroups />,
  'rate-sets': () => <RateSets />,
  'schedule-jobs': () => <ScheduleJobs />,
  'cost-codes': () => <TableAdmin name="cost_code" cfg={TABLES.cost_code} />,
};

// Setup pages whose title HeavyJob shows in the page body (Library Materials, 15). On every
// other page the breadcrumb is the visible title and the h1 stays for screen readers (A5).
export const VISIBLE_TITLE = ['materials'];

// Rate set detail pages: /setup/<slug>/set/:code (D3, D7, E3).
export const SET_DETAILS = {
  'employee-rates': (code) => <LaborRateSetDetail code={code} />,
  'equipment-rates': (code) => <EquipmentRateSetDetail code={code} />,
  'employee-tm-rates': (code) => <TmRateSetDetail code={code} kind="labor" />,
  'equipment-tm-rates': (code) => <TmRateSetDetail code={code} kind="equipment" />,
};

// /setup, /setup/:slug, /setup/jobs/:job and /setup/:slug/set/:code
export default function Setup() {
  const { slug: slugParam, job, code } = useParams();
  const slug = slugParam || (job ? 'jobs' : undefined);
  const page = useMemo(() => (slug ? findSetup(slug) : null), [slug]);
  if (!slug) return <SetupIndex />;
  if (code != null) {
    const Detail = SET_DETAILS[slug];
    if (!Detail) return <Navigate to={setupPath(slug)} replace />;
    return (
      <div className={`page hj-setup-page setup-${slug} setup-set-detail`}>
        {Detail(code)}
      </div>
    );
  }
  if (slug === 'jobs' && job) {
    return (
      <div className="page hj-setup-page setup-jobs setup-job-detail">
        <JobDetail key={job} job={job} />
      </div>
    );
  }
  const Page = page && SETUP_PAGES[slug];
  if (!Page) return <Navigate to="/setup" replace />;
  return (
    <div className={`page hj-setup-page setup-${slug}`}>
      <div className="page-head"><h1 className={`hj-page-title${VISIBLE_TITLE.includes(slug) ? '' : ' sr-only'}`}>{setupTitle(page)}</h1></div>
      <Page key={slug} />
    </div>
  );
}

// Every Setup page, grouped as in the sidebar (also the phone's way in).
export function SetupIndex() {
  return (
    <div className="page hj-index-page">
      <div className="page-head"><h1>Setup</h1></div>
      <div className="hj-index-grid">
        {SETUP_TREE.map((n) => (
          <section key={n.group || n.leaf[0]} className={`hj-index-group${n.group === ALLEN_ADMIN ? ' allen' : ''}`}>
            <h2>{n.group || n.leaf[1]}</h2>
            {n.group === ALLEN_ADMIN && <p className="small muted hj-index-sub">Allen-only</p>}
            <ul>
              {(n.leaf ? [n.leaf] : n.items).map(([slug, label]) => <li key={slug}><Link to={setupPath(slug)}>{label}</Link></li>)}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
