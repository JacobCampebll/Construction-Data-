import { COST_FIELDS, checkFormat as checkCostFormat } from './costExport.js';

/*
 * Field catalogs for the Export to Accounting mapping screen.
 * Each saved column stays { header, field } or { header, value } in the same
 * settings JSON (payroll_format, cost_export_format); the screen only groups them.
 */
export const PAYROLL_FIELDS = [
  { field: 'accounting_code', label: 'Accounting Code', group: 'Pay Classes', help: 'Pay class accounting code' },
  { field: 'pay_class', label: 'Craft', group: 'Pay Classes', help: 'Pay class (craft / class)' },
  // Filled by preview_payroll / create_payroll_batch: pay_class.union_code (or setting pay_class_union).
  { field: 'union_code', label: 'Union Code', group: 'Pay Classes', help: 'Union code of the pay class' },
  { field: 'employee_no', label: 'Employee', group: 'Labor', help: 'Employee number' },
  { field: 'employee_name', label: 'Name', group: 'Labor', help: 'Employee name' },
  // fixedOnly: the payroll rows have no such field; picking one adds a Fixed Value column with that heading.
  { field: 'company', label: 'Company', group: 'Labor', help: 'Company (fixed value)', fixedOnly: true },
  { field: 'department', label: 'Department', group: 'Labor', help: 'Employee department code' },
  { field: 'job_number', label: 'Job', group: 'Labor', help: 'Job number' },
  { field: 'cost_code', label: 'Phase', group: 'Labor', help: 'Cost code (phase)' },
  { field: 'hour_code', label: 'Hour Code', group: 'Labor', help: 'Hour code (blank for worked hours)' },
  { field: 'work_date', label: 'Date', group: 'Labor', help: 'Work date' },
  { field: 'shift', label: 'Shift', group: 'Labor', help: 'Shift number' },
  { field: 'hours', label: 'Hours', group: 'Labor', help: 'Total hours (regular + OT + 2nd OT)' },
  { field: 'reg_hours', label: 'Regular Hours', group: 'Hours', help: 'Regular hours (hours less OT and 2nd OT)' },
  { field: 'ot_hours', label: 'OT Hours', group: 'Hours', help: 'Overtime hours' },
  { field: 'ot2_hours', label: '2nd OT Hours', group: 'Hours', help: '2nd overtime hours' },
  // From setting earn_code_map (hourly columns): worked hours, or the hour code's codes when it exports.
  { field: 'earn_code', label: 'Earn Code', group: 'Earn Codes', help: 'Regular earn code (Earn Code Mapping, hourly)' },
  { field: 'ot_earn_code', label: 'OT Earn Code', group: 'Earn Codes', help: 'Overtime earn code (Earn Code Mapping, hourly)' },
  { field: 'ot2_earn_code', label: '2nd OT Earn Code', group: 'Earn Codes', help: '2nd OT earn code (Earn Code Mapping, hourly)' },
  { field: 'pay_rate_level', label: 'Pay Rate Level', group: 'Labor', help: 'Pay rate level (fixed value)', fixedOnly: true },
];
export const PAYROLL_GROUPS = ['Pay Classes', 'Labor', 'Hours', 'Earn Codes'];

const COST_LABELS = {
  job_number: ['Job', 'Job'], job_name: ['Job Name', 'Job'], co_number: ['Change Order', 'Job'],
  cost_code: ['Cost Code', 'Cost Codes'], cost_code_description: ['Description', 'Cost Codes'], accounting_code: ['GL', 'Cost Codes'],
  quantity: ['Quantity', 'Cost Codes'], unit: ['Unit', 'Cost Codes'],
  work_date: ['Date', 'Dates'], date_from: ['From', 'Dates'], date_to: ['To', 'Dates'],
  labor_hours: ['Labor Hours', 'Hours'], equipment_hours: ['Equip Hours', 'Hours'],
  labor_cost: ['Labor Cost', 'Costs'], equipment_cost: ['Equip Cost', 'Costs'], material_cost: ['Material Cost', 'Costs'],
  sub_cost: ['Sub Cost', 'Costs'], total_cost: ['Total Cost', 'Costs'], missing_costs: ['Missing Costs', 'Costs'],
};
export const COST_FIELD_DEFS = COST_FIELDS.map((f) => ({ field: f, label: COST_LABELS[f]?.[0] || f, group: COST_LABELS[f]?.[1] || 'Other', help: f.replace(/_/g, ' ') }));
export const COST_GROUPS = ['Job', 'Cost Codes', 'Dates', 'Hours', 'Costs'];

export const FIXED_GROUP = 'Fixed Values';

const defOf = (defs, field) => defs.find((d) => d.field === field);

// What fills a column, for the Description column.
export function describeColumn(col, defs) {
  if (col && 'value' in col && !col.field) return `Fixed value: ${col.value === '' ? '(blank)' : col.value}`;
  const d = defOf(defs, col?.field);
  return d ? d.help : col?.field || '';
}

// Columns grouped for display, keeping each column's place in the file (index).
export function groupColumns(columns = [], defs = PAYROLL_FIELDS, groups = PAYROLL_GROUPS) {
  const out = new Map([...groups, FIXED_GROUP].map((g) => [g, []]));
  columns.forEach((col, index) => {
    const g = col.field ? defOf(defs, col.field)?.group || 'Other' : FIXED_GROUP;
    if (!out.has(g)) out.set(g, []);
    out.get(g).push({ index, col });
  });
  return [...out.entries()].filter(([, rows]) => rows.length).map(([group, rows]) => ({ group, rows }));
}

// Append the picked fields as new columns (header defaults to the field's label).
// Catalog entries flagged fixedOnly become a Fixed Value column ({ header, value: '' }).
export function addFields(columns = [], fields = [], defs = PAYROLL_FIELDS) {
  return [...columns, ...fields.map((f) => {
    const d = defOf(defs, f);
    return d?.fixedOnly ? { header: d.label, value: '' } : { header: d?.label || f, field: f };
  })];
}

export const addFixed = (columns = [], header, value) => [...columns, { header, value }];
export const removeColumn = (columns, i) => columns.filter((_, j) => j !== i);
export const updateColumn = (columns, i, patch) => columns.map((c, j) => (j === i ? { ...c, ...patch } : c));

export function moveColumn(columns, i, dir) {
  const j = i + dir;
  if (j < 0 || j >= columns.length) return columns;
  const next = [...columns];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

// Readable problem with a payroll layout, or ''.
export function checkPayrollFormat(f) {
  if (!f || typeof f !== 'object') return 'The layout must be a JSON object.';
  if (!Array.isArray(f.columns) || !f.columns.length) return 'Add at least one field.';
  for (const c of f.columns) {
    if (!c.header || !String(c.header).trim()) return 'Every field needs an accounting field name.';
    if (!c.field && !('value' in c)) return `"${c.header}" needs a field or a fixed value.`;
    if (c.field && (!defOf(PAYROLL_FIELDS, c.field) || defOf(PAYROLL_FIELDS, c.field).fixedOnly)) return `Unknown field "${c.field}".`;
  }
  return '';
}

export { checkCostFormat };

// The saved layout with new columns and options; any other keys already saved are kept.
export const withColumns = (format, columns, options = {}) => ({ ...(format || {}), ...options, columns });
