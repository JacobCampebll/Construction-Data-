// Report routes that pair the shared filter panel with an existing report body.
import { useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { db, must } from '../../lib/supabase.js';
import { useSession } from '../../lib/session.jsx';
import { reviewedFilter } from '../../lib/timecards.js';
import { niceDate } from '../../lib/dates.js';
import SelectJobModal, { loadAllJobs } from '../../components/hj/SelectJobModal.jsx';
import { common, fetchAll, useRows, Loading, ResultTable, GroupTable, n2, q3, h2, codeLink } from './kit.jsx';
import { fkey, HoursDetail, CostCodeDetail, Signatures, MaterialsSubs, ByTag } from './detail.jsx';
import { JobSummary, JobSummaryDetail } from './job.jsx';
import { EndOfJob, ESTIMATE_SOURCES } from './eoj.jsx';
import { JobCost, UnitCost } from './cost.jsx';
import { loadJobToDate, costLines } from './data.js';
import { ReportPage, useReportFilter, useForemen, useKit, sec, UnitWarning } from './panel.jsx';
import { costCodeSummary, parseList, costByCode, costExpectations, round, COST_NOTE } from '../../lib/reportCalc.js';

// ---------------------------------------------------------------------------
// Job Summary (B5–B8): one row per job; ?view=detail&job=… is TACCon's per-job drill-down.
export function JobSummaryPage({ title }) {
  const [v, setV] = useReportFilter({ preset: 'last7' });
  const f = useKit(v);
  const p = new URLSearchParams(useLocation().search);
  const detailJob = p.get('view') === 'detail' ? p.get('job') : null;
  if (detailJob) {
    const back = new URLSearchParams();
    if (f.from) back.set('from', f.from);
    if (f.to) back.set('to', f.to);
    const fj = { ...f, job: { job_number: detailJob, job_name: '' }, jobs: undefined, jobsActive: undefined, pending: undefined };
    return (
      <ReportPage title={`${title}: ${detailJob}`} value={v} onApply={setV} sections={[sec.date(), sec.jobs()]} templates={false}>
        <Link className="hj-back-link no-print" to={`/reports/job-summary?${back}`}>‹ Back to Job Summary</Link>
        <JobSummaryDetail f={fj} />
      </ReportPage>
    );
  }
  return (
    <ReportPage title={title} value={v} onApply={setV} sections={[sec.date(), sec.jobs()]}>
      <JobSummary f={f} />
    </ReportPage>
  );
}

// End-Of-Job Review (B9): JOB (required, picked in the Select Job list), COST CODES (greyed
// until a job is picked) and ESTIMATES (where the estimate comes from, FB-EOJ).
function EojJobField({ d, set }) {
  const [pick, setPick] = useState(false);
  return (
    <div className="hj-eoj-job">
      {d.job?.job_number
        ? <span className="hj-eoj-job-name"><b>{d.job.job_number}</b> {d.job.job_name}</span>
        : <span className="hj-no-job">No Job Selected <em className="hj-required">Job is required</em></span>}
      <button type="button" className="hj-link-btn hj-change-job" onClick={() => setPick(true)}>Change job ▾</button>
      {pick && (
        <SelectJobModal variant="filters" value={d.job?.job_number ? d.job : null}
          onPick={(j) => { set('job', j); setPick(false); }} onClose={() => setPick(false)} />
      )}
    </div>
  );
}

export function endOfJobSections() {
  const noJob = (d) => !d.job?.job_number;
  return [
    { key: 'job', label: 'Job', icon: 'jobs', type: 'custom', render: (d, set) => <EojJobField d={d} set={set} /> },
    { ...sec.codes({ tags: true }), disabled: noJob },
    {
      key: 'estimates', label: 'Estimates', icon: 'file', type: 'custom',
      render: (d, set) => (noJob(d) ? <span className="muted small hj-eoj-pick-first">Please select a job first.</span> : (
        <div className="hj-radio-group stack" role="radiogroup" aria-label="Estimates">
          {ESTIMATE_SOURCES.map(([k, l]) => (
            <label key={k} className="hj-radio"><input type="radio" name="hj-estimates" checked={(d.estimates || 'setup') === k} onChange={() => set('estimates', k)} />{l}</label>
          ))}
        </div>
      )),
    },
  ];
}

export function EndOfJobPage({ title }) {
  // One job, chosen in the panel; no Active filter (a finished job is the usual case).
  const [v, setV] = useReportFilter({ preset: 'custom', value: { date: null, jobs: 'all', estimates: 'setup' } });
  const kit = useKit(v);
  const f = { ...kit, jobs: undefined, jobsActive: undefined, job: v.job?.job_number ? v.job : null };
  const codes = v.codes === 'custom' ? parseList(v.codeText) : v.codes === 'tags' ? kit.codes : [];
  return (
    <ReportPage
      title={title} value={v} onApply={setV} summary={false} defaultOpen={!f.job} templates={false} panelHeader
      canApply={(d) => Boolean(d.job?.job_number)} sections={endOfJobSections()}
    >
      {f.job && codes.length > 0 && <p className="hj-report-filters"><span>Cost codes {codes.join(', ')}</span></p>}
      <EndOfJob f={f} codes={codes} estimates={v.estimates || 'setup'} />
    </ReportPage>
  );
}

// ---------------------------------------------------------------------------
// Cost Code Summary (C1–C3): HeavyJob's columns. Office: Budgeted / Expected / Actual All Cost
// (FB-1); everyone else the same in labor hours. TACCon's period and to-date hour columns stay
// in Show/Hide Columns; the MMR phases are under the grid.
export function costCodeSummaryRows({ rows = [], jtd = new Map(), range = new Map(), names = new Map(), money: dollars = false }) {
  return rows.map((r) => {
    const k = `${r.job_number}|${r.code}`;
    const e = costExpectations({ budget_qty: r.budget_qty, budget_hours: r.budget_hours, actual_qty: r.period_qty, jtd_cost: jtd.get(k)?.total, jtd_hours: r.hours_to_date });
    const budgeted = dollars ? e.budgetCost : round(Number(r.budget_hours) || 0, 2);
    const expected = dollars ? e.expectedCost : e.expectedHours;
    const actual = dollars ? round(range.get(k)?.total || 0, 2) : round(Number(r.period_hours) || 0, 2);
    return { ...r, job_name: r.job_name || names.get(r.job_number) || '', budgeted, expected, actual, variance: round(expected - actual, 2) };
  });
}

export function CostCodeSummaryPage({ title }) {
  const { isOffice } = useSession();
  const [v, setV] = useReportFilter({ preset: 'last7', value: { includeAll: false } });
  const f = useKit(v);
  // includeAll: the box inside Cost Codes; include: ['all'] is how older saved templates kept it.
  const includeAll = Boolean(v.includeAll) || (v.include || []).includes('all');
  const st = useRows(async () => {
    const [prod, rangeCost, all] = await Promise.all([
      fetchAll(() => common(db.from('v_production').select('job_number,job_name,code,description,unit,quantity,labor_hours,status,work_date,foreman_name'), f, { codeCol: 'code' })),
      isOffice ? fetchAll(() => common(costLines(db.from('v_cost_detail')), f, { codeCol: 'cost_code' }).neq('line_type', 'quantity')) : [],
      loadAllJobs().catch(() => []),
    ]);
    // Include all active cost codes: every chosen job's codes, not only the ones with time.
    const jobs = f.job ? [f.job.job_number] : [...new Set([...prod.map((r) => r.job_number), ...(includeAll && f.jobs && !f.jobsActive ? f.jobs : [])])];
    const jtd = await loadJobToDate(jobs, { office: isOffice });
    const mmr = f.job ? must(await db.from('v_phase_budget').select('*').eq('job_number', f.job.job_number).order('phase')) : [];
    return { prod, progress: jtd.progress, jtd: jtd.jtd, range: costByCode(rangeCost), mmr, names: new Map(all.map((j) => [j.job_number, j.job_name])) };
  }, [fkey(f), includeAll, isOffice]);
  const rows = useMemo(() => (st.rows ? costCodeSummaryRows({
    rows: costCodeSummary(st.rows.progress, st.rows.prod, includeAll, f.codes), jtd: st.rows.jtd, range: st.rows.range, names: st.rows.names, money: isOffice,
  }) : []), [st.rows, includeAll, f.codes.join(), isOffice]); // eslint-disable-line react-hooks/exhaustive-deps
  const over = (a, b) => (a != null && b != null && Number(a) > Number(b) ? 'over' : '');
  const $ = isOffice ? { kind: 'money' } : {};
  const negHours = isOffice ? {} : { show: (r) => (r.variance < 0 ? <span className="neg">{h2(r.variance)}</span> : h2(r.variance)), csv: (r) => r.variance };
  const columns = [
    { key: 'job_number', label: 'Job Code' },
    { key: 'job_name', label: 'Job Description' },
    { key: 'code', label: 'Cost Code', show: (r) => <>{codeLink(r.job_number, r.code, r.code, f)}{!r.has_budget && <span className="tag">no budget</span>}</>, csv: (r) => r.code },
    { key: 'description', label: 'Description' },
    { key: 'unit', label: 'Unit' },
    { key: 'budget_qty', label: 'Budgeted Quantity', num: true },
    { key: 'period_qty', label: 'Actual Quantity', num: true, title: 'Quantity in the date range' },
    { key: 'pct_complete', label: 'Percent Complete', num: true, kind: 'pct', title: 'Quantity to date ÷ budgeted quantity' },
    { key: 'budgeted', label: isOffice ? 'Budgeted All Cost' : 'Budgeted Hours', num: true, total: 'sum', title: isOffice ? COST_NOTE : undefined, ...$ },
    { key: 'expected', label: isOffice ? 'Expected All Cost' : 'Expected Hours', num: true, total: 'sum', title: isOffice ? COST_NOTE : 'Actual quantity × budget hours per unit', ...$ },
    { key: 'actual', label: isOffice ? 'Actual All Cost' : 'Actual Hours', num: true, total: 'sum', ...$ },
    { key: 'variance', label: isOffice ? 'All Cost Variance' : 'Hours Variance', num: true, total: 'sum', ...$, ...negHours },
    // TACCon's hour columns (C2): in Show/Hide Columns.
    { key: 'period_hours', label: 'Labor Hours (period)', num: true, total: 'sum', hidden: true },
    { key: 'qty_to_date', label: 'Qty To Date', num: true, hidden: true },
    { key: 'qty_remaining', label: 'Remaining', num: true, hidden: true, show: (r) => <span className={r.qty_remaining < 0 ? 'over' : ''}>{q3(r.qty_remaining)}</span> },
    { key: 'budget_hours', label: 'Budget Hrs', num: true, total: 'sum', hidden: true },
    { key: 'hours_to_date', label: 'Hrs To Date', num: true, total: 'sum', hidden: true, show: (r) => <span className={over(r.hours_to_date, r.budget_hours)}>{n2(r.hours_to_date)}</span> },
    { key: 'hours_remaining', label: 'Hrs Left', num: true, hidden: true, show: (r) => <span className={r.hours_remaining < 0 ? 'over' : ''}>{n2(r.hours_remaining)}</span> },
    { key: 'hours_per_unit', label: 'Hrs / Unit', num: true, hidden: true },
  ];
  const phaseCols = [
    { key: 'phase', label: 'Phase' }, { key: 'unit', label: 'Unit' },
    { key: 'budget', label: 'Budget', num: true }, { key: 'used', label: 'Used', num: true },
    { key: 'remain', label: 'Remaining', num: true, show: (r) => <span className={r.remain < 0 ? 'over' : ''}>{n2(r.remain)}</span> },
  ];
  return (
    <ReportPage title={title} value={v} onApply={setV} sections={[sec.date(), sec.jobs(), sec.codes({ includeAll: true })]}>
      <Loading st={st}>
        <ResultTable rows={rows} columns={columns} title="Cost Code Summary" initialSort={[{ key: 'job_number', dir: 'asc' }, { key: 'code', dir: 'asc' }]} name={`cost_code_summary_${f.job?.job_number || 'all'}_${f.from}_${f.to}`} empty="No cost codes with time in this period. Tick Include all active cost codes to list every code." />
        <p className="small muted hj-report-foot">
          {isOffice ? `Budgeted and Expected All Cost: ${COST_NOTE.toLowerCase()}, using each cost code's job-to-date cost per labor hour.` : 'Budgeted Hours come from Setup → Cost Codes. Expected Hours = actual quantity × budget hours per unit.'}
          {' '}Percent Complete = quantity to date ÷ budgeted quantity.
        </p>
        {st.rows?.mmr?.length > 0 && (
          <details className="hj-report-more">
            <summary>Monday Morning Report phases <small className="muted">report of {niceDate(st.rows.mmr[0].report_date)}</small></summary>
            <GroupTable rows={st.rows.mmr.map((p, i) => ({ ...p, id: i }))} columns={phaseCols} />
          </details>
        )}
      </Loading>
    </ReportPage>
  );
}

// ---------------------------------------------------------------------------
export function CostCodeDetailPage({ title }) {
  const foremen = useForemen();
  const [v, setV] = useReportFilter({ preset: 'lastPayWeek' });
  const f = useKit(v);
  return (
    <ReportPage title={title} value={v} onApply={setV} banner={<UnitWarning />} sections={[sec.date(), sec.jobs(), sec.foremen(foremen), sec.codes()]}>
      <CostCodeDetail f={f} />
    </ReportPage>
  );
}

// Costs By Tag (office) / Quantities By Tag (C7–C10): DATE / JOBS / FOREMEN / COST CODES only;
// tags are a column (filter or group by Setup Tags). ?tag= starts that column filter.
export function TagPage({ title, mode }) {
  const foremen = useForemen();
  const [v, setV] = useReportFilter({ preset: 'last7' });
  const f = useKit(v);
  const tagParam = new URLSearchParams(useLocation().search).get('tag') || '';
  return (
    <ReportPage
      title={title} value={v} onApply={setV} banner={<UnitWarning />} firstVisit={mode === 'cost' ? 'costs-by-tag' : 'quantities-by-tag'}
      sections={[sec.date(), sec.jobs(), sec.foremen(foremen), sec.codes()]}
    >
      <ByTag f={f} mode={mode} tagParam={tagParam} />
    </ReportPage>
  );
}

// ---------------------------------------------------------------------------
export function SignaturesPage({ title }) {
  const foremen = useForemen();
  // G9: Include starts on Signed, under an OPTIONS bar.
  const [v, setV] = useReportFilter({ preset: 'last7', value: { who: 'all', include: 'signed', jobs: 'all' } });
  const f = useKit(v);
  return (
    <ReportPage
      title={title} value={v} onApply={setV} firstVisit="signatures"
      sections={[
        sec.date(), sec.foremen(foremen),
        sec.people('who', 'Employees', [['all', 'All'], ['active', 'Active'], ['custom', 'Custom']]),
        { key: 'sigopts', label: 'Options', icon: 'options', type: 'fields', fields: [sec.radio('include', 'Include', [['signed', 'Signed'], ['unsigned', 'Unsigned'], ['both', 'Both']], 'status')] },
      ]}
    >
      <Signatures f={f} include={v.include} who={v.who} whoText={v.whoText} />
    </ReportPage>
  );
}

// Approved Yes / No / Both -> statuses.
export function approvedStatuses(tri) {
  if (tri === 'yes') return ['approved', 'sent_to_payroll'];
  if (tri === 'no') return ['draft', 'submitted'];
  return null;
}

export function DetailPage({ title, kind }) {
  const emp = kind === 'employee';
  const foremen = useForemen();
  const [v, setV] = useReportFilter({ preset: 'last7', value: { who: 'all', status: { approved: 'both', reviewed: 'both' } } });
  // G5: Equipment Detail has no Status section.
  const statuses = emp ? approvedStatuses(v.status?.approved) : null;
  const reviewed = emp ? reviewedFilter(v.status || {}) : null;
  const kit = useKit(v);
  const f = { ...kit, ...(statuses ? { statuses } : {}), ...(reviewed ? { reviewed } : {}) };
  // G3: Employees / Equipment are All / Custom (an older saved Active reads as All).
  const who = v.who === 'active' ? 'all' : v.who;
  return (
    <ReportPage
      title={title} value={v} onApply={setV} firstVisit={emp ? 'employee-detail' : 'equipment-detail'}
      sections={[
        sec.date(), sec.jobs(), sec.foremen(foremen),
        emp
          ? sec.people('who', 'Employees', [['all', 'All'], ['custom', 'Custom']])
          : sec.people('who', 'Equipment', [['all', 'All'], ['custom', 'Custom']], { icon: 'equipment' }),
        sec.codes(),
        // G2: Approved and Reviewed, Yes / No / Both.
        emp && sec.tri('status', 'Status', [['approved', 'Approved'], ['reviewed', 'Reviewed']]),
      ]}
    >
      <HoursDetail kind={kind} f={f} who={who} whoText={v.whoText} reviewed={reviewed} />
    </ReportPage>
  );
}

export function MaterialsSubsPage({ title }) {
  const foremen = useForemen();
  const [v, setV] = useReportFilter({ preset: 'last7', value: { mats: 'all', subs: 'all', items: 'all' } });
  const three = [['all', 'All'], ['none', 'None'], ['custom', 'Custom']];
  const f = useKit(v);
  return (
    <ReportPage
      title={title} value={v} onApply={setV} banner={<UnitWarning />} firstVisit="materials-and-subs"
      sections={[
        sec.date(), sec.jobs(), sec.foremen(foremen), sec.codes(),
        // G13: one MATERIALS & SUBS section with three sub-groups.
        {
          key: 'matsubs', label: 'Materials & Subs', icon: 'file', type: 'fields',
          fields: [
            sec.people('mats', 'Materials', three),
            sec.people('subs', 'Subs', three),
            { ...sec.people('items', 'Custom Cost Type Items', three), renderCustom: (d, set) => (
              <input aria-label="Custom Cost Type Items names" value={d.itemsText || ''} onChange={(e) => set('itemsText', e.target.value)} placeholder="Cost types, comma separated" />
            ) },
          ],
        },
      ]}
    >
      <MaterialsSubs f={f} mats={v.mats} matText={v.matsText} subs={v.subs} subText={v.subsText} items={v.items} itemText={v.itemsText} />
    </ReportPage>
  );
}

// ---------------------------------------------------------------------------
// Cost (office only)
export function CostPage({ title, which }) {
  const foremen = useForemen();
  const [v, setV] = useReportFilter({ preset: 'last7' });
  const f = useKit(v);
  return (
    <ReportPage title={title} value={v} onApply={setV} sections={[sec.date(), sec.jobs(), sec.foremen(foremen), sec.codes(), sec.scope()]}>
      {which === 'unit' ? <UnitCost f={f} /> : <JobCost f={f} />}
    </ReportPage>
  );
}
