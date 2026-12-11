import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { legacySetupPath } from '../lib/setupList.js';
import Papa from 'papaparse';
import { db, must, friendly } from '../lib/supabase.js';
import { useSession } from '../lib/session.jsx';
import { toCsv, download } from '../lib/csv.js';
import { Modal, ErrorNote, useLoad } from '../components/ui.jsx';
import SetupList from '../components/hj/SetupList.jsx';
import Icon from '../components/hj/Icon.jsx';
import { getSetupValue, putSetupValue, getLocalSetupValue, LOCAL_NOTE } from '../lib/setupStore.js';
import { PAYROLL_LOCK_KEY, normalizeLock } from '../lib/payrollLock.js';

// Setup tables. key = natural key used for CSV upsert. ref = lookup by another table's key.
/*
 * grid: the columns shown first, in HeavyJob order ({ k, label?, get?(row, refs), band?, keyCol?, inline? }).
 *   keyCol: HeavyJob's gray frozen key column (Code, Full Name / Description).
 *   inline: 'ref' | 'choice' - the cell is a small select that saves at once (Pay Class, Equipment Type).
 * Every other field stays available under Choose Columns.
 */
/*
 * legacy: HeavyJob fields that were kept in one setting row before they became real columns
 *   (pay_class.union_code, vendor.description / address / phone, cost_adjustment.description /
 *   cost_code). { key, id, fields: [{ k }], single }: the setting is keyed by the row's natural
 *   key; single maps id → one value (pay_class_union), otherwise id → { field: value }.
 *   It is only read, as a fallback when the column is empty; saves write the column.
 */
