import { useMemo, useState } from 'react';
import { db } from '../../lib/supabase.js';
import { niceDate } from '../../lib/dates.js';
import {
  useFilters, Filters, common, like, fetchAll, useRows, GroupTable, CsvButton, Stats, GroupBy, Loading, n2, sum, cardLink,
} from './kit.jsx';

// Office only. Dollar figures come from field.v_hours_cost, which returns nothing to foremen.
const $ = (v) => (v == null || v === '' ? '' : Number(v).toLocaleString('en-US', { style: 'currency', currency: 'USD' }));
const jobLabel = (r) => `${r.job_number} ${r.job_name || ''}`.trim();
const who = (r) => (r.row_type === 'employee' ? `${r.employee_name} #${r.employee_no}` : `${r.equipment_no} ${r.equipment_description || ''}`);
const code = (r) => `${r.cost_code} ${r.cost_code_description || ''}`.trim();

function useCostRows(f) {
  return useRows(() => fetchAll(() => {
    let q = common(db.from('v_hours_cost').select('*'), f);
    if (f.text.trim()) q = q.or(`cost_code.ilike.${like(f.text)},employee_name.ilike.${like(f.text)},equipment_no.ilike.${like(f.text)},equipment_description.ilike.${like(f.text)}`);
    return q.order('work_date').order('job_number');
  }), [f.from, f.to, f.job?.job_number, f.scope, f.text]);
}

function CostStats({ rows }) {
  const lab = rows.filter((r) => r.row_type === 'employee');
  const eq = rows.filter((r) => r.row_type === 'equipment');
  const missing = rows.filter((r) => r.rate_missing).length;
  return (
    <>
      <Stats items={[
        ['Labor cost', $(sum(lab, 'total_cost')), `${n2(sum(lab, 'hours'))} h`],
        ['Equipment cost', $(sum(eq, 'total_cost')), `${n2(sum(eq, 'hours'))} h`],
        ['Total cost', $(sum(rows, 'total_cost'))],
        ['Workers comp', $(sum(rows, 'wc_cost'))],
        ['Adjustments', $(sum(rows, 'adj_cost'))],
        missing ? ['Entries with no rate', missing, 'cost shown as $0'] : null,
      ]} />
      {missing > 0 && <p className="small danger-text">{missing} hours entr{missing === 1 ? 'y has' : 'ies have'} no rate. Add wages or equipment rates under Setup → Rates.</p>}
    </>
  );
}

// Every hours entry with its cost.
export function JobCost() {
  const [f, setF] = useFilters();
  const [g, setG] = useState('code');
  const st = useCostRows(f);
  const rows = st.rows || [];
  const groups = {
    code, job: jobLabel, day: (r) => niceDate(r.work_date), who, foreman: (r) => r.foreman_name,
    type: (r) => (r.row_type === 'employee' ? 'Labor' : 'Equipment'), co: (r) => (r.change_order_id ? 'Change order work' : 'Base contract'), none: null,
  };
  const money = (k) => ({ key: k, num: true, total: 'sum', fmt: $, show: (r) => $(r[k]), csv: (r) => r[k] });
  const columns = [
    { key: 'work_date', label: 'Date', show: (r) => cardLink(r), csv: (r) => r.work_date },
    { key: 'who', label: 'Employee / equipment', get: who },
    { key: 'pay_class', label: 'Class' },
    { key: 'job', label: 'Job', get: jobLabel },
    { key: 'code', label: 'Cost code', get: code },
    { key: 'hours', label: 'Hours', num: true, total: 'sum' },
    { key: 'rate', label: 'Rate', num: true, show: (r) => (r.rate_missing ? <span className="danger-text">none</span> : $(r.rate)), csv: (r) => r.rate },
    { ...money('base_cost'), label: 'Base' },
    { ...money('wc_cost'), label: 'Workers comp' },
    { ...money('adj_cost'), label: 'Adjustments' },
    { ...money('total_cost'), label: 'Total' },
  ];
  return (
    <section className="panel stack">
      <Filters f={f} set={setF} show={['dates', 'job', 'scope', 'text']} textLabel="Cost code, employee or equipment">
        <GroupBy value={g} onChange={setG} options={[['code', 'Cost code'], ['who', 'Employee / equipment'], ['type', 'Labor / equipment'], ['day', 'Date'], ['job', 'Job'], ['foreman', 'Foreman'], ['co', 'Base / change order'], ['none', 'Nothing']]} />
        <CsvButton name={`job_cost_${f.from}_${f.to}`} rows={rows} columns={columns} groupBy={groups[g]} />
      </Filters>
      <p className="small muted">Cost = hours × wage or equipment rate, plus workers comp and cost adjustments. Office only. Materials and subs have no cost on the time card and are not included.</p>
      <Loading st={st}>
        <CostStats rows={rows} />
        <GroupTable rows={rows} columns={columns} groupBy={groups[g]} />
      </Loading>
    </section>
  );
}

// Cost per unit by cost code: quantities from the cards against labor and equipment cost.
export function UnitCost() {
  const [f, setF] = useFilters();
  const st = useCostRows(f);
  const prod = useRows(() => fetchAll(() => common(db.from('v_production').select('job_number,job_name,code,description,unit,quantity,status,work_date'), f).order('work_date')),
    [f.from, f.to, f.job?.job_number, f.scope]);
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
  const money = (k, label, total = true) => ({ key: k, label, num: true, total: total ? 'sum' : undefined, fmt: $, show: (r) => $(r[k]), csv: (r) => r[k] && Number(r[k]).toFixed(2) });
  const columns = [
    { key: 'job', label: 'Job', get: jobLabel },
    { key: 'code', label: 'Cost code', get: (r) => `${r.code} ${r.description || ''}` },
    { key: 'quantity', label: 'Quantity', num: true, show: (r) => (r.quantity ? `${n2(r.quantity)} ${r.unit}` : ''), csv: (r) => r.quantity },
    { key: 'labor_hours', label: 'Labor h', num: true, total: 'sum' },
    money('labor_cost', 'Labor cost'),
    { key: 'equipment_hours', label: 'Equip h', num: true, total: 'sum' },
    money('equipment_cost', 'Equipment cost'),
    money('total_cost', 'Total cost'),
    money('per_unit', 'Cost per unit', false),
  ];
  return (
    <section className="panel stack">
      <Filters f={f} set={setF} show={['dates', 'job', 'scope']}>
        <CsvButton name={`unit_cost_${f.from}_${f.to}`} rows={rows} columns={columns} />
      </Filters>
      <Loading st={st}>
        <CostStats rows={st.rows || []} />
        <GroupTable rows={rows} columns={columns} groupBy={null} />
      </Loading>
    </section>
  );
}
