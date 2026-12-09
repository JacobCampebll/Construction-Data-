import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Papa from 'papaparse';
import { COST_FIELDS, DEFAULT_COST_FORMAT, checkFormat } from '../lib/costExport.js';
import { db, must, friendly } from '../lib/supabase.js';
import { useSession } from '../lib/session.jsx';
import { niceDate } from '../lib/dates.js';
import { toCsv, download } from '../lib/csv.js';
import { Modal, ErrorNote, useLoad } from '../components/ui.jsx';
import ScheduleJobs from './admin/ScheduleJobs.jsx';
import Tags from './admin/Tags.jsx';
import ListSync from './admin/ListSync.jsx';
import SetupList from '../components/hj/SetupList.jsx';
import { LinkButton } from '../components/hj/Buttons.jsx';

// Setup tables. key = natural key used for CSV upsert. ref = lookup by another table's key.
const TABLES = {
  employee: {
    label: 'Employees', key: 'employee_no', order: 'last_name',
    fields: [
      { k: 'employee_no', label: 'Employee #', req: true },
      { k: 'first_name', label: 'First name', req: true },
      { k: 'last_name', label: 'Last name', req: true },
      { k: 'pay_class_id', label: 'Pay class', type: 'ref', ref: 'pay_class', refKey: 'code', csv: 'pay_class' },
      { k: 'department_id', label: 'Department', type: 'ref', ref: 'department', refKey: 'code', csv: 'department' },
      { k: 'email', label: 'Email' },
      { k: 'phone', label: 'Phone' },
      { k: 'is_foreman', label: 'Foreman', type: 'bool' },
      { k: 'active', label: 'Active', type: 'bool' },
    ],
  },
  pay_class: {
    label: 'Pay classes', key: 'code', order: 'code',
    fields: [
      { k: 'code', label: 'Code', req: true },
      { k: 'description', label: 'Description', req: true },
      { k: 'accounting_code', label: 'Accounting code' },
      { k: 'workers_comp_id', label: 'Workers comp class', type: 'ref', ref: 'workers_comp', refKey: 'code', csv: 'workers_comp' },
      { k: 'active', label: 'Active', type: 'bool' },
    ],
  },
  department: {
    label: 'Departments', key: 'code', order: 'code',
    fields: [
      { k: 'code', label: 'Code', req: true },
      { k: 'description', label: 'Description', req: true },
      { k: 'active', label: 'Active', type: 'bool' },
    ],
  },
  equipment: {
    label: 'Equipment', key: 'equipment_no', order: 'equipment_no',
    fields: [
      { k: 'equipment_no', label: 'Equipment #', req: true },
      { k: 'description', label: 'Description', req: true },
      { k: 'category', label: 'Category' },
      { k: 'default_operator_id', label: 'Default operator', type: 'ref', ref: 'employee', refKey: 'employee_no', csv: 'default_operator' },
      { k: 'active', label: 'Active', type: 'bool' },
    ],
  },
  vendor: {
    label: 'Vendors', key: 'vendor_no', order: 'name',
    fields: [
      { k: 'vendor_no', label: 'Vendor #', req: true },
      { k: 'name', label: 'Name', req: true },
      { k: 'active', label: 'Active', type: 'bool' },
    ],
  },
  material: {
    label: 'Materials', key: 'code', order: 'description',
    fields: [
      { k: 'code', label: 'Code', req: true },
      { k: 'description', label: 'Description', req: true },
      { k: 'unit', label: 'Unit' },
      { k: 'cost_type', label: 'Cost type' },
      { k: 'default_vendor_id', label: 'Default vendor', type: 'ref', ref: 'vendor', refKey: 'vendor_no', csv: 'default_vendor' },
      { k: 'active', label: 'Active', type: 'bool' },
    ],
  },
  cost_code: {
    label: 'Cost codes', key: 'job_number,code', order: 'job_number', byJob: true,
    fields: [
      { k: 'job_number', label: 'Job', req: true },
      { k: 'code', label: 'Cost code', req: true },
      { k: 'description', label: 'Description', req: true },
      { k: 'unit', label: 'Unit' },
      { k: 'budget_qty', label: 'Budget qty', type: 'num' },
      { k: 'budget_hours', label: 'Budget hours', type: 'num' },
      { k: 'accounting_code', label: 'Accounting code' },
      { k: 'active', label: 'Active', type: 'bool' },
    ],
  },
  hour_code: {
    label: 'Hour codes', key: 'code', order: 'sort',
    fields: [
      { k: 'code', label: 'Code', req: true },
      { k: 'description', label: 'Description', req: true },
      { k: 'paid', label: 'Paid', type: 'bool' },
      { k: 'sort', label: 'Sort', type: 'num' },
      { k: 'active', label: 'Active', type: 'bool' },
    ],
  },
};

