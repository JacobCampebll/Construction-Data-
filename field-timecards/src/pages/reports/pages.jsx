// Report routes that pair the shared filter panel with an existing report body.
import { useMemo } from 'react';
import { db, must } from '../../lib/supabase.js';
import { niceDate } from '../../lib/dates.js';
import { common, fetchAll, useRows, Loading, ResultTable, GroupTable, n2, q3, h2, codeLink } from './kit.jsx';
import { fkey, HoursDetail, CostCodeDetail, Signatures, MaterialsSubs, ByTag } from './detail.jsx';
import { JobSummary, EndOfJob } from './job.jsx';
import { JobCost, UnitCost } from './cost.jsx';
import { ReportPage, useReportFilter, useForemen, useKit, sec, UnitWarning } from './panel.jsx';
import { costCodeSummary, parseList } from '../../lib/reportCalc.js';
import { JobPicker } from '../../components/ui.jsx';

// ---------------------------------------------------------------------------
export function JobSummaryPage({ title }) {
  const [v, setV] = useReportFilter({ preset: 'last7' });
  const f = useKit(v);
  return (
    <ReportPage title={title} value={v} onApply={setV} sections={[sec.date(), sec.jobs()]}>
      <JobSummary f={f} />
    </ReportPage>
  );
}

// End-Of-Job Review: a job is required before Apply works.
export function endOfJobSections() {
  return [
    {
      key: 'job', label: 'Job', icon: 'jobs', type: 'custom',
      render: (d, set) => (
        <>
          <JobPicker value={d.job} onChange={(j) => set('job', j)} placeholder="Job number or name" />
          {d.job?.job_number
            ? <span className="small">{d.job.job_number} {d.job.job_name}</span>
            : <span className="hj-no-job">No Job Selected <em className="hj-required">Job is required</em></span>}
        </>
      ),
    },
    sec.codes({ tags: true }),
  ];
}

export function EndOfJobPage({ title }) {
  // One job, chosen in the panel; no Active filter (a finished job is the usual case).
  const [v, setV] = useReportFilter({ preset: 'custom', value: { date: null, jobs: 'all' } });
  const kit = useKit(v);
  const f = { ...kit, jobs: undefined, jobsActive: undefined, job: v.job?.job_number ? v.job : null };
  const codes = v.codes === 'custom' ? parseList(v.codeText) : v.codes === 'tags' ? kit.codes : [];
  return (
    <ReportPage
      title={title} value={v} onApply={setV} summary={false} defaultOpen={!f.job} templates={false} panelHeader
      canApply={(d) => Boolean(d.job?.job_number)} sections={endOfJobSections()}
    >
      {f.job && <p className="hj-report-filters"><span>Job {f.job.job_number} {f.job.job_name}{codes.length ? ` · Cost codes ${codes.join(', ')}` : ''}</span></p>}
      <EndOfJob f={f} codes={codes} />
    </ReportPage>
  );
}

