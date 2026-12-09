import { useMemo, useState } from 'react';
import { db } from '../../lib/supabase.js';
import FilterStrip from '../../components/hj/FilterStrip.jsx';
import DataGrid from '../../components/hj/DataGrid.jsx';
import { common, fetchAll, useRows, Loading, n2 } from './kit.jsx';
import { fkey, ProductionDetail } from './detail.jsx';
import { ReportPage, useReportFilter, useForemen, sec, summarize } from './panel.jsx';
import { toKit, productionSummary, varianceByJob, parseList } from '../../lib/reportCalc.js';

// Evenly spaced axis ticks covering lo..hi, including zero.
export function axisTicks(lo, hi, count = 4) {
  const span = hi - lo || 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || raw;
  const out = [];
  for (let t = Math.floor(lo / step) * step; t <= hi + step / 2; t += step) out.push(Number(t.toFixed(6)));
  return out;
}

/*
 * Expected − Actual hours by job. Bars above zero (green) came in under the budgeted hours,
 * bars below zero (red) went over. Job labels are rotated under the axis.
 */
export function VarianceChart({ data = [], height = 260 }) {
  if (!data.length) {
    return <p className="muted small hj-chart-empty">Nothing to chart: no cost codes in this range have a budgeted quantity and hours (Setup → Cost Codes).</p>;
  }
  const top = 16;
  const bottom = 86;
  const left = 56;
  const band = 56;
  const width = left + data.length * band + 16;
  const plotH = height - top - bottom;
  const vals = data.map((d) => d.variance);
  const ticks = axisTicks(Math.min(0, ...vals), Math.max(0, ...vals));
  const lo = Math.min(...ticks);
  const hi = Math.max(...ticks);
  const y = (v) => top + ((hi - v) / (hi - lo || 1)) * plotH;
  const zero = y(0);
  return (
    <figure className="hj-chart">
      <figcaption className="hj-chart-title">Expected − Actual by job <span className="muted">(labor hours)</span></figcaption>
      <div className="hj-chart-scroll">
        <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label="Expected minus actual hours by job">
          {ticks.map((t) => (
            <g key={t} className="hj-tick">
              <line x1={left} x2={width - 8} y1={y(t)} y2={y(t)} />
              <text x={left - 6} y={y(t)} dy="0.32em" textAnchor="end">{n2(t)}</text>
            </g>
          ))}
          {data.map((d, i) => {
            const x = left + i * band + band * 0.2;
            const w = band * 0.6;
            const yv = y(d.variance);
            const cx = x + w / 2;
            return (
              <g key={d.job_number}>
                <rect
                  className={`hj-bar ${d.variance >= 0 ? 'pos' : 'neg'}`} x={x} width={w}
                  y={Math.min(yv, zero)} height={Math.max(1, Math.abs(zero - yv))}
                >
                  <title>{`${d.job_number} ${d.job_name || ''}: expected ${n2(d.expected)} h, actual ${n2(d.actual)} h, ${d.variance >= 0 ? 'under' : 'over'} by ${n2(Math.abs(d.variance))} h`}</title>
                </rect>
                <text className="hj-bar-label" x={cx} y={height - bottom + 14} textAnchor="end" transform={`rotate(-45 ${cx} ${height - bottom + 14})`}>{d.job_number}</text>
              </g>
            );
          })}
          <line className="hj-zero" x1={left} x2={width - 8} y1={zero} y2={zero} />
        </svg>
      </div>
    </figure>
  );
}

const pct = (v) => (v == null ? '' : `${n2(v)}%`);

