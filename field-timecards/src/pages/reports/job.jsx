import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { db } from '../../lib/supabase.js';
import { niceDate } from '../../lib/dates.js';
import { useSession } from '../../lib/session.jsx';
import { loadAllJobs } from '../../components/hj/SelectJobModal.jsx';
import { common, fetchAll, useRows, GroupTable, CsvButton, Loading, ResultTable, n2, h2, sum, rate } from './kit.jsx';
import { fkey } from './detail.jsx';
import { loadJobToDate, costLines } from './data.js';
import { costExpectations, round, COST_NOTE } from '../../lib/reportCalc.js';

// Roll rows up by a key; fields: { out: (row) => number } summed, plus first-row label fields.
function rollup(rows, keyFn, label, fields) {
  const m = new Map();
  for (const r of rows) {
    const k = keyFn(r);
    if (!m.has(k)) m.set(k, { id: k, ...label(r), days: new Set(), ...Object.fromEntries(Object.keys(fields).map((f) => [f, 0])) });
    const x = m.get(k);
    x.days.add(r.work_date);
    for (const [f, get] of Object.entries(fields)) x[f] += Number(get(r)) || 0;
  }
  return [...m.values()].map((x) => ({ ...x, days: x.days.size }));
}

async function loadJob(f) {
  const [cards, prod, hours, mats, subs] = await Promise.all([
    fetchAll(() => common(db.from('v_card_summary').select('*'), f).order('work_date')),
    fetchAll(() => common(db.from('v_production').select('*'), f).order('work_date')),
    fetchAll(() => common(db.from('v_hours_detail').select('*'), f)),
    fetchAll(() => common(db.from('v_material_detail').select('*'), f)),
    fetchAll(() => common(db.from('v_sub_detail').select('*'), f)),
  ]);
  return { cards, prod, hours, mats, subs };
}