// ---------------------------------------------------------------------------
export function CostCodeSummaryPage({ title }) {
  const [v, setV] = useReportFilter({ preset: 'last7', value: { includeAll: false } });
  const f = useKit(v);
  // includeAll: the box inside Cost Codes; include: ['all'] is how older saved templates kept it.
  const includeAll = Boolean(v.includeAll) || (v.include || []).includes('all');
  const st = useRows(async () => {
    const prod = await fetchAll(() => common(db.from('v_production').select('job_number,job_name,code,description,unit,quantity,labor_hours,status,work_date,foreman_name'), f, { codeCol: 'code' }));
    // Include all active cost codes: every chosen job's codes, not only the ones with time.
    const jobs = f.job ? [f.job.job_number] : [...new Set([...prod.map((r) => r.job_number), ...(includeAll && f.jobs && !f.jobsActive ? f.jobs : [])])];
    const progress = [];
    for (let i = 0; i < jobs.length; i += 100) {
      const part = jobs.slice(i, i + 100);
      progress.push(...await fetchAll(() => db.from('v_cost_code_progress').select('*').in('job_number', part).order('job_number').order('code')));
    }
    const mmr = f.job ? must(await db.from('v_phase_budget').select('*').eq('job_number', f.job.job_number).order('phase')) : [];
    return { prod, progress, mmr };
  }, [fkey(f), includeAll]);
  const rows = useMemo(() => (st.rows ? costCodeSummary(st.rows.progress, st.rows.prod, includeAll, f.codes) : []), [st.rows, includeAll, f.codes.join()]);
  const many = new Set(rows.map((r) => r.job_number)).size > 1;
  const over = (a, b) => (a != null && b != null && Number(a) > Number(b) ? 'over' : '');
  const columns = [
    ...(many || !f.job ? [{ key: 'job_number', label: 'Job' }] : []),
    { key: 'code', label: 'Code', show: (r) => <>{codeLink(r.job_number, r.code, <b>{r.code}</b>, f)}{!r.has_budget && <span className="tag">no budget</span>}</>, csv: (r) => r.code },
    { key: 'description', label: 'Description' },
    { key: 'unit', label: 'Unit' },
    { key: 'period_qty', label: 'Quantity', num: true, band: 'This Period' },
    { key: 'period_hours', label: 'Labor Hours', num: true, total: 'sum', band: 'This Period' },
    { key: 'budget_qty', label: 'Budget Qty', num: true, band: 'Job To Date' },
    { key: 'qty_to_date', label: 'Qty To Date', num: true, band: 'Job To Date' },
    { key: 'qty_remaining', label: 'Remaining', num: true, band: 'Job To Date', show: (r) => <span className={r.qty_remaining < 0 ? 'over' : ''}>{q3(r.qty_remaining)}</span> },
    { key: 'pct_complete', label: '% Complete', num: true, band: 'Job To Date', show: (r) => (r.pct_complete == null ? '' : <span className={r.pct_complete > 100 ? 'over' : ''}>{h2(r.pct_complete)}%</span>) },
    { key: 'budget_hours', label: 'Budget Hrs', num: true, total: 'sum', band: 'Job To Date' },
    { key: 'hours_to_date', label: 'Hrs To Date', num: true, total: 'sum', band: 'Job To Date', show: (r) => <span className={over(r.hours_to_date, r.budget_hours)}>{n2(r.hours_to_date)}</span> },
    { key: 'hours_remaining', label: 'Hrs Left', num: true, band: 'Job To Date', show: (r) => <span className={r.hours_remaining < 0 ? 'over' : ''}>{n2(r.hours_remaining)}</span> },
    { key: 'hours_per_unit', label: 'Hrs / Unit', num: true, band: 'Job To Date' },
  ];
  const phaseCols = [
    { key: 'phase', label: 'Phase' }, { key: 'unit', label: 'Unit' },
    { key: 'budget', label: 'Budget', num: true }, { key: 'used', label: 'Used', num: true },
    { key: 'remain', label: 'Remaining', num: true, show: (r) => <span className={r.remain < 0 ? 'over' : ''}>{n2(r.remain)}</span> },
  ];
  return (
    <ReportPage
      title={title} value={v} onApply={setV}
      sections={[
        sec.date(), sec.jobs(), sec.codes({ includeAll: true }),
      ]}
    >
      <Loading st={st}>
        <ResultTable rows={rows} columns={columns} title="Cost Code Summary" initialSort={[{ key: 'job_number', dir: 'asc' }, { key: 'code', dir: 'asc' }]} name={`cost_code_summary_${f.job?.job_number || 'all'}_${f.from}_${f.to}`} empty="No cost codes with time in this period. Tick Include all active cost codes to list every code." />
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

// Costs By Tag (office) / Quantities By Tag
export function TagPage({ title, mode }) {
  const foremen = useForemen();
  const [v, setV] = useReportFilter({ preset: 'last7', value: { tag: '' } });
  const f = useKit(v);
  const tags = useRows(async () => must(await db.from('tag').select('id,name,applies_to').eq('active', true).order('name')), []);
  const tagSection = {
    key: 'tag', label: 'Tag', icon: 'code', type: 'custom',
    render: (d, set) => (
      <select aria-label="Tag" value={d.tag || ''} onChange={(e) => set('tag', e.target.value)}>
        <option value="">All tags</option>
        {(tags.rows || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
    ),
  };
  return (
    <ReportPage
      title={title} value={v} onApply={setV} banner={<UnitWarning />} firstVisit={mode === 'cost' ? 'costs-by-tag' : 'quantities-by-tag'}
      sections={[tagSection, sec.date(), sec.jobs(), sec.foremen(foremen), sec.codes()]}
    >
      <ByTag f={f} mode={mode} tags={tags.rows} />
    </ReportPage>
  );
}

// ---------------------------------------------------------------------------
export function SignaturesPage({ title }) {
  const foremen = useForemen();
  const [v, setV] = useReportFilter({ preset: 'last7', value: { who: 'all', include: 'both', jobs: 'all' } });
  const f = useKit(v);
  return (
    <ReportPage
      title={title} value={v} onApply={setV} firstVisit="signatures"
      sections={[
        sec.date(), sec.foremen(foremen),
        sec.people('who', 'Employees', [['all', 'All'], ['active', 'Active'], ['custom', 'Custom']]),
        sec.radio('include', 'Include', [['signed', 'Signed'], ['unsigned', 'Unsigned'], ['both', 'Both']], 'status'),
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
  const [v, setV] = useReportFilter({ preset: 'last7', value: { who: 'all', status: { approved: 'both' } } });
  const statuses = approvedStatuses(v.status?.approved);
  const kit = useKit(v);
  const f = { ...kit, ...(statuses ? { statuses } : {}) };
  return (
    <ReportPage
      title={title} value={v} onApply={setV} firstVisit={emp ? 'employee-detail' : 'equipment-detail'}
      sections={[
        sec.date(), sec.jobs(), sec.foremen(foremen),
        emp
          ? sec.people('who', 'Employees', [['all', 'All'], ['active', 'Active'], ['custom', 'Custom']])
          : sec.people('who', 'Equipment', [['all', 'All'], ['custom', 'Custom']], { icon: 'equipment' }),
        sec.codes(),
        sec.tri('status', 'Status', [['approved', 'Approved']]),
      ]}
    >
      <HoursDetail kind={kind} f={f} who={v.who} whoText={v.whoText} />
    </ReportPage>
  );
}

export function MaterialsSubsPage({ title }) {
  const foremen = useForemen();
  const [v, setV] = useReportFilter({ preset: 'last7', value: { mats: 'all', subs: 'all' } });
  const three = [['all', 'All'], ['none', 'None'], ['custom', 'Custom']];
  const f = useKit(v);
  return (
    <ReportPage
      title={title} value={v} onApply={setV} banner={<UnitWarning />} firstVisit="materials-and-subs"
      sections={[
        sec.date(), sec.jobs(), sec.foremen(foremen), sec.codes(),
        sec.people('mats', 'Materials', three, { icon: 'file' }),
        sec.people('subs', 'Subs', three, { icon: 'users' }),
      ]}
    >
      <MaterialsSubs f={f} mats={v.mats} matText={v.matsText} subs={v.subs} subText={v.subsText} />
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
