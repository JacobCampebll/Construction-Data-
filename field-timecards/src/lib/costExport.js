// Accounting cost export: roll v_cost_detail rows up by job and cost code (and day),
// then write the file with the layout in the cost_export_format setting.

export const COST_FIELDS = [
  'job_number', 'job_name', 'cost_code', 'cost_code_description', 'accounting_code', 'co_number', 'work_date', 'date_from', 'date_to',
  'quantity', 'unit', 'labor_hours', 'labor_cost', 'equipment_hours', 'equipment_cost', 'material_cost', 'sub_cost', 'total_cost', 'missing_costs',
];

export const DEFAULT_COST_FORMAT = {
  delimiter: ',', header: true, date_format: 'MM/DD/YYYY', extension: '.csv', group_by: 'job_cost_code',
  columns: [
    { header: 'Job', field: 'job_number' }, { header: 'Cost Code', field: 'cost_code' }, { header: 'Description', field: 'cost_code_description' },
    { header: 'GL', field: 'accounting_code' }, { header: 'Quantity', field: 'quantity' }, { header: 'Unit', field: 'unit' },
    { header: 'Labor Hours', field: 'labor_hours' }, { header: 'Labor Cost', field: 'labor_cost' }, { header: 'Equip Hours', field: 'equipment_hours' },
    { header: 'Equip Cost', field: 'equipment_cost' }, { header: 'Material Cost', field: 'material_cost' }, { header: 'Sub Cost', field: 'sub_cost' },
    { header: 'Total Cost', field: 'total_cost' },
  ],
};

const MONEY = new Set(['labor_cost', 'equipment_cost', 'material_cost', 'sub_cost', 'total_cost']);
const r2 = (v) => Math.round(v * 100) / 100;

// One row per job + cost code + change order (+ day when group_by is job_cost_code_day).
export function rollUp(rows, groupBy = 'job_cost_code') {
  const byDay = groupBy === 'job_cost_code_day';
  const out = new Map();
  for (const d of rows) {
    const code = d.cost_code || '';
    const key = [d.job_number, code, d.change_order_id || '', byDay ? d.work_date : ''].join('|');
    let g = out.get(key);
    if (!g) {
      g = { job_number: d.job_number, job_name: d.job_name || '', cost_code: code, cost_code_description: d.cost_code_description || (code ? '' : '(no cost code)'),
        accounting_code: d.accounting_code || '', co_number: d.co_number || '', change_order_id: d.change_order_id || null,
        work_date: byDay ? d.work_date : null, date_from: d.work_date, date_to: d.work_date, quantity: null, unit: '',
        labor_hours: 0, labor_cost: 0, equipment_hours: 0, equipment_cost: 0, material_cost: 0, sub_cost: 0, missing_costs: 0 };
      out.set(key, g);
    }
    if (d.work_date < g.date_from) g.date_from = d.work_date;
    if (d.work_date > g.date_to) g.date_to = d.work_date;
    const cost = Number(d.cost || 0);
    if (d.line_type === 'quantity') { g.quantity = (g.quantity || 0) + Number(d.quantity || 0); g.unit = g.unit || d.unit || ''; }
    if (d.line_type === 'labor') { g.labor_hours += Number(d.hours || 0); g.labor_cost += cost; }
    if (d.line_type === 'equipment') { g.equipment_hours += Number(d.hours || 0); g.equipment_cost += cost; }
    if (d.line_type === 'material') g.material_cost += cost;
    if (d.line_type === 'sub') g.sub_cost += cost;
    if (d.cost_missing) g.missing_costs += 1;
  }
  return [...out.values()].map((g) => {
    for (const k of ['labor_hours', 'labor_cost', 'equipment_hours', 'equipment_cost', 'material_cost', 'sub_cost']) g[k] = r2(g[k]);
    g.total_cost = r2(g.labor_cost + g.equipment_cost + g.material_cost + g.sub_cost);
    return g;
  }).sort((a, b) => (a.job_number + a.cost_code + a.co_number + (a.work_date || '')).localeCompare(b.job_number + b.cost_code + b.co_number + (b.work_date || ''), undefined, { numeric: true }));
}

export function formatDate(iso, fmt = 'MM/DD/YYYY') {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return fmt.replace('YYYY', y).replace('YY', y.slice(2)).replace('MM', m).replace('DD', d);
}

function cell(v, delim) {
  const s = v == null ? '' : String(v);
  return s.includes(delim) || /["\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// Check a layout and return a readable problem, or ''.
export function checkFormat(f) {
  if (!f || typeof f !== 'object') return 'The layout must be a JSON object.';
  if (!Array.isArray(f.columns) || !f.columns.length) return '"columns" must be a list.';
  for (const c of f.columns) {
    if (!c.header || (!c.field && !('value' in c))) return 'Each column needs "header" and either "field" or "value".';
    if (c.field && !COST_FIELDS.includes(c.field)) return `Unknown field "${c.field}".`;
  }
  if (f.group_by && !['job_cost_code', 'job_cost_code_day'].includes(f.group_by)) return 'group_by must be job_cost_code or job_cost_code_day.';
  return '';
}

export function buildCostFile(groups, fmt) {
  const f = { ...DEFAULT_COST_FORMAT, ...(fmt || {}) };
  const delim = f.delimiter || ',';
  const lines = [];
  if (f.header !== false) lines.push(f.columns.map((c) => cell(c.header, delim)).join(delim));
  for (const g of groups) {
    lines.push(f.columns.map((c) => {
      if ('value' in c) return cell(c.value, delim);
      const v = g[c.field];
      if (['work_date', 'date_from', 'date_to'].includes(c.field)) return cell(formatDate(v, f.date_format), delim);
      if (MONEY.has(c.field)) return cell(Number(v || 0).toFixed(2), delim);
      return cell(v, delim);
    }).join(delim));
  }
  return lines.join('\r\n') + '\r\n';
}
