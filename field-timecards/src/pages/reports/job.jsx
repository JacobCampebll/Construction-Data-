import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { db, must } from '../../lib/supabase.js';
import { niceDate } from '../../lib/dates.js';
import { common, fetchAll, useRows, GroupTable, CsvButton, Loading, n2, sum, rate } from './kit.jsx';
import { fkey } from './detail.jsx';
import { parseList } from '../../lib/reportCalc.js';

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
// Job summary: everything on one job for a period
// ---------------------------------------------------------------------------
export function JobSummary({ f }) {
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
// End of job review: budget against actual for the whole job
// ---------------------------------------------------------------------------
export function EndOfJob({ f, codes = [] }) {
  const st = useRows(async () => {
    if (!f.job) return null;
    const j = f.job.job_number;
    const [progress, phases, mmr, cards, signs] = await Promise.all([
      db.from('v_cost_code_progress').select('*').eq('job_number', j).order('code').then(must),
      db.from('v_phase_budget').select('*').eq('job_number', j).order('phase').then(must),
      db.from('v_mmr_jobs').select('*').eq('job_number', j).maybeSingle().then(must),
      fetchAll(() => db.from('v_card_summary').select('id,work_date,status,labor_hours,equipment_hours,signoffs_no').eq('job_number', j).order('work_date')),
      fetchAll(() => db.from('v_signoff_detail').select('answer').eq('job_number', j).eq('answer', 'no')),
    ]);
    return { progress, phases, mmr, cards, signs };
  }, [f.job?.job_number]);
  const raw = st.rows;
  // Cost Codes: Custom keeps codes starting with any of the entries.
  const want = (Array.isArray(codes) ? codes : parseList(codes)).map((c) => c.toLowerCase());
  const d = raw && want.length ? { ...raw, progress: raw.progress.filter((p) => want.some((w) => String(p.code).toLowerCase().startsWith(w))) } : raw;
  const live = d ? d.cards.filter((c) => c.status !== 'rejected') : [];
  const over = d ? d.progress.filter((p) => p.budget_hours && p.hours_to_date > p.budget_hours) : [];

  const progCols = [
    { key: 'code', label: 'Cost code' }, { key: 'description', label: 'Description' }, { key: 'unit', label: 'Unit' },
    { key: 'budget_qty', label: 'Budget qty', num: true }, { key: 'qty_to_date', label: 'Actual qty', num: true },
    { key: 'pct_complete', label: '% qty', num: true },
    { key: 'budget_hours', label: 'Budget hrs', num: true, total: 'sum' }, { key: 'hours_to_date', label: 'Actual hrs', num: true, total: 'sum' },
    { key: 'hours_var', label: 'Hrs over (+) / under (−)', num: true, total: 'sum', get: (r) => (r.budget_hours ? Number(r.hours_to_date) - Number(r.budget_hours) : null),
      show: (r) => (r.budget_hours ? <span className={Number(r.hours_to_date) > Number(r.budget_hours) ? 'over' : 'ok'}>{n2(Number(r.hours_to_date) - Number(r.budget_hours))}</span> : '') },
    { key: 'budget_rate', label: 'Budget units / hr', num: true, get: (r) => rate(r.budget_qty, r.budget_hours) },
    { key: 'actual_rate', label: 'Actual units / hr', num: true, get: (r) => rate(r.qty_to_date, r.hours_to_date) },
    { key: 'last_date', label: 'Last day', show: (r) => niceDate(r.last_date), csv: (r) => r.last_date },
  ];
  const phaseCols = [
    { key: 'phase', label: 'Phase' }, { key: 'unit', label: 'Unit' },
    { key: 'budget', label: 'Budget', num: true }, { key: 'used', label: 'Used', num: true }, { key: 'remain', label: 'Remaining', num: true },
    { key: 'pct', label: '% used', num: true, get: (r) => (Number(r.budget) ? Number(((100 * Number(r.used)) / Number(r.budget)).toFixed(1)) : null),
      show: (r) => (Number(r.budget) ? <span className={Number(r.used) > Number(r.budget) ? 'over' : ''}>{n2((100 * Number(r.used)) / Number(r.budget))}%</span> : '') },
  ];
  const name = `end_of_job_${f.job?.job_number}`;
  return (
    <div className="stack">
      {!f.job ? <p className="hj-required-note">Job is required. Pick one under JOB in the report filters.</p> : (
        <Loading st={st}>
          {d && <>
            {d.mmr && <p className="small muted">{d.mmr.job_name} · {d.mmr.customer} · Superintendent {d.mmr.superintendent}{d.mmr.pm ? ` · PM ${d.mmr.pm}` : ''}{d.mmr.completion_date ? ` · Completion ${niceDate(d.mmr.completion_date)}` : ''} · MMR of {niceDate(d.mmr.report_date)}</p>}
            <p className="small muted hj-report-facts">
              {[`${new Set(live.map((c) => c.work_date)).size} days worked`,
                live.length ? `${niceDate(live[0].work_date)} – ${niceDate(live[live.length - 1].work_date)}` : null,
                `${n2(sum(live, 'labor_hours'))} labor hrs`, `${n2(sum(live, 'equipment_hours'))} equipment hrs`,
                `${over.length} cost codes over budget hours`, `${d.cards.length - live.length} rejected cards`, `${d.signs.length} "No" sign-offs`,
                `${live.filter((c) => !['approved', 'sent_to_payroll'].includes(c.status)).length} not yet approved`,
              ].filter(Boolean).join(' · ')}
            </p>
            <div className="row-between"><h3>Cost codes: budget against time cards</h3><CsvButton name={`${name}_cost_codes`} rows={d.progress} columns={progCols} /></div>
            <p className="small muted">Budgets are the ones entered in Setup → Cost codes for this job. Actuals are from time cards that are not rejected; hours are labor hours.</p>
            <GroupTable rows={d.progress} columns={progCols} empty="No cost codes with budgets or time on this job yet." />
            <div className="row-between"><h3>MMR phases</h3><CsvButton name={`${name}_mmr_phases`} rows={d.phases} columns={phaseCols} /></div>
            <p className="small muted">From the latest Monday Morning Report for this job.</p>
            <GroupTable rows={d.phases} columns={phaseCols} empty="This job is not on the MMR." />
          </>}
        </Loading>
      )}
    </div>
  );
}