// Rate tables: office can read, admin can change. Dollar amounts never reach foremen.
export const RATE_TABLES = {
  pay_class_rate: {
    label: 'Wages by pay class', key: 'pay_class_id,effective_from', order: 'effective_from',
    help: 'Hourly wage for each pay class. Add a new row with a later start date when wages change; older cards keep the older rate.',
    fields: [
      { k: 'pay_class_id', label: 'Pay class', type: 'ref', ref: 'pay_class', refKey: 'code', csv: 'pay_class', req: true },
      { k: 'effective_from', label: 'Starts', type: 'date' },
      { k: 'hourly_rate', label: 'Hourly wage', type: 'num', req: true },
      { k: 'note', label: 'Note' },
    ],
  },
  employee_rate: {
    label: 'Employee wages', key: 'employee_id,effective_from', order: 'effective_from',
    help: 'Use only for people paid differently from their pay class. Overrides the pay class wage from the start date.',
    fields: [
      { k: 'employee_id', label: 'Employee', type: 'ref', ref: 'employee', refKey: 'employee_no', csv: 'employee_no', req: true },
      { k: 'effective_from', label: 'Starts', type: 'date' },
      { k: 'hourly_rate', label: 'Hourly wage', type: 'num', req: true },
      { k: 'note', label: 'Note' },
    ],
  },
  equipment_rate: {
    label: 'Equipment rates', key: 'equipment_id', order: 'created_at',
    help: 'One hourly rate per piece of equipment. Used for equipment cost, and for T&M when the rate sheet has no rate for the unit.',
    fields: [
      { k: 'equipment_id', label: 'Equipment', type: 'ref', ref: 'equipment', refKey: 'equipment_no', csv: 'equipment_no', req: true },
      { k: 'hourly_rate', label: 'Hourly rate', type: 'num', req: true },
      { k: 'note', label: 'Note' },
    ],
  },
  workers_comp: {
    label: 'Workers comp', key: 'code', order: 'code',
    help: 'Class codes and their rate per $100 of wages. Set the class on each pay class (Setup → Pay classes).',
    fields: [
      { k: 'code', label: 'Class code', req: true },
      { k: 'description', label: 'Description', req: true },
      { k: 'rate_per_100', label: 'Rate per $100', type: 'num', req: true },
      { k: 'active', label: 'Active', type: 'bool' },
    ],
  },
  cost_adjustment: {
    label: 'Cost adjustments', key: 'name', order: 'sort',
    help: 'Added on top of wages or equipment cost: a percent (payroll taxes, insurance) or an amount per hour (small tools, fuel).',
    fields: [
      { k: 'name', label: 'Name', req: true },
      { k: 'applies_to', label: 'Applies to', type: 'choice', options: [['labor', 'Labor'], ['equipment', 'Equipment']], req: true },
      { k: 'method', label: 'How', type: 'choice', options: [['percent', 'Percent of cost'], ['per_hour', 'Dollars per hour']], req: true },
      { k: 'amount', label: 'Amount', type: 'num', req: true },
      { k: 'sort', label: 'Sort', type: 'num' },
      { k: 'active', label: 'Active', type: 'bool' },
    ],
  },
  tm_rate_sheet: {
    label: 'T&M rate sheets', key: 'name', order: 'name',
    help: 'A change order is priced with its own sheet, or the default sheet. Markups are added on the change order summary.',
    fields: [
      { k: 'name', label: 'Name', req: true },
      { k: 'labor_markup_pct', label: 'Labor markup %', type: 'num' },
      { k: 'equipment_markup_pct', label: 'Equipment markup %', type: 'num' },
      { k: 'material_markup_pct', label: 'Material markup %', type: 'num' },
      { k: 'sub_markup_pct', label: 'Sub markup %', type: 'num' },
      { k: 'is_default', label: 'Default sheet', type: 'bool' },
      { k: 'note', label: 'Note' },
      { k: 'active', label: 'Active', type: 'bool' },
    ],
  },
  tm_labor_rate: {
    label: 'T&M labor rates', key: 'sheet_id,pay_class_id', order: 'created_at',
    help: 'Billing rate per hour for each pay class on a rate sheet.',
    fields: [
      { k: 'sheet_id', label: 'Rate sheet', type: 'ref', ref: 'tm_rate_sheet', refKey: 'name', csv: 'rate_sheet', req: true },
      { k: 'pay_class_id', label: 'Pay class', type: 'ref', ref: 'pay_class', refKey: 'code', csv: 'pay_class', req: true },
      { k: 'hourly_rate', label: 'Rate per hour', type: 'num', req: true },
    ],
  },
  tm_equipment_rate: {
    label: 'T&M equipment rates', key: 'sheet_id,equipment_id', order: 'created_at',
    help: 'Billing rate per hour for a unit on a rate sheet. Units without one use their equipment rate.',
    fields: [
      { k: 'sheet_id', label: 'Rate sheet', type: 'ref', ref: 'tm_rate_sheet', refKey: 'name', csv: 'rate_sheet', req: true },
      { k: 'equipment_id', label: 'Equipment', type: 'ref', ref: 'equipment', refKey: 'equipment_no', csv: 'equipment_no', req: true },
      { k: 'hourly_rate', label: 'Rate per hour', type: 'num', req: true },
    ],
  },
  tm_employee_rate: {
    label: 'T&M employee rates', key: 'sheet_id,employee_id', order: 'created_at', officeEdit: true,
    help: 'Billing rate per hour for one person on a rate sheet. It is used instead of the pay class T&M rate on change orders and T&M tickets. The office can keep these.',
    fields: [
      { k: 'sheet_id', label: 'Rate sheet', type: 'ref', ref: 'tm_rate_sheet', refKey: 'name', csv: 'rate_sheet', req: true },
      { k: 'employee_id', label: 'Employee', type: 'ref', ref: 'employee', refKey: 'employee_no', csv: 'employee_no', req: true },
      { k: 'hourly_rate', label: 'Rate per hour', type: 'num', req: true },
      { k: 'note', label: 'Note' },
    ],
  },
  material_rate: {
    label: 'Material costs', key: 'material_id,effective_from', order: 'effective_from',
    help: 'Cost per unit of each material for the cost export. Add a new row with a later start date when the cost changes. A cost the office types on a line in Cost export wins over this.',
    fields: [
      { k: 'material_id', label: 'Material', type: 'ref', ref: 'material', refKey: 'code', csv: 'material_code', req: true },
      { k: 'effective_from', label: 'Starts', type: 'date' },
      { k: 'unit_cost', label: 'Cost per unit', type: 'num', req: true },
      { k: 'note', label: 'Note' },
    ],
  },
};