export const PRODUCTION_COLUMNS = [
  { key: 'job_number', label: 'Code', band: 'Job' },
  { key: 'job_name', label: 'Description', band: 'Job' },
  { key: 'code', label: 'Code', band: 'Cost Code' },
  { key: 'description', label: 'Description', band: 'Cost Code' },
  { key: 'unit', label: 'Unit' },
  { key: 'budget_qty', label: 'Budgeted Quantity', num: true, render: (r) => n2(r.budget_qty) },
  { key: 'actual_qty', label: 'Actual Quantity', num: true, render: (r) => n2(r.actual_qty) },
  { key: 'completion', label: 'Completion', num: true, render: (r) => pct(r.completion) },
  { key: 'performance', label: 'Performance Factor', num: true, render: (r) => (r.performance == null ? '' : <span className={r.performance < 1 ? 'over' : 'ok'}>{n2(r.performance)}</span>) },
  { key: 'expected', label: 'Expected', num: true, total: 'sum', render: (r) => n2(r.expected) },
  { key: 'actual_hours', label: 'Actual', num: true, total: 'sum', render: (r) => n2(r.actual_hours) },
];

export default function ProductionAnalysis({ title = 'Production Analysis Report' }) {
  const foremen = useForemen();
  const [v, setV] = useReportFilter({ preset: 'last7' });
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const f = toKit(v);
  const st = useRows(async () => {
    const prod = await fetchAll(() => common(db.from('v_production').select('*'), f, { codeCol: 'code' }).order('work_date'));
    const jobs = [...new Set(prod.map((r) => r.job_number))];
    const budgets = [];
    for (let i = 0; i < jobs.length; i += 100) {
      const part = jobs.slice(i, i + 100);
      budgets.push(...await fetchAll(() => db.from('v_cost_code_progress').select('job_number,code,budget_qty,budget_hours').in('job_number', part)));
    }
    return { prod, budgets };
  }, [fkey(f)]);
  const summary = useMemo(() => productionSummary(st.rows?.prod, st.rows?.budgets), [st.rows]);
  const s = search.trim().toLowerCase();
  const shown = s ? summary.filter((r) => [r.job_number, r.job_name, r.code, r.description].some((x) => String(x || '').toLowerCase().includes(s))) : summary;
  const chart = useMemo(() => varianceByJob(shown), [shown]);
  const [dateLine, jobLine] = summarize(v);
  const more = [v.foremen === 'custom' && v.foreman, v.codes === 'custom' && parseList(v.codeText).length && 'Cost codes', v.scope !== 'active' && 'Time cards'].filter(Boolean);

  const strip = (
    <FilterStrip
      className="hj-report-strip no-print"
      cells={[
        { key: 'search', label: 'SEARCH', value: <input className="hj-strip-input" aria-label="Search" placeholder="Job or cost code" value={search} onChange={(e) => setSearch(e.target.value)} /> },
        { key: 'date', label: 'DATE RANGE', value: dateLine, icon: 'calendar', onClick: () => setOpen(true) },
        { key: 'jobs', label: 'JOB(S)', value: jobLine, icon: 'jobs', onClick: () => setOpen(true) },
        { key: 'more', label: 'MORE FILTERS', value: more.length ? more.join(', ') : 'None', icon: 'funnel', onClick: () => setOpen(true) },
      ]}
    >
      <label className="hj-analyzing">Analyzing
        <select disabled value="total" aria-label="Analyzing" title="This report compares labor hours with the budgeted hours."><option value="total">Total Cost</option></select>
      </label>
    </FilterStrip>
  );

  return (
    <ReportPage
      title={title} value={v} onApply={setV} open={open} onOpenChange={setOpen} strip={strip}
      sections={[sec.date(), sec.jobs(), sec.foremen(foremen), sec.codes(), sec.scope()]}
    >
      <Loading st={st}>
        <VarianceChart data={chart} />
        <p className="small muted">Expected = actual quantity × budgeted hours per unit. Performance factor = expected ÷ actual labor hours (above 1 is better than budget). Budgets come from Setup → Cost Codes.</p>
        <DataGrid
          columns={PRODUCTION_COLUMNS} rows={shown} rowKey="id" totalsToggle exportName={`production_analysis_${f.from}_${f.to}`}
          exportLabel="DOWNLOAD" emptyText="No production for these filters." className="hj-report-grid"
          paging={shown.length > 300 ? { pageSize: 100, sizes: [50, 100, 500] } : false}
        />
        <details className="hj-report-more">
          <summary>Detail by day</summary>
          <ProductionDetail f={f} rows={st.rows?.prod || []} st={st} />
        </details>
      </Loading>
    </ReportPage>
  );
}
