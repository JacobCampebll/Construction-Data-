import { useMemo } from 'react';
import { db } from '../../lib/supabase.js';
import {
  common, fetchAll, useRows, Loading, ResultTable, q3, cardLink, codeLink,
} from './kit.jsx';
import { fkey } from './detail.jsx';

// Office only. Dollar figures come from field.v_hours_cost, which returns nothing to foremen.
const $ = (v) => (v == null || v === '' ? '' : Number(v).toLocaleString('en-US', { style: 'currency', currency: 'USD' }));
const jobLabel = (r) => `${r.job_number} ${r.job_name || ''}`.trim();
const who = (r) => (r.row_type === 'employee' ? `${r.employee_name} #${r.employee_no}` : `${r.equipment_no} ${r.equipment_description || ''}`);
const code = (r) => `${r.cost_code} ${r.cost_code_description || ''}`.trim();

function useCostRows(f) {
  return useRows(() => fetchAll(() => common(db.from('v_hours_cost').select('*'), f, { codeCol: 'cost_code' })
    .order('work_date').order('job_number')), [fkey(f)]);
}

// Totals are in the grid (Show Totals); only the missing-rate warning stays above it.
function CostStats({ rows }) {
  const missing = rows.filter((r) => r.rate_missing).length;
  return missing > 0 ? <p className="small danger-text">{missing} hours entr{missing === 1 ? 'y has' : 'ies have'} no rate (cost shown as $0). Add wages or equipment rates under Setup → Rates.</p> : null;
}

// Every hours entry with its cost.
export function JobCost({ f }) {
  const st = useCostRows(f);
  const rows = st.rows || [];
  const money = (k) => ({ key: k, num: true, kind: 'money', total: 'sum', csv: (r) => r[k] });
  const columns = [
    { key: 'work_date', label: 'Date', show: (r) => cardLink(r), csv: (r) => r.work_date },
    { key: 'who', label: 'Employee / equipment', get: who },
    { key: 'pay_class', label: 'Class' },
    { key: 'job', label: 'Job', get: jobLabel },
    { key: 'code', label: 'Cost code', get: code, show: (r) => codeLink(r.job_number, r.cost_code, code(r), f) },
    { key: 'type', label: 'Labor / equipment', get: (r) => (r.row_type === 'employee' ? 'Labor' : 'Equipment'), hidden: true },
    { key: 'co', label: 'Base / change order', get: (r) => (r.change_order_id ? 'Change order work' : 'Base contract'), hidden: true },
    { key: 'foreman_name', label: 'Foreman', hidden: true },
    { key: 'hours', label: 'Hours', num: true, total: 'sum' },
    { key: 'rate', label: 'Rate', num: true, show: (r) => (r.rate_missing ? <span className="danger-text">none</span> : $(r.rate)), csv: (r) => r.rate },
    { ...money('base_cost'), label: 'Base' },
    { ...money('wc_cost'), label: 'Workers comp' },
    { ...money('adj_cost'), label: 'Adjustments' },
    { ...money('total_cost'), label: 'Total' },
  ];
  return (
    <div className="stack">
      <p className="small muted">Cost = hours × wage or equipment rate, plus workers comp and cost adjustments. Office only. Materials and subs have no cost on the time card and are not included.</p>
      <Loading st={st}>
        <CostStats rows={rows} />
        <ResultTable rows={rows} columns={columns} initialGroups={['code']} initialSort={{ key: 'work_date', dir: 'asc' }} name={`job_cost_${f.from}_${f.to}`} title="Job Cost Detail" />
      </Loading>
    </div>
  );
}

// Cost per unit by cost code: quantities from the cards against labor and equipment cost.
export function UnitCost({ f }) {
  const st = useCostRows(f);
  const prod = useRows(() => fetchAll(() => common(db.from('v_production').select('job_number,job_name,code,description,unit,quantity,status,work_date,foreman_name'), f, { codeCol: 'code' }).order('work_date')),
    [fkey(f)]);
  const rows = useMemo(() => {
    const m = new Map();
    const get = (job, c, r) => {
      const k = `${job}|${c}`;
      if (!m.has(k)) m.set(k, { job_number: job, job_name: r.job_name, code: c, description: r.description ?? r.cost_code_description, unit: r.unit || '', quantity: 0, labor_hours: 0, labor_cost: 0, equipment_hours: 0, equipment_cost: 0 });
      return m.get(k);
    };
    for (const r of prod.rows || []) { const x = get(r.job_number, r.code, r); x.quantity += Number(r.quantity || 0); if (r.unit) x.unit = r.unit; }
    for (const r of st.rows || []) {
      const x = get(r.job_number, r.cost_code, r);
      if (r.row_type === 'employee') { x.labor_hours += Number(r.hours); x.labor_cost += Number(r.total_cost || 0); }
      else { x.equipment_hours += Number(r.hours); x.equipment_cost += Number(r.total_cost || 0); }
    }
    return [...m.values()].map((x) => ({ ...x, total_cost: x.labor_cost + x.equipment_cost, per_unit: x.quantity ? (x.labor_cost + x.equipment_cost) / x.quantity : null }))
      .sort((a, b) => a.job_number.localeCompare(b.job_number) || a.code.localeCompare(b.code));
  }, [st.rows, prod.rows]);
  const money = (k, label, total = true) => ({ key: k, label, num: true, kind: 'money', total: total ? 'sum' : undefined, csv: (r) => r[k] && Number(r[k]).toFixed(2) });
  const columns = [
    { key: 'job', label: 'Job', get: jobLabel },
    { key: 'code', label: 'Cost code', get: (r) => `${r.code} ${r.description || ''}`, show: (r) => codeLink(r.job_number, r.code, `${r.code} ${r.description || ''}`, f) },
    { key: 'quantity', label: 'Quantity', num: true, show: (r) => (r.quantity ? `${q3(r.quantity)} ${r.unit}` : ''), csv: (r) => r.quantity },
    { key: 'labor_hours', label: 'Labor h', num: true, total: 'sum' },
    money('labor_cost', 'Labor cost'),
    { key: 'equipment_hours', label: 'Equip h', num: true, total: 'sum' },
    money('equipment_cost', 'Equipment cost'),
    money('total_cost', 'Total cost'),
    money('per_unit', 'Cost per unit', false),
  ];
  return (
    <div className="stack">
      <Loading st={st}>
        <CostStats rows={st.rows || []} />
        <ResultTable rows={rows} columns={columns} initialSort={[{ key: 'job', dir: 'asc' }, { key: 'code', dir: 'asc' }]} name={`unit_cost_${f.from}_${f.to}`} title="Cost Per Unit By Cost Code" />
      </Loading>
    </div>
  );
}