const SECTIONS = [
  ['users', 'Users'], ['jobs', 'Jobs'], ['schedjobs', 'Schedule jobs'], ['tags', 'Tags'],
  ...Object.entries(TABLES).map(([k, t]) => [k, t.label]),
  ['rates', 'Rates'], ['listsync', 'List sync'],
  ['signoff', 'Sign-off questions'], ['settings', 'Settings'],
];

export default function Admin() {
  // The section lives in the URL so the sidebar Setup tree can link straight to it.
  const [params, setParams] = useSearchParams();
  const sec = params.get('tab') || 'users';
  const section = params.get('section');
  const title = sec === 'settings'
    ? (section === 'export' ? 'Export to Accounting' : section === 'prefs' ? 'Preferences' : 'Settings')
    : (SECTIONS.find(([k]) => k === sec)?.[1] || 'Setup');
  return (
    <div className="page">
      <div className="page-head"><h1>{title}</h1></div>
      <div className="tabs wrap setup-tabs">
        {SECTIONS.map(([k, l]) => <button key={k} className={sec === k ? 'on' : ''} onClick={() => setParams({ tab: k })}>{l}</button>)}
      </div>
      {sec === 'users' && <Users />}
      {sec === 'jobs' && <Jobs />}
      {sec === 'schedjobs' && <ScheduleJobs />}
      {sec === 'tags' && <Tags />}
      {TABLES[sec] && <TableAdmin key={sec} name={sec} cfg={TABLES[sec]} />}
      {sec === 'rates' && <Rates />}
      {sec === 'listsync' && <ListSync />}
      {sec === 'signoff' && <Signoff />}
      {sec === 'settings' && <Settings section={section} />}
    </div>
  );
}

function Rates() {
  const [t, setT] = useState(new URLSearchParams(window.location.search).get('rate') || 'pay_class_rate');
  return (
    <section className="stack">
      <p className="muted small">Rates are seen only by office and admin users. Foremen never see a dollar amount.</p>
      <div className="chips-row">
        {Object.entries(RATE_TABLES).map(([k, c]) => <button key={k} className={`chip ${t === k ? 'on' : ''}`} onClick={() => setT(k)}>{c.label}</button>)}
      </div>
      <p className="small">{RATE_TABLES[t].help}</p>
      <TableAdmin key={t} name={t} cfg={RATE_TABLES[t]} />
    </section>
  );
}

// ---------------------------------------------------------------------------
const truthy = (v) => /^(y|yes|true|t|1|x|active)$/i.test(String(v).trim());
const falsy = (v) => /^(n|no|false|f|0|inactive)$/i.test(String(v).trim());
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

function display(f, row, refs) {
  const v = row[f.k];
  if (f.type === 'bool') return v ? 'Yes' : '';
  if (f.type === 'ref') return refs[f.ref]?.byId[v] || '';
  if (f.type === 'choice') return (f.options.find((o) => o[0] === v) || [, v ?? ''])[1];
  return v ?? '';
}

async function loadRefMaps(cfg) {
  const out = {};
  for (const f of cfg.fields.filter((x) => x.type === 'ref')) {
    const rows = must(await db.from(f.ref).select(`id,${f.refKey}`).limit(10000));
    out[f.ref] = {
      byId: Object.fromEntries(rows.map((r) => [r.id, r[f.refKey]])),
      byKey: Object.fromEntries(rows.map((r) => [norm(r[f.refKey]), r.id])),
      list: rows,
    };
  }
  return out;
}