// Full Name as HeavyJob shows it: "Conner, Daniel".
export const employeeFullName = (r) => [r?.last_name, r?.first_name].map((x) => String(x ?? '').trim()).filter(Boolean).join(', ');
// Accounting Code: the Viewpoint id when there is one, else the employee number without leading zeros (07280 → 7280).
export const employeeAccountingCode = (r) => (r?.external_id ? String(r.external_id) : String(r?.employee_no ?? '').trim().replace(/^0+(?=\d)/, ''));
const extraOf = (refs, key, id, field) => {
  const v = refs?.$s?.[key]?.[id];
  if (field == null) return v == null || typeof v === 'object' ? '' : String(v);
  return v && typeof v === 'object' && v[field] != null ? String(v[field]) : '';
};
// The column's value; the old setting's value only when the column is empty or not there.
const colOr = (r, col, legacy) => (r?.[col] != null && r[col] !== '' ? String(r[col]) : legacy);
// Old setting equipment_rental = [equipment_no], read only for units whose is_rental is unknown.
export const RENTAL_KEY = 'equipment_rental';
const rentalList = (refs) => (Array.isArray(refs?.$s?.[RENTAL_KEY]) ? refs.$s[RENTAL_KEY] : []);
export const isRental = (r, refs) => (typeof r?.is_rental === 'boolean' ? r.is_rental : rentalList(refs).includes(r?.equipment_no));
export const TABLES = {
  employee: {
    label: 'Employees', key: 'employee_no', order: 'last_name',
    grid: [
      { k: 'employee_no', label: 'Code', keyCol: true },
      { k: 'full_name', label: 'Full Name', get: (r) => employeeFullName(r), keyCol: true },
      { k: 'first_name', label: 'First Name' },
      { k: 'last_name', label: 'Last Name' },
      { k: 'pay_class_id', label: 'Pay Class', inline: 'ref' },
      { k: 'accounting_code', label: 'Accounting Code', get: (r) => employeeAccountingCode(r) },
    ],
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
    label: 'Pay classes', plural: 'Pay Classes', key: 'code', order: 'code',
    grid: [
      { k: 'code', label: 'Code', keyCol: true },
      { k: 'description', label: 'Description' },
      { k: 'accounting_code', label: 'Accounting Code', band: 'Accounting' },
      { k: 'union_code', label: 'Union Code', band: 'Accounting', get: (r, refs) => colOr(r, 'union_code', extraOf(refs, 'pay_class_union', r.code)) },
    ],
    // pay_class.union_code; the old setting pay_class_union { [code]: 'L-181' } is read as a fallback.
    legacy: { key: 'pay_class_union', id: 'code', single: true, fields: [{ k: 'union_code' }] },
    fields: [
      { k: 'code', label: 'Code', req: true },
      { k: 'description', label: 'Description', req: true },
      { k: 'accounting_code', label: 'Accounting code' },
      { k: 'union_code', label: 'Union code' },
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
    grid: [
      { k: 'equipment_no', label: 'Code', keyCol: true },
      { k: 'description', label: 'Description', keyCol: true },
      { k: 'category', label: 'Equipment Type', inline: 'choice' },
      // equipment.is_rental; the box saves at once.
      { k: 'rental', label: 'Rental', get: (r, refs) => (isRental(r, refs) ? 'Yes' : ''), inline: 'rental' },
      { k: 'accounting_code', label: 'Accounting Code', get: (r) => r.external_id || '' },
    ],
    fields: [
      { k: 'equipment_no', label: 'Equipment #', req: true },
      { k: 'description', label: 'Description', req: true },
      { k: 'category', label: 'Equipment type' },
      { k: 'is_rental', label: 'Rental', type: 'bool' },
      { k: 'default_operator_id', label: 'Default operator', type: 'ref', ref: 'employee', refKey: 'employee_no', csv: 'default_operator' },
      { k: 'active', label: 'Active', type: 'bool' },
    ],
  },
  vendor: {
    label: 'Vendors', key: 'vendor_no', order: 'name', pageSize: 10,
    // HeavyJob's Vendor List has no Show ACTIVE select: inactive vendors show only when searched for.
    searchInactive: true,
    grid: [
      { k: 'name', label: 'Name' },
      { k: 'description', label: 'Description', get: (r, refs) => colOr(r, 'description', extraOf(refs, 'vendor_extras', r.vendor_no, 'description')) },
      { k: 'address', label: 'Address', get: (r, refs) => colOr(r, 'address', extraOf(refs, 'vendor_extras', r.vendor_no, 'address')) },
      { k: 'phone', label: 'Phone', get: (r, refs) => colOr(r, 'phone', extraOf(refs, 'vendor_extras', r.vendor_no, 'phone')) },
    ],
    // vendor.description / address / phone; the old setting vendor_extras is read as a fallback.
    legacy: { key: 'vendor_extras', id: 'vendor_no', fields: [{ k: 'description' }, { k: 'address' }, { k: 'phone' }] },
    fields: [
      { k: 'vendor_no', label: 'Vendor #', req: true },
      { k: 'name', label: 'Name', req: true },
      { k: 'description', label: 'Description' },
      { k: 'address', label: 'Address' },
      { k: 'phone', label: 'Phone' },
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
    label: 'Non-work hour codes', key: 'code', order: 'sort',
    fields: [
      { k: 'code', label: 'Code', req: true },
      { k: 'description', label: 'Description', req: true },
      { k: 'paid', label: 'Paid', type: 'bool' },
      { k: 'sort', label: 'Sort', type: 'num' },
      { k: 'active', label: 'Active', type: 'bool' },
    ],
  },
};

export const costAdjustmentSentence = (r) => (r.method === 'percent' ? `${Number(r.amount)}% of ${r.applies_to} cost` : `$${Number(r.amount).toFixed(2)} per ${r.applies_to} hour`);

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
    grid: [
      { k: 'code', label: 'Code' },
      { k: 'description', label: 'Description' },
      { k: 'method', label: 'Method of Calculation', get: () => 'Base Wages' },
      { k: 'rate_per_100', label: 'Rate', get: (r) => (r.rate_per_100 == null ? '' : `${Number(r.rate_per_100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })} %`) },
    ],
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
    grid: [
      { k: 'name', label: 'Code' },
      { k: 'description', label: 'Description', get: (r, refs) => colOr(r, 'description', extraOf(refs, 'cost_adjustment_meta', r.name, 'description')) || costAdjustmentSentence(r) },
      { k: 'type', label: 'Type', get: (r) => (r.method === 'percent' ? 'Percent' : 'Dollar') },
      { k: 'assigned_cost_code', label: 'Assigned Cost Code', get: (r, refs) => colOr(r, 'cost_code', extraOf(refs, 'cost_adjustment_meta', r.name, 'cost_code')) },
    ],
    // cost_adjustment.description / cost_code; the old setting cost_adjustment_meta is read as a fallback.
    legacy: { key: 'cost_adjustment_meta', id: 'name', fields: [{ k: 'description' }, { k: 'cost_code' }] },
    help: 'Added on top of wages or equipment cost: a percent (payroll taxes, insurance) or an amount per hour (small tools, fuel).',
    fields: [
      { k: 'name', label: 'Name', req: true },
      { k: 'applies_to', label: 'Applies to', type: 'choice', options: [['labor', 'Labor'], ['equipment', 'Equipment']], req: true },
      { k: 'method', label: 'How', type: 'choice', options: [['percent', 'Percent of cost'], ['per_hour', 'Dollars per hour']], req: true },
      { k: 'amount', label: 'Amount', type: 'num', req: true },
      { k: 'sort', label: 'Sort', type: 'num' },
      { k: 'description', label: 'Description' },
      { k: 'cost_code', label: 'Assigned cost code' },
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

// Old /admin?tab=… links go to the Setup page that replaced each tab.
export default function Admin() {
  const loc = useLocation();
  return <Navigate to={legacySetupPath(loc.search)} replace />;
}

// HeavyJob's grid generation per rate list (A6): DataTables lists for rates and workers' comp,
// the newer grid for cost adjustments and equipment rates.
export const RATE_VARIANT = {
  pay_class_rate: 'datatables', employee_rate: 'datatables', workers_comp: 'datatables',
  cost_adjustment: 'grid', equipment_rate: 'grid',
};

// A Setup page made of one or more rate tables, picked with tabs.
export function RatePage({ tables }) {
  const [t, setT] = useState(() => {
    const want = new URLSearchParams(window.location.search).get('rate');
    return tables.includes(want) ? want : tables[0];
  });
  return (
    <section className="stack">
      <p className="muted small">Rates are seen only by office and admin users. Foremen never see a dollar amount.</p>
      {tables.length > 1 && (
        <div className="hj-tabs" role="tablist">
          {tables.map((k) => <button key={k} role="tab" aria-selected={t === k} className={t === k ? 'on' : ''} onClick={() => setT(k)}>{RATE_TABLES[k].label}</button>)}
        </div>
      )}
      <p className="small">{RATE_TABLES[t].help}</p>
      <TableAdmin key={t} name={t} cfg={RATE_TABLES[t]} variant={RATE_VARIANT[t] || 'grid'} />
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

export async function loadRefMaps(cfg) {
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

// Columns for a setup table: cfg.grid first (HeavyJob order), then every other field hidden.
export function gridColumns(cfg, refs = {}) {
  const fieldCols = cfg.fields.map((f) => ({ key: f.k, label: f.label, num: f.type === 'num', get: (r) => display(f, r, refs) }));
  const source = {
    key: 'source', label: 'Source', get: (r) => r.source,
    render: (r) => <span className={`tag ${r.source === 'test' ? 'warn' : ''}`} title={r.source === 'test' ? 'Sample data' : r.synced_at ? `Last synced ${new Date(r.synced_at).toLocaleString()}` : undefined}>{r.source === 'test' ? 'TEST' : r.source}</span>,
  };
  if (!cfg.grid) return [...fieldCols, source];
  const shown = cfg.grid.map((g) => {
    const base = fieldCols.find((c) => c.key === g.k) || { key: g.k };
    return { ...base, key: g.k, label: g.label || base.label, band: g.band, keyCol: g.keyCol, inline: g.inline, get: g.get ? (r) => g.get(r, refs) : base.get };
  });
  const rest = [...fieldCols, source].filter((c) => !cfg.grid.some((g) => g.k === c.key)).map((c) => ({ ...c, hidden: true }));
  return [...shown, ...rest];
}

const singular = (label) => (/equipment$/i.test(label) ? label : label.replace(/sses$/, 'ss').replace(/ies$/, 'y').replace(/([^s])s$/, '$1'));

// Employees HeavyJob flags in red: no first or last name, or an all-zero code (A9).
export const employeeInvalid = (r) => !String(r?.first_name ?? '').trim() || !String(r?.last_name ?? '').trim() || /^0+$/.test(String(r?.employee_no ?? '').trim());
const ROW_INVALID = { employee: employeeInvalid };

/*
 * Inline select cell (A8): a compact select bound to a ref list or choices. Saving updates the
 * row at once and flashes it. Viewpoint rows keep Viewpoint's value (change it in Viewpoint).
 */
function InlineSelect({ name, field, label, row, options, onSaved }) {
  const [v, setV] = useState(row[field] ?? '');
  const [flash, setFlash] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { setV(row[field] ?? ''); }, [row[field]]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!flash) return undefined;
    const t = setTimeout(() => setFlash(false), 600);
    return () => clearTimeout(t);
  }, [flash]);
  const locked = row.source === 'viewpoint';
  async function change(next) {
    setV(next); setErr('');
    const { error } = await db.from(name).update({ [field]: next || null }).eq('id', row.id);
    if (error) { setErr(friendly(error)); setV(row[field] ?? ''); return; }
    setFlash(true);
    onSaved?.(next || null);
  }
  return (
    <span className={`hj-inline-cell${flash ? ' flash' : ''}`}>
      <select
        className="hj-inline-select" aria-label={`${label} for ${row.employee_no || row.equipment_no || row.code || ''}`.trim()} value={v ?? ''} disabled={locked}
        title={locked ? 'This row comes from Viewpoint. Change it in Viewpoint; the next sync would replace it here.' : err || undefined}
        onChange={(e) => change(e.target.value)}
      >
        <option value="">—</option>
        {options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
    </span>
  );
}

// Old setting keys a table reads as fallbacks for its columns (legacy fields, Rental).
const settingKeys = (cfg) => [cfg.legacy?.key, cfg.grid?.some((g) => g.inline === 'rental') ? RENTAL_KEY : null].filter(Boolean);

// Rental checkbox (E1): saves equipment.is_rental at once.
export function RentalBox({ row, on, onSaved }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function flip() {
    setBusy(true); setErr('');
    const { error } = await db.from('equipment').update({ is_rental: !on }).eq('id', row.id);
    setBusy(false);
    if (error) setErr(friendly(error)); else onSaved?.(!on);
  }
  return (
    <span className="hj-check-cell">
      <input type="checkbox" aria-label={`Rental for ${row.equipment_no}`} checked={on} disabled={busy} onChange={flip} title={err || undefined} />
      {err && <span className="small warn-text" role="alert">{err}</span>}
    </span>
  );
}

export function TableAdmin({ name, cfg, readOnly = false, head, variant = 'classic' }) {
  const st = useSettings();
  const [localTick, setLocalTick] = useState(0);
  const [job, setJob] = useState('');
  const [edit, setEdit] = useState(null);
  const [importing, setImporting] = useState(false);
  const [patched, setPatched] = useState({});
  const data = useLoad(async () => {
    let qq = db.from(name).select('*').order(cfg.order).limit(5000);
    if (cfg.byJob && job) qq = qq.eq('job_number', job.trim());
    const [rows, refs] = await Promise.all([qq.then(must), loadRefMaps(cfg)]);
    return { rows, refs };
  }, [name, job]);

  const keys = settingKeys(cfg);
  const refs = useMemo(() => {
    const base = data.data?.refs || {};
    if (!keys.length) return base;
    const $s = Object.fromEntries(keys.map((k) => [k, getSetupValue(st.s, k, k === RENTAL_KEY ? [] : {})]));
    return { ...base, $s };
  }, [data.data, st.s, localTick]); // eslint-disable-line react-hooks/exhaustive-deps
  // A value kept only in this browser because the setting row could not be written.
  const localOnly = st.s && keys.some((k) => st.s[k] == null && getLocalSetupValue(k) !== undefined);
  const rowsRaw = data.data?.rows || [];
  const rows = useMemo(() => rowsRaw.map((r) => (patched[r.id] ? { ...r, ...patched[r.id] } : r)), [rowsRaw, patched]);
  const columns = useMemo(() => gridColumns(cfg, refs).map((c) => {
    if (c.inline === 'rental') {
      return {
        ...c, sortable: true, filterable: false,
        render: (r) => (readOnly ? (c.get(r, refs) ? '✓' : '') : (
          <RentalBox row={r} on={isRental(r, refs)} onSaved={(val) => setPatched((p) => ({ ...p, [r.id]: { ...(p[r.id] || {}), is_rental: val } }))} />
        )),
      };
    }
    if (!c.inline || readOnly) return c;
    const f = cfg.fields.find((x) => x.k === c.key) || {};
    const options = c.inline === 'ref'
      ? (refs[f.ref]?.list || []).map((r) => [r.id, r[f.refKey]])
      : [...new Set(rowsRaw.map((r) => r[c.key]).filter(Boolean))].sort().map((x) => [x, x]);
    return {
      ...c,
      render: (r) => (
        <InlineSelect name={name} field={c.key} label={c.label} row={r} options={options}
          onSaved={(val) => setPatched((p) => ({ ...p, [r.id]: { ...(p[r.id] || {}), [c.key]: val } }))} />
      ),
    };
  }), [cfg, refs, rowsRaw, readOnly, name]); // eslint-disable-line react-hooks/exhaustive-deps
  const firstKey = cfg.grid?.[0]?.k || cfg.fields[0]?.k;

  function template() {
    download(`${name}_template.csv`, toCsv([], [...cfg.fields.map((f) => ({ label: f.csv || f.k })), { label: 'external_id' }]));
  }

  const noun = singular(cfg.plural || cfg.label);
  return (
    <SetupList
      noun={noun}
      plural={cfg.plural || cfg.label}
      onAdd={readOnly ? undefined : () => setEdit({})}
      onImport={readOnly ? undefined : () => setImporting(true)}
      onTemplate={readOnly ? undefined : template}
      activeFilter={cfg.fields.some((f) => f.k === 'active') && !cfg.searchInactive}
      columns={columns}
      rows={rows}
      loading={data.loading}
      error={data.error}
      onDetails={readOnly ? undefined : (r) => setEdit(r)}
      rowAction={readOnly || variant !== 'datatables' ? undefined : { label: 'Edit', icon: 'pencil', onClick: (r) => setEdit(r) }}
      rowClassName={(r) => (r.active === false ? 'dim' : '')}
      rowInvalid={ROW_INVALID[name]}
      variant={variant}
      initialSort={firstKey ? { key: firstKey, dir: 'asc' } : undefined}
      exportName={name}
      paging={cfg.pageSize ? { pageSize: cfg.pageSize, sizes: [10, 25, 50, 100] } : { pageSize: 50, sizes: [25, 50, 100, 500] }}
      head={head}
      toolbar={cfg.byJob && <input className="hj-inline-input" placeholder="Job number" aria-label="Job number" value={job} onChange={(e) => setJob(e.target.value)} />}
      notes={(readOnly || localOnly) && (
        <>
          {readOnly && <p className="small muted">View only. An admin changes these in Setup → Rates.</p>}
          {localOnly && <p className="small warn-text">{LOCAL_NOTE}</p>}
        </>
      )}
      gridOptions={cfg.searchInactive ? { searchOnly: (r) => r.active === false } : undefined}
      help="Sample rows are marked TEST"
    >
      {edit && (
        <EditRow
          name={name} cfg={cfg} row={edit} refs={refs}
          defaults={name === 'employee' && st.s?.default_pay_class_id ? { pay_class_id: st.s.default_pay_class_id } : undefined}
          legacy={cfg.legacy ? refs.$s?.[cfg.legacy.key] || {} : undefined}
          onClose={() => setEdit(null)} onSaved={() => { setEdit(null); setLocalTick((t) => t + 1); data.reload(); }}
        />
      )}
      {importing && <ImportCsv name={name} cfg={cfg} onClose={() => setImporting(false)} onDone={data.reload} />}
    </SetupList>
  );
}

/*
 * cfg.legacy helpers: the old setting's values for a row (extraInitial) and the setting with a
 * row's values changed (extraNext). The edit modal uses extraInitial to fill empty columns.
 */
export function extraInitial(ex, value, id) {
  const cur = value?.[id];
  return Object.fromEntries(ex.fields.map((f) => [f.k, ex.single ? (cur == null || typeof cur === 'object' ? '' : String(cur)) : String(cur?.[f.k] ?? '')]));
}
export function extraNext(ex, value, oldId, id, xv) {
  const next = { ...(value || {}) };
  if (oldId != null && oldId !== id) delete next[oldId];
  if (ex.single) {
    const val = String(xv[ex.fields[0].k] ?? '').trim();
    if (val) next[id] = val; else delete next[id];
  } else {
    const obj = Object.fromEntries(ex.fields.map((f) => [f.k, String(xv[f.k] ?? '').trim()]).filter(([, x]) => x));
    if (Object.keys(obj).length) next[id] = obj; else delete next[id];
  }
  return next;
}

// defaults: values for a new row (Setup Defaults, I7: an employee's pay class).
// legacy: the old setting value for cfg.legacy; it fills a column that is still empty on this row.
export function EditRow({ name, cfg, row, refs, onClose, onSaved, legacy, defaults }) {
  const isNew = !row.id;
  const [v, setV] = useState(() => {
    const o = {};
    const old = !isNew && cfg.legacy && legacy ? extraInitial(cfg.legacy, legacy, row[cfg.legacy.id]) : {};
    for (const f of cfg.fields) {
      const cur = row[f.k] === '' ? null : row[f.k];
      o[f.k] = cur ?? (old[f.k] || undefined) ?? (isNew ? defaults?.[f.k] : undefined) ?? (f.type === 'bool' ? (f.k === 'active' ? true : false) : '');
    }
    if (name === 'equipment' && typeof row.is_rental !== 'boolean' && !isNew) o.is_rental = isRental(row, refs);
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
    if (res.error) { setErr(friendly(res.error)); return; }
    onSaved();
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

export function ImportCsv({ name, cfg, onClose, onDone }) {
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
export function Users() {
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

// JOB TAGS strip text: "Click to select" until tags are picked, then their names.
export function jobTagsText(tags, ids, empty = 'Click to select') {
  const names = tags.filter((t) => ids.includes(t.id)).map((t) => t.name);
  if (!names.length) return empty;
  return names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(', ');
}

export function Signoff() {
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

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Settings rows as { key: value }, with a saver.
export function useSettings() {
  const { reload } = useSession();
  const data = useLoad(async () => Object.fromEntries(must(await db.from('setting').select('*')).map((r) => [r.key, r.value])), []);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  async function put(key, value) {
    setErr(''); setOk('');
    const { error } = await db.from('setting').upsert({ key, value }, { onConflict: 'key' });
    if (error) setErr(friendly(error)); else { setOk('Saved.'); data.reload(); reload(); }
  }
  // Several settings in one save (Preferences → Save).
  async function putMany(values) {
    const rows = Object.entries(values).map(([key, value]) => ({ key, value }));
    setErr(''); setOk('');
    if (!rows.length) { setOk('Nothing to save.'); return true; }
    const { error } = await db.from('setting').upsert(rows, { onConflict: 'key' });
    if (error) { setErr(friendly(error)); return false; }
    setOk('Saved.'); data.reload(); reload?.();
    return true;
  }
  return { s: data.data, error: data.error, err, setErr, ok, put, putMany };
}

/*
 * Preferences (HeavyJob 39), stored in the key/value setting table.
 * Live today: clear_approval_on_edit (Clear / Keep Approvals), require_signoff, pay_week_start.
 * The rest are saved for when the matching rules are built; they do not change approvals yet.
 */
export const PREF_APPROVALS = [
  ['approvals_approve', 'Approve', true],
  ['approvals_review', 'Review', true],
  ['approvals_accept', 'Accept', false],
];
export const PREF_CHECKS = [
  ['accept_field_revisions_approved', 'Accept revisions of approved time cards from the field', true, false],
  ['accept_field_revisions_after_payroll', 'Accept revisions of time cards from the field after being sent to payroll', true, false],
  ['unapprove_only_on_total_change', 'Time cards are only marked as unapproved if employee total hours change', false, false],
  ['restrict_last_editor_approve', "Restrict the last user who changed an employee's total hours from approving the time card", false, false],
  ['keep_pay_classes_on_copy', 'Keep pay classes when copying time cards', true, false],
  ['default_equipment_pay_class', 'Always use the default equipment pay class', false, false],
  ['require_signoff', 'Require every sign-off answer before a card can be submitted', true, true],
];
const PREF_LIVE = new Set(['clear_approval_on_edit', 'require_signoff', 'pay_week_start']);
// Allen's own checks, shown under a small Allen sub-header below HeavyJob's six.
const PREF_ALLEN = new Set(['require_signoff']);

// Form values from stored settings, with defaults.
export function prefDraft(s = {}) {
  const out = { clear_approval_on_edit: s.clear_approval_on_edit !== false, pay_week_start: Number(s.pay_week_start ?? 1) };
  for (const [k, , def] of [...PREF_APPROVALS, ...PREF_CHECKS]) out[k] = s[k] == null ? def : s[k] === true || s[k] === 'true';
  return out;
}

// Only the values that differ from what is stored (with defaults applied).
export function prefChanges(s = {}, draft = {}) {
  const was = prefDraft(s);
  return Object.fromEntries(Object.entries(draft).filter(([k, v]) => was[k] !== v));
}

export const prefIsLive = (key) => PREF_LIVE.has(key);

function Saved({ st }) {
  return <><ErrorNote error={st.err || st.error} />{st.ok && <p className="ok">{st.ok}</p>}</>;
}

// Preferences → Time Card Options: HeavyJob's two-column card with one Save.
export function TimeCardOptions() {
  const st = useSettings();
  const [draft, setDraft] = useState(null);
  useEffect(() => { if (st.s) setDraft(prefDraft(st.s)); }, [st.s]);
  if (!st.s || !draft) return <section className="panel"><ErrorNote error={st.error} /></section>;
  const set = (k, v) => setDraft((d) => ({ ...d, [k]: v }));
  const changed = prefChanges(st.s, draft);
  const later = <span className="pref-later" title="This choice is saved; the rule behind it is still to be built, so it does not change cards today.">stored only</span>;
  const check = ([k, label]) => (
    <label key={k} className="check pref-check">
      <input type="checkbox" checked={draft[k]} onChange={(e) => set(k, e.target.checked)} /> {label}{!prefIsLive(k) && later}
    </label>
  );
  return (
    <section className="panel pref-card">
      <div className="pref-cols">
        <div className="pref-col">
          <h3>Approvals</h3>
          {PREF_APPROVALS.map(check)}
          <h3>Time Card Adjustments</h3>
          <p className="small muted">If hours are changed on an approved, reviewed, or accepted Time Card:</p>
          <div role="radiogroup" aria-label="Time Card Adjustments">
            <label className="check pref-check"><input type="radio" name="pref-adjust" checked={draft.clear_approval_on_edit} onChange={() => set('clear_approval_on_edit', true)} /> Clear Approvals</label>
            <label className="check pref-check"><input type="radio" name="pref-adjust" checked={!draft.clear_approval_on_edit} onChange={() => set('clear_approval_on_edit', false)} /> Keep Approvals</label>
          </div>
        </div>
        <div className="pref-col">
          <h3 className="pref-rule">Preferences</h3>
          <label className="pref-select">First Day of Pay Week
            <select value={draft.pay_week_start} onChange={(e) => set('pay_week_start', Number(e.target.value))}>
              {DAYS.map((d, i) => <option key={i} value={i}>{d}</option>)}
            </select>
          </label>
          {PREF_CHECKS.filter(([k]) => !PREF_ALLEN.has(k)).map(check)}
          <h4 className="pref-sub">Allen</h4>
          {PREF_CHECKS.filter(([k]) => PREF_ALLEN.has(k)).map(check)}
        </div>
      </div>
      <div className="pref-foot">
        <Saved st={st} />
        <button type="button" className="btn hj-btn primary" disabled={!Object.keys(changed).length} onClick={() => st.putMany(changed)}>
          <Icon name="check" size={13} /> Save
        </button>
      </div>
    </section>
  );
}

// Preferences → Payroll and Exports = Payroll Lock (I4). Setting payroll_lock { enabled, from, to };
// the browser blocks creating, revising and approving cards on locked dates (FB-LOCK).
export function PayrollOptions() {
  const st = useSettings();
  const [draft, setDraft] = useState(null);
  const [msg, setMsg] = useState('');
  useEffect(() => { if (st.s) setDraft(normalizeLock(getSetupValue(st.s, PAYROLL_LOCK_KEY, null))); }, [st.s]);
  if (!st.s || !draft) return <section className="panel"><ErrorNote error={st.error} /></section>;
  const saved = normalizeLock(getSetupValue(st.s, PAYROLL_LOCK_KEY, null));
  const dirty = JSON.stringify(saved) !== JSON.stringify(draft);
  const set = (k, v) => { setMsg(''); setDraft((d) => ({ ...d, [k]: v })); };
  async function save() {
    if (draft.enabled && draft.from && draft.to && draft.from > draft.to) { setMsg('The first date must be on or before the second.'); return; }
    const res = await putSetupValue(st.putMany, PAYROLL_LOCK_KEY, draft);
    setMsg(res.local ? LOCAL_NOTE : res.ok ? 'Saved.' : 'Could not save.');
  }
  return (
    <section className="stack">
      <div className="panel pref-card">
        <h3 className="pref-rule">Payroll Lock Settings</h3>
        <label className="check pref-check">
          <input type="checkbox" checked={draft.enabled} onChange={(e) => set('enabled', e.target.checked)} />
          {' '}Payroll Lock: Prevent users from creating, revising, or approving time cards between the following dates
        </label>
        <div className="pl-dates">
          <input type="date" aria-label="Payroll lock from" disabled={!draft.enabled} value={draft.from} onChange={(e) => set('from', e.target.value)} />
          <span>-</span>
          <input type="date" aria-label="Payroll lock to" disabled={!draft.enabled} value={draft.to} onChange={(e) => set('to', e.target.value)} />
        </div>
        <div className="pref-foot">
          <ErrorNote error={st.err || st.error} />
          {msg && <span className={msg === 'Saved.' ? 'ok' : 'small warn-text'}>{msg}</span>}
          <button type="button" className="btn hj-btn primary" disabled={!dirty} onClick={save}><Icon name="check" size={13} /> Save</button>
        </div>
      </div>
      <p className="small muted">The payroll file and cost export column layouts are set in <Link to="/setup/export">Setup → Export to Accounting</Link>.</p>
    </section>
  );
}
