import { useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Papa from 'papaparse';
import { db, must, friendly } from '../../lib/supabase.js';
import { useSession } from '../../lib/session.jsx';
import { today } from '../../lib/dates.js';
import { toCsv, download } from '../../lib/csv.js';
import { useLoad, ErrorNote, Modal } from '../../components/ui.jsx';
import { Spinner } from '../../components/hj/Feedback.jsx';
import Icon from '../../components/hj/Icon.jsx';
import SetupList from '../../components/hj/SetupList.jsx';
import DetailHeader from '../../components/hj/DetailHeader.jsx';
import { useCrumbTail } from '../../components/hj/Breadcrumb.jsx';
import { mapsLink, validateLocation, locationRow } from '../../lib/safety.js';
import { activeJobNumbers, costByCode, costExpectations } from '../../lib/reportCalc.js';
import { getSetupValue, LOCAL_NOTE } from '../../lib/setupStore.js';
import { TABLES, EditRow, ImportCsv, loadRefMaps, useSettings } from '../Admin.jsx';
import { NotesTab, LocationsTab, CrewTab } from '../JobSetup.jsx';
import KytcContract from '../kytc/KytcContract.jsx';
import {
  tagGroup, TagGroups, AddTagGroupModal, TagGroupModal, tagsCsv, TAG_CSV_COLS,
} from '../admin/Tags.jsx';
import {
  GLOBAL_RATES, JOB_SETUP_KEY, JOB_SETUP_TABLE, jobSetupOf, rowToSetup, saveJobSetups, currentRateSetId, addressLine, soft,
} from './jobData.js';

// Job detail tabs (HeavyJob 19, 20, 25, 26), then the Allen job setup tabs.
export const JOB_TABS = [
  ['main', 'Main', 'info'],
  ['cost-codes', 'Cost Codes', 'dollar'],
  ['materials', 'Materials and Subs', 'tag'],
  ['tags', 'Transaction Tags', 'tag'],
];
export const ALLEN_JOB_TABS = [
  ['notes', 'Notes & Safety'],
  ['locations', 'Locations'],
  ['crew', 'Budgeted Crew'],
  ['bid-items', 'KYTC Bid Items & Specs'],
];
const ALL_TABS = [...JOB_TABS, ...ALLEN_JOB_TABS].map(([k]) => k);

const fmtNum = (v, dp) => (v == null || v === '' ? '' : Number(v).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp }));
const money = (v) => `$${Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// ---------------------------------------------------------------------------
// ✎ Edit (B7): the job's location (kind "job"). Job name and number stay read only (MMR).
// ---------------------------------------------------------------------------
function LocationModal({ job, jobName, loc, onClose, onSaved }) {
  const [f, setF] = useState(() => ({
    kind: 'job', name: loc?.name || jobName || `Job ${job}`, road_name: loc?.road_name || '', route_number: loc?.route_number || '',
    city: loc?.city || '', county: loc?.county || '', latitude: loc?.latitude ?? '', longitude: loc?.longitude ?? '', maps_url: loc?.maps_url || '',
    begin_mp: loc?.begin_mp ?? '', end_mp: loc?.end_mp ?? '', utility_notes: loc?.utility_notes || '',
  }));
  const [err, setErr] = useState('');
  const field = (k, label, p = {}) => <label>{label}<input aria-label={label} value={f[k] ?? ''} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...p} /></label>;
  async function save() {
    const errs = validateLocation(f);
    if (errs.length) { setErr(errs.join(' ')); return; }
    const row = locationRow(f, job);
    const res = loc?.id ? await db.from('job_location').update(row).eq('id', loc.id) : await db.from('job_location').insert(row);
    if (res.error) setErr(friendly(res.error)); else onSaved();
  }
  return (
    <Modal title={`Edit ${job} location`} onClose={onClose}>
      <div className="stack">
        <p className="small muted">The job number and name come from the Monday Morning Report and stay read only here.</p>
        {field('name', 'Location name')}
        <div className="filter-row">{field('road_name', 'Road')}{field('route_number', 'Route')}</div>
        <div className="filter-row">{field('city', 'City')}{field('county', 'County')}</div>
        <div className="filter-row">{field('latitude', 'Latitude', { inputMode: 'decimal' })}{field('longitude', 'Longitude', { inputMode: 'decimal' })}</div>
        {field('maps_url', 'Maps link')}
        <ErrorNote error={err} />
        <div className="actions"><button className="btn primary" onClick={save}>Save</button><button className="btn" onClick={onClose}>Cancel</button></div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Main tab (B3): rate sets, T&M sheets, general, address, job tags, notes. Labor → rate_set_job;
// the rest → the job's field.job_setup row (office writes, members read), or this browser when
// that write is refused. A job with no row yet shows the old job_setup setting's values.
// ---------------------------------------------------------------------------
function Section({ icon, title, children }) {
  return (
    <section className="hj-detail-section">
      <h3><span className="hj-section-icon" aria-hidden="true">{icon}</span>{title}</h3>
      <div className="hj-detail-cols">{children}</div>
    </section>
  );
}

export function MainTab({ job }) {
  const st = useSettings();
  const { profile } = useSession() || {};
  const day = today();
  const lists = useLoad(async () => {
    const [sets, sheets, rsj, tags, jobTags, setupRow] = await Promise.all([
      soft(db.from('rate_set').select('id,name,active').order('name')),
      soft(db.from('tm_rate_sheet').select('id,name').order('name')),
      soft(db.from('rate_set_job').select('job_number,rate_set_id,effective_from').eq('job_number', job)),
      soft(db.from('tag').select('id,name,applies_to,active').in('applies_to', ['job', 'any']).order('name')),
      soft(db.from('job_tag').select('tag_id,job_number').eq('job_number', job)),
      soft(db.from(JOB_SETUP_TABLE).select('*').eq('job_number', job).maybeSingle()),
    ]);
    return { setupRow: setupRow && setupRow.job_number === job ? setupRow : null, sets: sets || [], sheets: sheets || [], rsj: rsj || [], tags: (tags || []).filter((t) => t.active !== false), jobTags: (jobTags || []).filter((r) => !r.job_number || r.job_number === job).map((r) => r.tag_id) };
  }, [job]);
  const [draft, setDraft] = useState(null);
  const [labor, setLabor] = useState(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [tagOn, setTagOn] = useState(null);
  if (lists.loading || (!st.s && !st.error)) return <Spinner />;
  const L = lists.data || { sets: [], sheets: [], rsj: [], tags: [], jobTags: [] };
  const allSetup = getSetupValue(st.s, JOB_SETUP_KEY, {});
  const fromDb = lists.data?.setupRow ? rowToSetup(lists.data.setupRow) : jobSetupOf(allSetup, job);
  const saved = { ...fromDb, ...(getLocalJob(job) || {}) };
  const v = draft || saved;
  const curLabor = currentRateSetId(L.rsj, job, day) || '';
  const laborVal = labor ?? curLabor;
  const tagsOn = tagOn || L.jobTags;
  const set = (k, x) => setDraft({ ...v, [k]: x });
  const warningTemplates = (() => {
    const t = getSetupValue(st.s, 'timecard_warning_templates', []);
    return Array.isArray(t) ? t.map((x) => (typeof x === 'string' ? x : x?.name)).filter(Boolean) : [];
  })();

  async function toggleTag(id, on) {
    setErr('');
    const res = on ? await db.from('job_tag').upsert({ job_number: job, tag_id: id }) : await db.from('job_tag').delete().eq('job_number', job).eq('tag_id', id);
    if (res.error) setErr(friendly(res.error)); else setTagOn(on ? [...tagsOn, id] : tagsOn.filter((x) => x !== id));
  }
  async function save() {
    setErr(''); setMsg(''); setBusy(true);
    try {
      if (laborVal !== curLabor) {
        if (laborVal) {
          must(await db.from('rate_set_job').upsert({ job_number: job, rate_set_id: laborVal, effective_from: day }, { onConflict: 'job_number,effective_from' }));
        } else {
          // Global rates: drop today's assignment only; earlier assignments stay as history.
          must(await db.from('rate_set_job').delete().eq('job_number', job).eq('effective_from', day));
        }
      }
      if (draft) {
        const pf = Number(v.premium_factor);
        const entry = { ...v, premium_factor: Number.isFinite(pf) && pf > 0 ? pf : 1 };
        try {
          await saveJobSetups([job], entry, { current: { [job]: fromDb }, email: profile?.email });
          dropLocalJob(job);
          setMsg('Saved.');
        } catch {
          // Refused (not office) or offline: keep it in this browser until it can be saved.
          setLocalJob(job, entry);
          setMsg(LOCAL_NOTE);
        }
        setDraft(null);
      } else setMsg('Saved.');
      lists.reload();
    } catch (e) { setErr(friendly(e)); }
    setBusy(false);
  }
  const opt = (list) => list.map((x) => <option key={x.id} value={x.id}>{x.name}</option>);
  return (
    <div className="hj-job-main">
      <Section icon="$" title="Rate Sets">
        <label>Labor *
          <select aria-label="Labor rate set" value={laborVal} onChange={(e) => setLabor(e.target.value)}>
            <option value="">{GLOBAL_RATES}</option>{opt(L.sets)}
          </select>
        </label>
        <label>Equipment *
          <select aria-label="Equipment rate set" value={v.equipment_rate_set || ''} onChange={(e) => set('equipment_rate_set', e.target.value)}>
            <option value="">{GLOBAL_RATES}</option>{opt(L.sets)}
          </select>
        </label>
      </Section>
      <Section icon="$" title="Time and Materials">
        {[['tm_labor_sheet', 'Labor Rate Set'], ['tm_equipment_sheet', 'Equipment Rate Set'], ['markup_sheet', 'Markup Template']].map(([k, l]) => (
          <label key={k}>{l}
            <select aria-label={`T&M ${l}`} value={v[k] || ''} onChange={(e) => set(k, e.target.value)}>
              <option value="">Select an option…</option>{opt(L.sheets)}
            </select>
          </label>
        ))}
      </Section>
      <Section icon="»" title="General">
        <label>Premium Factor
          <input className="num" aria-label="Premium Factor" inputMode="decimal" value={v.premium_factor ?? 1} onChange={(e) => set('premium_factor', e.target.value)} />
        </label>
        <label>Time Card Warnings
          <select aria-label="Time Card Warnings" value={v.warning_template || ''} onChange={(e) => set('warning_template', e.target.value)}>
            <option value="">Default</option>
            {warningTemplates.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label>Estimate Code
          <input aria-label="Estimate Code" value={v.heavybid_code || ''} onChange={(e) => set('heavybid_code', e.target.value)} />
        </label>
      </Section>
      <Section icon="⌂" title="Address">
        {[['address1', 'Address 1'], ['address2', 'Address 2'], ['city', 'City'], ['state', 'State'], ['zip', 'Zip']].map(([k, l]) => (
          <label key={k}>{l}
            <input aria-label={l} value={v[k] || ''} maxLength={k === 'state' ? 20 : k === 'zip' ? 10 : undefined} onChange={(e) => set(k, e.target.value)} />
          </label>
        ))}
      </Section>
      <section className="hj-detail-section">
        <h3>Job Tags</h3>
        <div className="hj-chip-box" role="group" aria-label="Job tags">
          {L.tags.length === 0 && <span className="muted small">No job tags yet. Add them in Setup › Jobs › Transaction Tags.</span>}
          {L.tags.map((t) => {
            const on = tagsOn.includes(t.id);
            return <button key={t.id} type="button" className={`chip${on ? ' on' : ''}`} aria-pressed={on} onClick={() => toggleTag(t.id, !on)}>{t.name}</button>;
          })}
        </div>
      </section>
      <section className="hj-detail-section">
        <h3>Notes</h3>
        <textarea aria-label="Notes" rows={3} value={v.notes || ''} onChange={(e) => set('notes', e.target.value)} />
      </section>
      <ErrorNote error={err || st.err} />
      <div className="hj-save-row">
        {msg && <span className={msg === LOCAL_NOTE ? 'small warn-text' : 'ok small'}>{msg}</span>}
        <button type="button" className="btn hj-btn primary" disabled={busy || (!draft && laborVal === curLabor)} onClick={save}><Icon name="check" size={12} />Save</button>
      </div>
    </div>
  );
}

// Offline / refused fallback for one job's setup (taccon.setup.job.<job>).
function getLocalJob(job) {
  try { const raw = localStorage.getItem(`taccon.setup.job.${job}`); return raw ? JSON.parse(raw) : null; } catch { return null; }
}
function setLocalJob(job, entry) {
  try { localStorage.setItem(`taccon.setup.job.${job}`, JSON.stringify(entry)); } catch { /* private mode */ }
}
function dropLocalJob(job) {
  try { localStorage.removeItem(`taccon.setup.job.${job}`); } catch { /* private mode */ }
}

// ---------------------------------------------------------------------------
// Cost Codes tab (B4): the job's cost codes in the newer grid; Add prefills the job.
// ---------------------------------------------------------------------------
export function CostCodesTab({ job }) {
  const { isOffice } = useSession();
  const cfg = TABLES.cost_code;
  const [edit, setEdit] = useState(null);
  const [importing, setImporting] = useState(false);
  const data = useLoad(async () => {
    const [rows, refs, cost] = await Promise.all([
      db.from('cost_code').select('*').eq('job_number', job).order('code').limit(5000).then(must),
      loadRefMaps(cfg),
      isOffice ? soft(db.from('v_cost_detail').select('cost_code,line_type,cost,hours').eq('job_number', job).limit(20000)) : null,
    ]);
    return { rows, refs, cost: costByCode(cost || [], (r) => r.cost_code) };
  }, [job]);
  const cost = data.data?.cost;
  const laborCost = (r) => {
    const c = cost?.get(r.code);
    return costExpectations({ budget_hours: r.budget_hours, jtd_cost: c?.labor || 0, jtd_hours: c?.laborHours || 0 }).budgetCost;
  };
  const columns = [
    { key: 'code', label: 'Code', keyCol: true },
    { key: 'description', label: 'Description' },
    { key: 'budget_qty', label: 'Quantity', num: true, get: (r) => r.budget_qty ?? '', render: (r) => fmtNum(r.budget_qty, 3) },
    { key: 'unit', label: 'Unit' },
    { key: 'mobile', label: 'Mobile', get: (r) => (r.active === false ? 'Hide' : 'Show'), title: 'Shown on the foreman\'s card while the code is active' },
    { key: 'status', label: 'Status', get: (r) => (r.active === false ? 'Inactive' : 'Active') },
    { key: 'start_date', label: 'Start Date', get: () => '' },
    { key: 'end_date', label: 'End Date', get: () => '' },
    { key: 'duration', label: 'Duration', get: () => '' },
    { key: 'budget_hours', label: 'Labor Hours', num: true, get: (r) => r.budget_hours ?? '', render: (r) => fmtNum(r.budget_hours, 2) },
    ...(isOffice ? [{ key: 'labor_cost', label: 'Labor Cost', num: true, get: laborCost, render: (r) => money(laborCost(r)), title: 'Budget hours × job-to-date labor cost per hour' }] : []),
    { key: 'equipment_hours', label: 'Equipment Hours', num: true, get: () => 0 },
    { key: 'accounting_code', label: 'Accounting Code', hidden: true },
    { key: 'source', label: 'Source', hidden: true },
  ];
  function template() {
    download('cost_code_template.csv', toCsv([], [...cfg.fields.map((f) => ({ label: f.csv || f.k })), { label: 'external_id' }]));
  }
  return (
    <SetupList
      variant="grid" noun="Cost Code" plural="Cost Codes" columns={columns} rows={data.data?.rows || []}
      loading={data.loading} error={data.error} onAdd={() => setEdit({ job_number: job })} onImport={() => setImporting(true)} onTemplate={template}
      onDetails={(r) => setEdit(r)} rowClassName={(r) => (r.active === false ? 'dim' : '')} exportName={`cost_codes_${job}`}
      initialSort={{ key: 'code', dir: 'asc' }}
    >
      {edit && <EditRow name="cost_code" cfg={cfg} row={edit} refs={data.data?.refs || {}} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); data.reload(); }} />}
      {importing && <ImportCsv name="cost_code" cfg={cfg} onClose={() => setImporting(false)} onDone={data.reload} />}
    </SetupList>
  );
}

// ---------------------------------------------------------------------------
// Materials and Subs tab (B5, FB-JOBMAT): materials and subs used on this job's cards.
// ---------------------------------------------------------------------------
export function jobMaterialRows(mats = [], subs = [], library = [], rates = []) {
  const byCode = new Map(library.map((m) => [m.code, m]));
  const latest = new Map();
  for (const r of rates) {
    const cur = latest.get(r.material_id);
    if (!cur || String(r.effective_from) > String(cur.effective_from)) latest.set(r.material_id, r);
  }
  const out = new Map();
  for (const m of mats) {
    const lib = m.material_code ? byCode.get(m.material_code) : null;
    const code = m.material_code || m.item || '';
    if (!code || out.has(`m:${code}`)) continue;
    const rate = lib ? latest.get(lib.id) : null;
    out.set(`m:${code}`, {
      id: `m:${code}`, code, description: lib?.description || m.item || '', cost_type: lib?.cost_type || m.cost_type || 'Material',
      unit: lib?.unit || m.unit || '', unit_cost: rate ? Number(rate.unit_cost) : null, sales_tax: '', accounting_code: '',
    });
  }
  for (const s of subs) {
    const code = s.subcontractor || '';
    if (!code || out.has(`s:${code}`)) continue;
    out.set(`s:${code}`, { id: `s:${code}`, code, description: s.description || '', cost_type: 'Subcontract', unit: s.unit || '', unit_cost: null, sales_tax: '', accounting_code: '' });
  }
  return [...out.values()];
}

export function MaterialsTab({ job }) {
  const { isOffice } = useSession();
  const [importing, setImporting] = useState(false);
  const data = useLoad(async () => {
    const [mats, subs, library, rates] = await Promise.all([
      soft(db.from('v_material_detail').select('material_code,item,cost_type,unit').eq('job_number', job).limit(10000)),
      soft(db.from('v_sub_detail').select('subcontractor,description,unit').eq('job_number', job).limit(10000)),
      soft(db.from('material').select('id,code,description,cost_type,unit').limit(10000)),
      isOffice ? soft(db.from('material_rate').select('material_id,unit_cost,effective_from')) : null,
    ]);
    return jobMaterialRows(mats || [], subs || [], library || [], rates || []);
  }, [job]);
  const columns = [
    { key: 'code', label: 'Code', keyCol: true },
    { key: 'description', label: 'Description' },
    { key: 'cost_type', label: 'Cost Type' },
    { key: 'unit', label: 'Unit' },
    ...(isOffice ? [{ key: 'unit_cost', label: 'Unit Cost', num: true, filterOps: 'number', get: (r) => r.unit_cost ?? '', render: (r) => (r.unit_cost == null ? '' : money(r.unit_cost)) }] : []),
    { key: 'sales_tax', label: 'Sales Tax', num: true, filterOps: 'number' },
    { key: 'accounting_code', label: 'Accounting Code' },
  ];
  return (
    <SetupList
      variant="grid" noun="Material" plural="Materials" activeFilter={false} columns={columns} rows={data.data || []}
      loading={data.loading} error={data.error} exportName={`materials_${job}`} emptyText="No data"
      initialSort={{ key: 'code', dir: 'asc' }}
      actions={(
        <>
          <Link className="btn hj-btn outline" to={`/live/po?job=${encodeURIComponent(job)}`}><Icon name="file" size={12} />Purchase Orders</Link>
          <button type="button" className="btn hj-btn outline" onClick={() => setImporting(true)}><Icon name="cloud" size={13} />Import Materials</button>
        </>
      )}
    >
      {importing && <ImportCsv name="material" cfg={TABLES.material} onClose={() => setImporting(false)} onDone={data.reload} />}
    </SetupList>
  );
}

// ---------------------------------------------------------------------------
// Transaction Tags tab (B6): tags linked to this job, in groups.
// ---------------------------------------------------------------------------
// CSV "group,tag" rows -> [{ group, tag }] (blank rows skipped).
export function parseTagCsv(text) {
  const r = Papa.parse(String(text || '').trim(), { header: true, skipEmptyLines: true });
  return (r.data || []).map((x) => {
    const k = Object.fromEntries(Object.entries(x).map(([a, b]) => [String(a).trim().toLowerCase(), String(b ?? '').trim()]));
    return { group: (k.group || '').replace(/:/g, ''), tag: (k.tag || k.name || '').replace(/:/g, '') };
  }).filter((x) => x.tag);
}

export function JobTagsTab({ job }) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState('');
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const file = useRef();
  const data = useLoad(async () => {
    const links = must(await db.from('job_tag').select('tag_id,job_number').eq('job_number', job));
    const ids = [...new Set(links.filter((l) => !l.job_number || l.job_number === job).map((l) => l.tag_id))];
    const tags = ids.length ? must(await db.from('tag').select('*').in('id', ids).order('name')) : [];
    return tags.filter((t) => ids.includes(t.id));
  }, [job]);
  const tags = data.data || [];
  async function downloadAll() {
    setErr('');
    try { download(`transaction_tags_${job}.csv`, toCsv(await tagsCsv(tags, job), TAG_CSV_COLS)); } catch (e) { setErr(friendly(e)); }
  }
  async function importTags(f) {
    setErr(''); setMsg('');
    try {
      const rows = parseTagCsv(await f.text());
      let n = 0;
      for (const r of rows) {
        const t = must(await db.from('tag').insert({ name: r.group ? `${r.group}: ${r.tag}` : r.tag, applies_to: 'job' }).select().single());
        if (t?.id) must(await db.from('job_tag').upsert({ job_number: job, tag_id: t.id }));
        n += 1;
      }
      setMsg(`Imported ${n} tag${n === 1 ? '' : 's'}.`);
      data.reload();
    } catch (e) { setErr(friendly(e)); }
  }
  const editTags = editing ? tags.filter((t) => tagGroup(t) === editing) : [];
  return (
    <section className="stack hj-tags-page">
      <p className="hj-tags-intro">Tag your transactions to easily find what you need later (in reports, accounting exports, etc.). If you need tags specific to this job, set them up below. Otherwise, common tags can be set up in Setup &gt; Jobs &gt; <Link to="/setup/tags">Transaction Tags</Link>.</p>
      <div className="hj-setup-actions">
        <button type="button" className="btn hj-btn primary" onClick={() => file.current?.click()}><Icon name="cloud" size={13} />IMPORT TAGS</button>
        <input ref={file} type="file" accept=".csv,text/csv" hidden aria-label="Tags CSV file" onChange={(e) => { const f = e.target.files?.[0]; if (f) importTags(f); e.target.value = ''; }} />
        <button type="button" className="hj-link-btn" onClick={downloadAll}><Icon name="download" size={13} />DOWNLOAD ALL</button>
      </div>
      <ErrorNote error={err || data.error} />
      {msg && <p className="ok small">{msg}</p>}
      {data.loading ? <Spinner /> : <TagGroups tags={tags} onAdd={() => setAdding(true)} onEdit={setEditing} />}
      {adding && <AddTagGroupModal job={job} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); data.reload(); }} />}
      {editing && editTags.length > 0 && <TagGroupModal job={job} group={editing} tags={editTags} onClose={() => setEditing('')} onChanged={data.reload} />}
    </section>
  );
}

// ---------------------------------------------------------------------------
// /setup/jobs/:job
// ---------------------------------------------------------------------------
const TAB_BODY = { main: MainTab, 'cost-codes': CostCodesTab, materials: MaterialsTab, tags: JobTagsTab };
const ALLEN_BODY = { notes: NotesTab, locations: LocationsTab, crew: CrewTab, 'bid-items': KytcContract };

export default function JobDetail({ job }) {
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState(false);
  const tab = ALL_TABS.includes(params.get('tab')) ? params.get('tab') : 'main';
  useCrumbTail(job);
  const info = useLoad(async () => {
    const [jobs, locs, codes] = await Promise.all([
      soft(db.from('v_jobs').select('*').eq('job_number', job).limit(1)),
      soft(db.from('job_location').select('*').eq('job_number', job).order('sort')),
      soft(db.from('cost_code').select('job_number,active').eq('job_number', job).eq('active', true).limit(1)),
    ]);
    const row = (jobs || []).find((j) => j.job_number === job) || null;
    const loc = (locs || []).filter((l) => l.job_number === job || !l.job_number).find((l) => (l.kind || 'job') === 'job') || null;
    const active = activeJobNumbers(row ? [row] : [], (codes || []).filter((c) => c.active !== false && c.job_number === job).map((c) => c.job_number), today()).includes(job);
    return { row, loc, active };
  }, [job]);
  const row = info.data?.row;
  const loc = info.data?.loc;
  const link = useMemo(() => mapsLink(loc), [loc]);
  const address = addressLine(loc);
  const pick = (k) => setParams({ tab: k }, { replace: true });
  const Body = TAB_BODY[tab];
  const Allen = ALLEN_BODY[tab];
  return (
    <section className="hj-job-detail stack">
      <DetailHeader
        code={job}
        title={row?.job_name || ''}
        active={info.loading ? null : Boolean(info.data?.active)}
        onEdit={() => setEditing(true)}
        meta={(
          <>
            <span className="hj-detail-address"><Icon name="mappin" size={12} />{address || <span className="muted">[Address]</span>}</span>
            {loc?.latitude != null && loc?.longitude != null && (
              <span className="hj-detail-coords"><Icon name="move" size={12} />Lat: {Number(loc.latitude).toFixed(4)} | Long: {Number(loc.longitude).toFixed(4)}</span>
            )}
          </>
        )}
        right={link
          ? <a className="btn hj-btn outline" href={link} target="_blank" rel="noopener noreferrer"><Icon name="mappin" size={13} />Open in Maps</a>
          : <span className="small muted">Add a location (Edit) to open it in Maps.</span>}
      />
      <div className="hj-tabs folder" role="tablist" aria-label="Job">
        {JOB_TABS.map(([k, l, icon]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => pick(k)}><Icon name={icon} size={12} />{l}</button>
        ))}
        <span className="hj-tab-divider" aria-hidden="true" />
        {ALLEN_JOB_TABS.map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => pick(k)}>{l}</button>
        ))}
      </div>
      <div className="hj-tab-body" role="tabpanel" aria-label={[...JOB_TABS, ...ALLEN_JOB_TABS].find(([k]) => k === tab)[1]}>
        {Body ? <Body key={`${tab}-${job}`} job={job} /> : <Allen key={`${tab}-${job}`} job={job} canWrite />}
      </div>
      {editing && <LocationModal job={job} jobName={row?.job_name} loc={loc} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); info.reload(); }} />}
    </section>
  );
}