const singular = (label) => (/equipment$/i.test(label) ? label : label.replace(/sses$/, 'ss').replace(/ies$/, 'y').replace(/([^s])s$/, '$1'));

export function TableAdmin({ name, cfg, readOnly = false }) {
  const [job, setJob] = useState('');
  const [edit, setEdit] = useState(null);
  const [importing, setImporting] = useState(false);
  const data = useLoad(async () => {
    let qq = db.from(name).select('*').order(cfg.order).limit(5000);
    if (cfg.byJob && job) qq = qq.eq('job_number', job.trim());
    const [rows, refs] = await Promise.all([qq.then(must), loadRefMaps(cfg)]);
    return { rows, refs };
  }, [name, job]);

  const refs = data.data?.refs || {};
  const columns = useMemo(() => [
    ...cfg.fields.map((f) => ({ key: f.k, label: f.label, num: f.type === 'num', get: (r) => display(f, r, refs) })),
    {
      key: 'source', label: 'Source', get: (r) => r.source,
      render: (r) => <span className={`tag ${r.source === 'test' ? 'warn' : ''}`} title={r.synced_at ? `Last synced ${new Date(r.synced_at).toLocaleString()}` : undefined}>{r.source}</span>,
    },
  ], [cfg, refs]);

  function template() {
    download(`${name}_template.csv`, toCsv([], [...cfg.fields.map((f) => ({ label: f.csv || f.k })), { label: 'external_id' }]));
  }

  const noun = singular(cfg.label);
  return (
    <SetupList
      noun={noun}
      plural={cfg.label}
      onAdd={readOnly ? undefined : () => setEdit({})}
      onImport={readOnly ? undefined : () => setImporting(true)}
      actions={!readOnly && <LinkButton icon="download" onClick={template}>CSV template</LinkButton>}
      activeFilter={cfg.fields.some((f) => f.k === 'active')}
      columns={columns}
      rows={data.data?.rows || []}
      loading={data.loading}
      error={data.error}
      onDetails={readOnly ? undefined : (r) => setEdit(r)}
      rowClassName={(r) => (r.active === false ? 'dim' : '')}
      exportName={name}
      paging={{ pageSize: 50, sizes: [25, 50, 100, 500] }}
      toolbar={cfg.byJob && <input className="hj-inline-input" placeholder="Job number" aria-label="Job number" value={job} onChange={(e) => setJob(e.target.value)} />}
      notes={<>
        {readOnly && <p className="small muted">View only. An admin changes these in Setup → Rates.</p>}
        <p className="muted small">Rows marked <span className="tag">test</span> are fake sample data. Rows filled by the Viewpoint list sync show <span className="tag">viewpoint</span>; point at the tag to see when it was last synced.</p>
      </>}
    >
      {edit && <EditRow name={name} cfg={cfg} row={edit} refs={refs} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); data.reload(); }} />}
      {importing && <ImportCsv name={name} cfg={cfg} onClose={() => setImporting(false)} onDone={data.reload} />}
    </SetupList>
  );
}

