import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { db, must } from '../../lib/supabase.js';
import { niceDate } from '../../lib/dates.js';
import { useFilters, Filters, common, fetchAll, useRows, GroupTable, CsvButton, Stats, Loading, n2, sum, rate } from './kit.jsx';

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

function useJobData(f) {
  return useRows(async () => (f.job ? loadJob(f) : null), [f.job?.job_number, f.from, f.to, f.scope]);
}

function JobFilters({ f, setF, children }) {
  return (
    <>
      <Filters f={f} set={setF} show={['job']} />
      {f.job && (
        <Filters f={f} set={setF} show={['dates', 'scope']}>
          <button className="btn small ghost" onClick={() => setF((x) => ({ ...x, from: '2000-01-01', to: '2100-01-01' }))}>Whole job</button>
          {children}
        </Filters>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Job summary: everything on one job for a period
// ---------------------------------------------------------------------------
export function JobSummary() {
  const [f, setF] = useFilters({ from: '2000-01-01', to: '2100-01-01' });
  const st = useJobData(f);
  const d = st.rows;

  const byCode = useMemo(() => (d ? rollup(d.prod, (r) => r.code, (r) => ({ code: r.code, description: r.description, unit: r.unit }), {
    quantity: (r) => r.quantity, labor_hours: (r) => r.labor_hours, equipment_hours: (r) => r.equipment_hours,
  }).map((x) => ({ ...x, per_hour: rate(x.quantity, x.labor_hours) })).sort((a, b) => a.code.localeCompare(b.code)) : []), [d]);
  const byEmp = useMemo(() => (d ? rollup(d.hours.filter((h) => h.row_type === 'employee'), (r) => r.employee_id, (r) => ({ name: `${r.employee_name} #${r.employee_no}`, pay_class: r.pay_class }), { hours: (r) => r.hours }).sort((a, b) => b.hours - a.hours) : []), [d]);
  const byEq = useMemo(() => (d ? rollup(d.hours.filter((h) => h.row_type === 'equipment'), (r) => r.equipment_id, (r) => ({ name: `${r.equipment_no} ${r.equipment_description || ''}` }), { hours: (r) => r.hours }).sort((a, b) => b.hours - a.hours) : []), [d]);
  const byMat = useMemo(() => (d ? rollup(d.mats, (r) => `${r.item}|${r.unit}`, (r) => ({ item: r.item, unit: r.unit }), { quantity: (r) => r.quantity, loads: (r) => r.loads }).sort((a, b) => b.quantity - a.quantity) : []), [d]);
  const bySub = useMemo(() => (d ? rollup(d.subs, (r) => r.subcontractor, (r) => ({ name: r.subcontractor }), { hours: (r) => r.hours, lines: () => 1 }) : []), [d]);

  const codeCols = [
    { key: 'code', label: 'Cost code' }, { key: 'description', label: 'Description' }, { key: 'unit', label: 'Unit' },
    { key: 'quantity', label: 'Qty', num: true }, { key: 'labor_hours', label: 'Labor hrs', num: true, total: 'sum' },
    { key: 'equipment_hours', label: 'Equip hrs', num: true, total: 'sum' }, { key: 'per_hour', label: 'Units / labor hr', num: true }, { key: 'days', label: 'Days', num: true },
  ];
  const empCols = [{ key: 'name', label: 'Employee' }, { key: 'pay_class', label: 'Class' }, { key: 'days', label: 'Days', num: true }, { key: 'hours', label: 'Hours', num: true, total: 'sum' }];
  const eqCols = [{ key: 'name', label: 'Equipment' }, { key: 'days', label: 'Days', num: true }, { key: 'hours', label: 'Hours', num: true, total: 'sum' }];
  const matCols = [{ key: 'item', label: 'Material' }, { key: 'unit', label: 'Unit' }, { key: 'quantity', label: 'Qty', num: true }, { key: 'loads', label: 'Loads', num: true, total: 'sum' }, { key: 'days', label: 'Days', num: true }];
  const subCols = [{ key: 'name', label: 'Subcontractor' }, { key: 'days', label: 'Days', num: true }, { key: 'lines', label: 'Lines', num: true }, { key: 'hours', label: 'Sub hours', num: true, total: 'sum' }];
  const cardCols = [
    { key: 'work_date', label: 'Date', show: (r) => <Link to={`/card/${r.id}`}>{niceDate(r.work_date)}</Link>, csv: (r) => r.work_date },
    { key: 'foreman_name', label: 'Foreman' }, { key: 'status', label: 'Status', show: (r) => <span className={`status s-${r.status}`}>{r.status.replace(/_/g, ' ')}</span> },
    { key: 'crew_count', label: 'Crew', num: true }, { key: 'labor_hours', label: 'Labor hrs', num: true, total: 'sum' },
    { key: 'equipment_hours', label: 'Equip hrs', num: true, total: 'sum' }, { key: 'diary', label: 'Diary', cls: 'small' },
  ];
  const name = `job_${f.job?.job_number}`;

  return (
    <section className="panel stack">
      <JobFilters f={f} setF={setF} />
      {!f.job ? <p className="muted">Pick a job.</p> : (
        <Loading st={st}>
          {d && <>
            <Stats items={[
              ['Cards', d.cards.length], ['Days worked', new Set(d.cards.map((c) => c.work_date)).size],
              ['Labor hours', n2(sum(d.cards, 'labor_hours'))], ['Equipment hours', n2(sum(d.cards, 'equipment_hours'))],
              ['People', byEmp.length], ['Material lines', d.mats.length], ['Sub lines', d.subs.length],
              d.cards.length && ['First / last day', `${niceDate(d.cards[0].work_date)} – ${niceDate(d.cards[d.cards.length - 1].work_date)}`],
            ]} />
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
    </section>
  );
}

// ---------------------------------------------------------------------------
// End of job review: budget against actual for the whole job
// ---------------------------------------------------------------------------
export function EndOfJob() {
  const [f, setF] = useFilters({ from: '2000-01-01', to: '2100-01-01' });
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
  const d = st.rows;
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
    <section className="panel stack">
      <Filters f={f} set={setF} show={['job']} />
      {!f.job ? <p className="muted">Pick a job.</p> : (
        <Loading st={st}>
          {d && <>
            {d.mmr && <p className="small muted">{d.mmr.job_name} · {d.mmr.customer} · Superintendent {d.mmr.superintendent}{d.mmr.pm ? ` · PM ${d.mmr.pm}` : ''}{d.mmr.completion_date ? ` · Completion ${niceDate(d.mmr.completion_date)}` : ''} · MMR of {niceDate(d.mmr.report_date)}</p>}
            <Stats items={[
              ['Days worked', new Set(live.map((c) => c.work_date)).size],
              live.length && ['First / last day', `${niceDate(live[0].work_date)} – ${niceDate(live[live.length - 1].work_date)}`],
              ['Labor hours', n2(sum(live, 'labor_hours'))], ['Equipment hours', n2(sum(live, 'equipment_hours'))],
              ['Cost codes over budget hours', over.length], ['Rejected cards', d.cards.length - live.length], ['"No" sign-offs', d.signs.length],
              ['Not yet approved', live.filter((c) => !['approved', 'sent_to_payroll'].includes(c.status)).length],
            ]} />
            <div className="row-between"><h3>Cost codes: budget against time cards</h3><CsvButton name={`${name}_cost_codes`} rows={d.progress} columns={progCols} /></div>
            <p className="small muted">Budgets are the ones entered in Setup → Cost codes for this job. Actuals are from time cards that are not rejected; hours are labor hours.</p>
            <GroupTable rows={d.progress} columns={progCols} empty="No cost codes with budgets or time on this job yet." />
            <div className="row-between"><h3>MMR phases</h3><CsvButton name={`${name}_mmr_phases`} rows={d.phases} columns={phaseCols} /></div>
            <p className="small muted">From the latest Monday Morning Report for this job.</p>
            <GroupTable rows={d.phases} columns={phaseCols} empty="This job is not on the MMR." />
          </>}
        </Loading>
      )}
    </section>
  );
}