// ---------------------------------------------------------------------------
// Job Summary › job detail (B7): everything on one job for a period (TACCon's own drill-down,
// opened from the Job Code link).
// ---------------------------------------------------------------------------
export function JobSummaryDetail({ f }) {
  const st = useRows(() => loadJob(f), [fkey(f)]);
  const d = st.rows;
  const many = d ? new Set(d.cards.map((c) => c.job_number)).size > 1 : false;

  const byCode = useMemo(() => (d ? rollup(d.prod, (r) => `${r.job_number}|${r.code}`, (r) => ({ job_number: r.job_number, code: r.code, description: r.description, unit: r.unit }), {
    quantity: (r) => r.quantity, labor_hours: (r) => r.labor_hours, equipment_hours: (r) => r.equipment_hours,
  }).map((x) => ({ ...x, per_hour: rate(x.quantity, x.labor_hours) })).sort((a, b) => a.job_number.localeCompare(b.job_number) || a.code.localeCompare(b.code)) : []), [d]);
  const byEmp = useMemo(() => (d ? rollup(d.hours.filter((h) => h.row_type === 'employee'), (r) => r.employee_id, (r) => ({ name: `${r.employee_name} #${r.employee_no}`, pay_class: r.pay_class }), { hours: (r) => r.hours }).sort((a, b) => b.hours - a.hours) : []), [d]);
  const byEq = useMemo(() => (d ? rollup(d.hours.filter((h) => h.row_type === 'equipment'), (r) => r.equipment_id, (r) => ({ name: `${r.equipment_no} ${r.equipment_description || ''}` }), { hours: (r) => r.hours }).sort((a, b) => b.hours - a.hours) : []), [d]);
  const byMat = useMemo(() => (d ? rollup(d.mats, (r) => `${r.item}|${r.unit}`, (r) => ({ item: r.item, unit: r.unit }), { quantity: (r) => r.quantity, loads: (r) => r.loads }).sort((a, b) => b.quantity - a.quantity) : []), [d]);
  const bySub = useMemo(() => (d ? rollup(d.subs, (r) => r.subcontractor, (r) => ({ name: r.subcontractor }), { hours: (r) => r.hours, lines: () => 1 }) : []), [d]);

  const codeCols = [
    ...(many ? [{ key: 'job_number', label: 'Job' }] : []),
    { key: 'code', label: 'Cost code' }, { key: 'description', label: 'Description' }, { key: 'unit', label: 'Unit' },
    { key: 'quantity', label: 'Qty', num: true }, { key: 'labor_hours', label: 'Labor hrs', num: true, total: 'sum' },
    { key: 'equipment_hours', label: 'Equip hrs', num: true, total: 'sum' }, { key: 'per_hour', label: 'Units / labor hr', num: true }, { key: 'days', label: 'Days', num: true },
  ];
  const empCols = [{ key: 'name', label: 'Employee' }, { key: 'pay_class', label: 'Class' }, { key: 'days', label: 'Days', num: true }, { key: 'hours', label: 'Hours', num: true, total: 'sum' }];
  const eqCols = [{ key: 'name', label: 'Equipment' }, { key: 'days', label: 'Days', num: true }, { key: 'hours', label: 'Hours', num: true, total: 'sum' }];
  const matCols = [{ key: 'item', label: 'Material' }, { key: 'unit', label: 'Unit' }, { key: 'quantity', label: 'Qty', num: true }, { key: 'loads', label: 'Loads', num: true, total: 'sum' }, { key: 'days', label: 'Days', num: true }];
  const subCols = [{ key: 'name', label: 'Subcontractor' }, { key: 'days', label: 'Days', num: true }, { key: 'lines', label: 'Lines', num: true }, { key: 'hours', label: 'Sub hours', num: true, total: 'sum' }];
  const cardCols = [
    ...(many ? [{ key: 'job_number', label: 'Job' }] : []),
    { key: 'work_date', label: 'Date', show: (r) => <Link to={`/card/${r.id}`}>{niceDate(r.work_date)}</Link>, csv: (r) => r.work_date },
    { key: 'foreman_name', label: 'Foreman' }, { key: 'status', label: 'Status', show: (r) => <span className={`status s-${r.status}`}>{r.status.replace(/_/g, ' ')}</span> },
    { key: 'crew_count', label: 'Crew', num: true }, { key: 'labor_hours', label: 'Labor hrs', num: true, total: 'sum' },
    { key: 'equipment_hours', label: 'Equip hrs', num: true, total: 'sum' }, { key: 'diary', label: 'Diary', cls: 'small' },
  ];
  const name = `job_${f.job?.job_number || 'all'}_${f.from}_${f.to}`;

  return (
    <div className="stack">
      {(
        <Loading st={st}>
          {d && <>
            <p className="small muted hj-report-facts">
              {[`${d.cards.length} cards`, `${new Set(d.cards.map((c) => c.work_date)).size} days worked`,
                `${n2(sum(d.cards, 'labor_hours'))} labor hrs`, `${n2(sum(d.cards, 'equipment_hours'))} equipment hrs`,
                `${byEmp.length} people`, `${d.mats.length} material lines`, `${d.subs.length} sub lines`,
                d.cards.length ? `${niceDate(d.cards[0].work_date)} – ${niceDate(d.cards[d.cards.length - 1].work_date)}` : null,
              ].filter(Boolean).join(' · ')}
            </p>
            <div className="row-between"><h3>Production by cost code</h3><CsvButton name={`${name}_cost_codes`} rows={byCode} columns={codeCols} /></div>
            <GroupTable rows={byCode} columns={codeCols} />
            <div className="two-col">
              <div><div className="row-between"><h3>Labor</h3><CsvButton name={`${name}_labor`} rows={byEmp} columns={empCols} /></div><GroupTable rows={byEmp} columns={empCols} /></div>
              <div><div className="row-between"><h3>Equipment</h3><CsvButton name={`${name}_equipment`} rows={byEq} columns={eqCols} /></div><GroupTable rows={byEq} columns={eqCols} /></div>
              <div><div className="row-between"><h3>Materials</h3><CsvButton name={`${name}_materials`} rows={byMat} columns={matCols} /></div><GroupTable rows={byMat} columns={matCols} /></div>
              <div><div className="row-between"><h3>Subcontractors</h3><CsvButton name={`${name}_subs`} rows={bySub} columns={subCols} /></div><GroupTable rows={bySub} columns={subCols} /></div>
            </div>
            <div className="row-between"><h3>Cards</h3><CsvButton name={`${name}_cards`} rows={d.cards} columns={cardCols} /></div>
            <GroupTable rows={d.cards} columns={cardCols} />
          </>}
        </Loading>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Job Summary (B5, B6): one row per job, HeavyJob's "Total All Cost" band.
// Office: dollars. Budgeted / Expected cost use FB-1 (budget hours × each code's job-to-date
// cost per labor hour); Actual is the cost of the period's lines (v_cost_detail).
// Everyone else: the same band in labor hours.
// Every listed job shows, even with nothing in the period ($0.00 / 0.00%).
// ---------------------------------------------------------------------------
export function jobSummaryRows({ prod = [], progress = [], jtd = new Map(), rangeCost = [], jobs = [], names = new Map(), money: dollars = false }) {
  const rows = new Map();
  const row = (j) => {
    if (!rows.has(j)) rows.set(j, { id: j, job_number: j, job_name: names.get(j) || '', budgeted: 0, expected: 0, actual: 0 });
    return rows.get(j);
  };
  for (const j of jobs) row(j);
  const qty = new Map();
  for (const r of prod) {
    const x = row(r.job_number);
    if (!x.job_name && r.job_name) x.job_name = r.job_name;
    const k = `${r.job_number}|${r.code}`;
    qty.set(k, (qty.get(k) || 0) + (Number(r.quantity) || 0));
    if (!dollars) x.actual += Number(r.labor_hours) || 0;
  }
  for (const p of progress) {
    if (!rows.has(p.job_number)) continue;
    const k = `${p.job_number}|${p.code}`;
    const e = costExpectations({ budget_qty: p.budget_qty, budget_hours: p.budget_hours, actual_qty: qty.get(k) || 0, jtd_cost: jtd.get(k)?.total, jtd_hours: p.hours_to_date });
    const x = rows.get(p.job_number);
    x.budgeted += dollars ? e.budgetCost : e.budgetHours;
    x.expected += dollars ? e.expectedCost : e.expectedHours;
  }
  if (dollars) for (const c of rangeCost) if (c.line_type !== 'quantity' && rows.has(c.job_number)) rows.get(c.job_number).actual += Number(c.cost) || 0;
  return [...rows.values()].map((x) => {
    const budgeted = round(x.budgeted, 2);
    const expected = round(x.expected, 2);
    const actual = round(x.actual, 2);
    return { ...x, budgeted, expected, actual, variance: round(expected - actual, 2), complete: budgeted > 0 ? round((100 * expected) / budgeted, 2) : 0 };
  });
}

export function JobSummary({ f }) {
  const { isOffice } = useSession();
  const st = useRows(async () => {
    const chosen = f.job ? [f.job.job_number] : (f.jobs || []).filter((j) => j !== '(none)');
    const [prod, rangeCost, all] = await Promise.all([
      fetchAll(() => common(db.from('v_production').select('job_number,job_name,code,quantity,labor_hours,status,work_date,foreman_name'), f, { codeCol: 'code' })),
      isOffice ? fetchAll(() => common(costLines(db.from('v_cost_detail')), f, { codeCol: 'cost_code' }).neq('line_type', 'quantity')) : [],
      loadAllJobs().catch(() => []),
    ]);
    const jobs = [...new Set([...chosen, ...prod.map((r) => r.job_number)])];
    const jtd = await loadJobToDate(jobs, { office: isOffice });
    const names = new Map(all.map((j) => [j.job_number, j.job_name]));
    return jobSummaryRows({ prod, progress: jtd.progress, jtd: jtd.jtd, rangeCost, jobs, names, money: isOffice });
  }, [fkey(f), isOffice]);
  const band = isOffice ? 'Total All Cost' : 'Total Labor Hours';
  const val = isOffice ? { kind: 'money' } : {};
  const href = (j) => `/reports/job-summary?${new URLSearchParams({ job: j, view: 'detail', ...(f.from ? { from: f.from } : {}), ...(f.to ? { to: f.to } : {}) })}`;
  const columns = [
    { key: 'job_number', label: 'Job Code', show: (r) => <Link className="hj-code-link" to={href(r.job_number)}>{r.job_number}</Link>, csv: (r) => r.job_number },
    { key: 'job_name', label: 'Job Description' },
    { key: 'budgeted', label: 'Budgeted', num: true, total: 'sum', band, title: isOffice ? COST_NOTE : 'Budget labor hours (Setup → Cost Codes)', ...val },
    { key: 'expected', label: 'Expected', num: true, total: 'sum', band, title: isOffice ? COST_NOTE : 'Actual quantity × budget hours per unit', ...val },
    { key: 'actual', label: 'Actual', num: true, total: 'sum', band, ...val },
    { key: 'variance', label: 'Variance', num: true, total: 'sum', band, ...val, ...(isOffice ? {} : { show: (r) => (r.variance < 0 ? <span className="neg">{h2(r.variance)}</span> : h2(r.variance)) }) },
    { key: 'complete', label: isOffice ? 'Total Complete Cost' : 'Total Complete Hours', num: true, kind: 'pct', band },
  ];
  return (
    <Loading st={st}>
      <ResultTable rows={st.rows || []} columns={columns} initialSort={{ key: 'job_number', dir: 'asc' }} title="Job Summary"
        name={`job_summary_${f.from}_${f.to}`} empty="No jobs for these filters." />
      <p className="small muted hj-report-foot">
        {isOffice
          ? `Budgeted and Expected: ${COST_NOTE.toLowerCase()}. Expected = actual quantity × budget hours per unit × that cost per hour. Actual = labor, equipment, material and sub cost in the period.`
          : 'Budgeted = budget labor hours. Expected = actual quantity × budget hours per unit. Actual = labor hours in the period.'}
        {' '}Total Complete = Expected ÷ Budgeted. Click a job code for its cost codes, labor, equipment, materials, subs and cards.
      </p>
    </Loading>
  );
}