function EditRow({ name, cfg, row, refs, onClose, onSaved }) {
  const isNew = !row.id;
  const [v, setV] = useState(() => {
    const o = {};
    for (const f of cfg.fields) o[f.k] = row[f.k] ?? (f.type === 'bool' ? (f.k === 'active' ? true : false) : '');
    return o;
  });
  const [err, setErr] = useState('');

  async function save() {
    setErr('');
    const out = {};
    for (const f of cfg.fields) {
      let x = v[f.k];
      if (f.type === 'num') x = x === '' || x == null ? null : Number(x);
      else if (f.type === 'bool') x = Boolean(x);
      else if (typeof x === 'string') x = x.trim() || null;
      if (f.req && (x == null || x === '')) { setErr(`${f.label} is required.`); return; }
      if (f.type === 'date' && x == null) continue; // keep the database default
      out[f.k] = x;
    }
    const res = isNew ? await db.from(name).insert({ ...out, source: 'manual' }) : await db.from(name).update(out).eq('id', row.id);
    if (res.error) setErr(friendly(res.error)); else onSaved();
  }

  async function remove() {
    if (!confirm('Delete this row? If it is used on time cards, mark it inactive instead.')) return;
    const { error } = await db.from(name).delete().eq('id', row.id);
    if (error) setErr(/foreign key/i.test(error.message) ? 'It is used on time cards. Uncheck Active instead.' : friendly(error)); else onSaved();
  }

  return (
    <Modal title={isNew ? `Add ${cfg.label.toLowerCase()}` : 'Edit'} onClose={onClose}>
      <div className="stack">
        {cfg.fields.map((f) => (
          f.type === 'bool' ? (
            <label key={f.k} className="check"><input type="checkbox" checked={Boolean(v[f.k])} onChange={(e) => setV({ ...v, [f.k]: e.target.checked })} /> {f.label}</label>
          ) : f.type === 'ref' ? (
            <label key={f.k}>{f.label}
              <select value={v[f.k] || ''} onChange={(e) => setV({ ...v, [f.k]: e.target.value || null })}>
                <option value="">—</option>
                {(refs[f.ref]?.list || []).map((r) => <option key={r.id} value={r.id}>{r[f.refKey]}</option>)}
              </select>
            </label>
          ) : f.type === 'choice' ? (
            <label key={f.k}>{f.label}{f.req ? ' *' : ''}
              <select value={v[f.k] || ''} onChange={(e) => setV({ ...v, [f.k]: e.target.value || null })}>
                <option value="">—</option>
                {f.options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
          ) : f.type === 'date' ? (
            <label key={f.k}>{f.label}{f.req ? ' *' : ''}
              <input type="date" value={v[f.k] ?? ''} onChange={(e) => setV({ ...v, [f.k]: e.target.value })} />
            </label>
          ) : (
            <label key={f.k}>{f.label}{f.req ? ' *' : ''}
              <input value={v[f.k] ?? ''} inputMode={f.type === 'num' ? 'decimal' : undefined} onChange={(e) => setV({ ...v, [f.k]: e.target.value })} />
            </label>
          )
        ))}
        {!isNew && <p className="muted small">Source: {row.source}{row.external_id ? ` · external id ${row.external_id}` : ''}{row.synced_at ? ` · last synced ${new Date(row.synced_at).toLocaleString()}` : ''}</p>}
        {row.source === 'viewpoint' && <p className="small warn-text">This row comes from Viewpoint. Changes to fields Viewpoint owns are replaced at the next sync; change them in Viewpoint instead.</p>}
        <ErrorNote error={err} />
        <div className="actions">
          <button className="btn primary" onClick={save}>Save</button>
          {!isNew && <button className="btn ghost danger-text" onClick={remove}>Delete</button>}
          <button className="btn" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </Modal>
  );
}

function ImportCsv({ name, cfg, onClose, onDone }) {
  const cols = [...cfg.fields.map((f) => ({ ...f, src: f.csv || f.k })), { k: 'external_id', label: 'External id', src: 'external_id' }];
  const [parsed, setParsed] = useState(null);
  const [map, setMap] = useState({});
  const [refs, setRefs] = useState({});
  const [result, setResult] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { loadRefMaps(cfg).then(setRefs, (e) => setErr(friendly(e))); }, []);

  function onFile(file) {
    setResult(''); setErr('');
    Papa.parse(file, {
      header: true, skipEmptyLines: true,
      complete: (r) => {
        const headers = r.meta.fields || [];
        const m = {};
        for (const c of cols) {
          const want = [norm(c.src), norm(c.k), norm(c.label)];
          m[c.k] = headers.find((h) => want.includes(norm(h))) || '';
        }
        setMap(m);
        setParsed({ headers, rows: r.data });
      },
      error: (e) => setErr(e.message),
    });
  }

  const built = useMemo(() => {
    if (!parsed) return { ok: [], bad: [] };
    const ok = []; const bad = [];
    parsed.rows.forEach((raw, i) => {
      const out = {}; const problems = [];
      for (const c of cols) {
        const h = map[c.k];
        if (!h) continue;
        let x = raw[h] == null ? '' : String(raw[h]).trim();
        if (x === '') { if (c.req) problems.push(`${c.label} missing`); continue; }
        if (c.type === 'num') { x = Number(x.replace(/[$,]/g, '')); if (Number.isNaN(x)) { problems.push(`${c.label} not a number`); continue; } }
        else if (c.type === 'bool') { if (truthy(x)) x = true; else if (falsy(x)) x = false; else { problems.push(`${c.label} not yes/no`); continue; } }
        else if (c.type === 'choice') { const o = c.options.find(([k, l]) => norm(k) === norm(x) || norm(l) === norm(x)); if (!o) { problems.push(`${c.label} "${x}" not one of ${c.options.map((p) => p[0]).join(', ')}`); continue; } x = o[0]; }
        else if (c.type === 'ref') { const id = refs[c.ref]?.byKey[norm(x)]; if (!id) { problems.push(`${c.label} "${x}" not found`); continue; } x = id; }
        out[c.k] = x;
      }
      for (const c of cols) if (c.req && out[c.k] == null && !problems.some((p) => p.startsWith(c.label))) problems.push(`${c.label} missing`);
      if (problems.length) bad.push({ line: i + 2, problems });
      else {
        const keyVal = cfg.key.split(',').map((k) => out[k]).join('|');
        ok.push({ ...out, source: 'csv', external_id: out.external_id || keyVal });
      }
    });
    // last row wins for duplicate keys in the same file
    const seen = new Map();
    for (const r of ok) seen.set(cfg.key.split(',').map((k) => r[k]).join('|'), r);
    return { ok: [...seen.values()], bad };
  }, [parsed, map, refs]);

  async function run() {
    setBusy(true); setErr(''); setResult('');
    let n = 0;
    try {
      for (let i = 0; i < built.ok.length; i += 500) {
        const chunk = built.ok.slice(i, i + 500);
        must(await db.from(name).upsert(chunk, { onConflict: cfg.key, defaultToNull: false }));
        n += chunk.length;
      }
      setResult(`Imported ${n} row(s).`);
      onDone();
    } catch (e) { setErr(`${friendly(e)} (after ${n} rows)`); }
    setBusy(false);
  }

  return (
    <Modal title={`Import ${cfg.label.toLowerCase()} from CSV`} onClose={onClose} wide>
      <p className="muted small">Rows are matched on {cfg.key.replace(',', ' + ')}: existing rows are updated, new ones added. Lookups ({cols.filter((c) => c.type === 'ref').map((c) => c.src).join(', ') || 'none'}) use the other table’s code, so import those first.</p>
      <input type="file" accept=".csv,text/csv" onChange={(e) => e.target.files[0] && onFile(e.target.files[0])} />
      {parsed && (
        <>
          <h3>Columns</h3>
          <div className="map-grid">
            {cols.map((c) => (
              <label key={c.k}>{c.label}{c.req ? ' *' : ''}
                <select value={map[c.k] || ''} onChange={(e) => setMap({ ...map, [c.k]: e.target.value })}>
                  <option value="">(not in file)</option>
                  {parsed.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                </select>
              </label>
            ))}
          </div>
          <p><b>{built.ok.length}</b> row(s) ready · <b className={built.bad.length ? 'error-text' : ''}>{built.bad.length}</b> with problems (skipped)</p>
          {built.bad.length > 0 && (
            <ul className="small error-text scroll">
              {built.bad.slice(0, 50).map((b) => <li key={b.line}>Line {b.line}: {b.problems.join('; ')}</li>)}
            </ul>
          )}
          {built.ok.length > 0 && (
            <div className="grid-scroll">
              <table className="data small">
                <thead><tr>{cols.filter((c) => map[c.k]).map((c) => <th key={c.k}>{c.label}</th>)}</tr></thead>
                <tbody>
                  {built.ok.slice(0, 8).map((r, i) => (
                    <tr key={i}>{cols.filter((c) => map[c.k]).map((c) => <td key={c.k}>{c.type === 'ref' ? refs[c.ref]?.byId[r[c.k]] : String(r[c.k] ?? '')}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      <ErrorNote error={err} />
      {result && <p className="ok">{result}</p>}
      <div className="actions">
        <button className="btn primary" disabled={busy || !built.ok.length} onClick={run}>{busy ? 'Importing…' : `Import ${built.ok.length} row(s)`}</button>
        <button className="btn" onClick={onClose}>Close</button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
function Users() {
  const [edit, setEdit] = useState(null);
  const data = useLoad(async () => {
    const [users, emps, sched, crew] = await Promise.all([
      db.from('app_user').select('*').order('display_name').then(must),
      db.from('employee').select('id,employee_no,first_name,last_name').eq('active', true).order('last_name').limit(5000).then(must),
      db.from('v_schedule').select('foreman_name,foreman_viewpoint_key').not('foreman_viewpoint_key', 'is', null).gte('work_date', '2026-01-01').limit(5000).then(must),
      db.from('v_foremen').select('foreman_key,foreman_name,email').order('foreman_name').then(must),
    ]);
    const fm = {};
    for (const s of sched) fm[s.foreman_viewpoint_key] = s.foreman_name;
    return { users, emps, crew, foremen: Object.entries(fm).map(([k, n]) => ({ key: k, name: n })).sort((a, b) => a.name.localeCompare(b.name)) };
  }, []);

  return (
    <section className="panel stack">
      <div className="filter-row">
        <p className="muted small grow">People who can sign in. Foremen see their own cards; office approves and runs payroll; admin also manages setup.</p>
        <button className="btn small primary" onClick={() => setEdit({})}>+ Add user</button>
      </div>
      <ErrorNote error={data.error} />
      {data.data && (
        <table className="data">
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Schedule foreman</th><th>Active</th><th /></tr></thead>
          <tbody>
            {data.data.users.map((u) => (
              <tr key={u.email} className={u.active ? '' : 'dim'}>
                <td>{u.display_name}</td><td>{u.email}</td><td>{u.role}</td>
                <td>{data.data.foremen.find((f) => f.key === u.foreman_viewpoint_key)?.name || u.foreman_viewpoint_key || ''}</td>
                <td>{u.active ? 'Yes' : 'No'}</td>
                <td><button className="btn small" onClick={() => setEdit(u)}>Edit</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {edit && <EditUser user={edit} lists={data.data} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); data.reload(); }} />}
    </section>
  );
}

function EditUser({ user, lists, onClose, onSaved }) {
  const isNew = !user.email;
  const [v, setV] = useState({
    email: user.email || '', display_name: user.display_name || '', role: user.role || 'foreman',
    employee_id: user.employee_id || '', foreman_viewpoint_key: user.foreman_viewpoint_key || '', active: user.active ?? true,
    crew_name: user.crew_name || '',
  });
  const [err, setErr] = useState('');
  async function save() {
    const row = { ...v, email: v.email.trim().toLowerCase(), display_name: v.display_name.trim(), employee_id: v.employee_id || null, foreman_viewpoint_key: v.foreman_viewpoint_key || null, crew_name: v.crew_name || null };
    if (!row.email || !row.display_name) { setErr('Email and name are required.'); return; }
    const res = isNew ? await db.from('app_user').insert(row) : await db.from('app_user').update(row).eq('email', user.email);
    if (res.error) setErr(friendly(res.error)); else onSaved();
  }
  return (
    <Modal title={isNew ? 'Add user' : 'Edit user'} onClose={onClose}>
      <div className="stack">
        <label>Sign-in email<input type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} /></label>
        <label>Name<input value={v.display_name} onChange={(e) => setV({ ...v, display_name: e.target.value })} /></label>
        <label>Role
          <select value={v.role} onChange={(e) => setV({ ...v, role: e.target.value })}>
            <option value="foreman">Foreman</option><option value="office">Office</option><option value="admin">Admin</option>
          </select>
        </label>
        <label>Crew schedule name (links scheduled days and cards the office kept for them)
          <select value={v.crew_name} onChange={(e) => {
            const f = lists.crew.find((x) => x.foreman_key === e.target.value);
            setV({ ...v, crew_name: e.target.value, display_name: v.display_name || f?.foreman_name || '' });
          }}>
            <option value="">—</option>
            {lists.crew.map((f) => <option key={f.foreman_key} value={f.foreman_key}>{f.foreman_name}{f.email && f.email !== user.email ? ` (linked to ${f.email})` : ''}</option>)}
          </select>
        </label>
        <label>Schedule foreman (matches the Viewpoint crew schedule)
          <select value={v.foreman_viewpoint_key} onChange={(e) => {
            const f = lists.foremen.find((x) => x.key === e.target.value);
            setV({ ...v, foreman_viewpoint_key: e.target.value, display_name: v.display_name || f?.name || '' });
          }}>
            <option value="">—</option>
            {lists.foremen.map((f) => <option key={f.key} value={f.key}>{f.name}</option>)}
          </select>
        </label>
        <label>Employee record (puts them on their own crew)
          <select value={v.employee_id} onChange={(e) => setV({ ...v, employee_id: e.target.value })}>
            <option value="">—</option>
            {lists.emps.map((e) => <option key={e.id} value={e.id}>{e.last_name}, {e.first_name} #{e.employee_no}</option>)}
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={v.active} onChange={(e) => setV({ ...v, active: e.target.checked })} /> Active</label>
        <ErrorNote error={err} />
        <div className="actions"><button className="btn primary" onClick={save}>Save</button><button className="btn" onClick={onClose}>Cancel</button></div>
      </div>
    </Modal>
  );
}

function Jobs() {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState([]);
  useEffect(() => {
    const t = setTimeout(async () => {
      let qq = db.from('v_jobs').select('*').order('job_number', { ascending: false }).limit(200);
      const s = q.trim().replace(/[%,()]/g, ' ');
      if (s) qq = qq.or(`job_number.ilike.${s}%,job_name.ilike.%${s}%`);
      else qq = qq.or('on_monday_report.eq.true,last_scheduled.not.is.null,is_test.eq.true');
      const { data } = await qq;
      setRows(data || []);
    }, 200);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <section className="panel stack">
      <p className="muted small">Jobs come from ILS (fabric_job), the Monday Morning Report and the crew schedule. They are read only here. With no search, active jobs are shown.</p>
      <input placeholder="Search job number or name" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="grid-scroll">
        <table className="data">
          <thead><tr><th>Job</th><th>Name</th><th>Customer</th><th>Superintendent</th><th>PM</th><th>Last scheduled</th><th>Sources</th></tr></thead>
          <tbody>
            {rows.map((j) => (
              <tr key={j.job_number}>
                <td><b>{j.job_number}</b></td><td>{j.job_name}</td><td>{j.customer}</td><td>{j.superintendent}</td><td>{j.pm}</td>
                <td>{j.last_scheduled ? niceDate(j.last_scheduled) : ''}</td>
                <td className="small">{[j.in_ils && 'ILS', j.on_monday_report && 'MMR', j.last_scheduled && 'Schedule', j.is_test && 'test'].filter(Boolean).join(' · ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Signoff() {
  const data = useLoad(async () => must(await db.from('signoff_question').select('*').order('sort')), []);
  const [err, setErr] = useState('');
  const [prompt, setPrompt] = useState('');
  const run = async (p) => { setErr(''); const { error } = await p; if (error) setErr(friendly(error)); data.reload(); };
  return (
    <section className="panel stack">
      <p className="muted small">Each employee on a card answers each active question Yes, No or Waived. Inactive questions stay on old cards.</p>
      <ErrorNote error={err || data.error} />
      {(data.data || []).map((q) => (
        <div key={q.id} className="filter-row">
          <input className="grow" defaultValue={q.prompt} onBlur={(e) => e.target.value.trim() && e.target.value !== q.prompt && run(db.from('signoff_question').update({ prompt: e.target.value.trim() }).eq('id', q.id))} />
          <input style={{ width: 70 }} type="number" defaultValue={q.sort} onBlur={(e) => Number(e.target.value) !== q.sort && run(db.from('signoff_question').update({ sort: Number(e.target.value) }).eq('id', q.id))} />
          <label className="check"><input type="checkbox" checked={q.active} onChange={(e) => run(db.from('signoff_question').update({ active: e.target.checked }).eq('id', q.id))} /> Active</label>
        </div>
      ))}
      <div className="filter-row">
        <input className="grow" placeholder="New question" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        <button className="btn" disabled={!prompt.trim()} onClick={() => { run(db.from('signoff_question').insert({ prompt: prompt.trim(), sort: ((data.data || []).at(-1)?.sort || 0) + 10 })); setPrompt(''); }}>Add</button>
      </div>
    </section>
  );
}

const FIELDS_HELP = 'employee_no, employee_name, pay_class, job_number, cost_code, hour_code, accounting_code, work_date, shift, hours';
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function Settings({ section }) {
  const showPrefs = section !== 'export';
  const showExport = section !== 'prefs';
  const { reload } = useSession();
  const data = useLoad(async () => Object.fromEntries(must(await db.from('setting').select('*')).map((r) => [r.key, r.value])), []);
  const [fmt, setFmt] = useState('');
  const [costFmt, setCostFmt] = useState('');
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  useEffect(() => {
    if (!data.data) return;
    setFmt(JSON.stringify(data.data.payroll_format, null, 2));
    setCostFmt(JSON.stringify(data.data.cost_export_format || DEFAULT_COST_FORMAT, null, 2));
  }, [data.data]);
  function saveCostFmt() {
    try {
      const v = JSON.parse(costFmt);
      const problem = checkFormat(v);
      if (problem) throw new Error(problem);
      put('cost_export_format', v);
    } catch (e) { setErr(`Cost export layout: ${e.message}`); }
  }

  async function put(key, value) {
    setErr(''); setOk('');
    const { error } = await db.from('setting').upsert({ key, value }, { onConflict: 'key' });
    if (error) setErr(friendly(error)); else { setOk('Saved.'); data.reload(); reload(); }
  }
  function saveFmt() {
    try {
      const v = JSON.parse(fmt);
      if (!Array.isArray(v.columns) || !v.columns.length) throw new Error('"columns" must be a list.');
      for (const c of v.columns) if (!c.header || (!c.field && !('value' in c))) throw new Error('Each column needs "header" and either "field" or "value".');
      put('payroll_format', v);
    } catch (e) { setErr(`Payroll format: ${e.message}`); }
  }

  if (!data.data) return <section className="panel"><ErrorNote error={data.error} /></section>;
  const s = data.data;
  return (
    <section className="panel stack">
      {showPrefs && <>
      <label className="check"><input type="checkbox" checked={s.clear_approval_on_edit !== false} onChange={(e) => put('clear_approval_on_edit', e.target.checked)} /> Editing hours on an approved card sends it back to Submitted</label>
      <label className="check"><input type="checkbox" checked={s.require_signoff !== false} onChange={(e) => put('require_signoff', e.target.checked)} /> Require every sign-off answer before a card can be submitted</label>
      <label>Pay week starts on
        <select value={Number(s.pay_week_start ?? 1)} onChange={(e) => put('pay_week_start', Number(e.target.value))}>
          {DAYS.map((d, i) => <option key={i} value={i}>{d}</option>)}
        </select>
      </label>
      </>}
      {showExport && <>
      <h2>Payroll file layout</h2>
      <p className="muted small">JSON. Set <code>delimiter</code>, <code>header</code> (true/false), <code>date_format</code> (e.g. MM/DD/YYYY or YYYY-MM-DD), <code>extension</code>, and <code>columns</code> in order. Each column has a <code>header</code> and either a <code>field</code> ({FIELDS_HELP}) or a fixed <code>value</code>. Match this to the Viewpoint timecard import once payroll confirms the layout.</p>
      <textarea className="mono" rows={18} value={fmt} onChange={(e) => setFmt(e.target.value)} />
      <div className="actions"><button className="btn primary" onClick={saveFmt}>Save layout</button></div>
      <h2>Cost export layout</h2>
      <p className="muted small">JSON, same idea as the payroll layout, for Cost export. <code>group_by</code> is <code>job_cost_code</code> or <code>job_cost_code_day</code>. Each column has a <code>header</code> and either a <code>field</code> ({COST_FIELDS.join(', ')}) or a fixed <code>value</code>. Dates use <code>date_format</code>.</p>
      <textarea className="mono" rows={18} value={costFmt} onChange={(e) => setCostFmt(e.target.value)} />
      <div className="actions"><button className="btn primary" onClick={saveCostFmt}>Save cost layout</button></div>
      </>}
      <ErrorNote error={err} />
      {ok && <p className="ok">{ok}</p>}
    </section>
  );
}
