import { useEffect, useMemo, useRef, useState } from 'react';
import { db } from '../../lib/supabase.js';
import FilterStrip from '../../components/hj/FilterStrip.jsx';
import DataGrid from '../../components/hj/DataGrid.jsx';
import Icon from '../../components/hj/Icon.jsx';
import { common, fetchAll, useRows, Loading, n2 } from './kit.jsx';
import { fkey, ProductionDetail } from './detail.jsx';
import { ReportPage, useReportFilter, useForemen, useKit, sec, summarize } from './panel.jsx';
import { productionSummary, varianceByJob, parseList } from '../../lib/reportCalc.js';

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

export const CHART_MIN_BAND = 44;
export const CHART_MAX_BAR = 56;
const CHART_LEFT = 78;
const CHART_RIGHT = 16;

/*
 * Bar layout for the variance chart. Bands share the container width so a single job
 * sits centered in a full-width plot. Below CHART_MIN_BAND px a band stays at that
 * width, the plot scrolls sideways and the job labels turn -45°.
 */
export function chartLayout(n, containerWidth = 960) {
  const avail = Math.max(0, containerWidth - CHART_LEFT - CHART_RIGHT);
  const natural = n > 0 ? avail / n : avail;
  const rotate = natural < CHART_MIN_BAND;
  const band = rotate ? CHART_MIN_BAND : natural;
  const barW = Math.min(CHART_MAX_BAR, band * 0.6);
  const width = Math.max(containerWidth, CHART_LEFT + n * band + CHART_RIGHT);
  return { left: CHART_LEFT, right: CHART_RIGHT, band, barW, width, rotate, scrolls: width > containerWidth };
}

// Width of an element, kept up to date as the window resizes.
export function useWidth(fallback = 960) {
  const ref = useRef(null);
  const [w, setW] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const read = () => { const cw = el.clientWidth; if (cw > 0) setW(cw); };
    read();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', read);
      return () => window.removeEventListener('resize', read);
    }
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/*
 * Expected − Actual hours by job, full width like HeavyJob: gridlines, a zero line, a
 * y-axis title and "Jobs" under the bars. Bars above zero (green) came in under the
 * budgeted hours, bars below zero (red) went over.
 */
export function VarianceChart({ data = [], height = 260 }) {
  const [ref, containerWidth] = useWidth();
  if (!data.length) {
    return <p className="muted small hj-chart-empty">Nothing to chart: no cost codes in this range have a budgeted quantity and hours (Setup → Cost Codes).</p>;
  }
  const L = chartLayout(data.length, containerWidth);
  const h = Math.max(260, height);
  const top = 16;
  const bottom = L.rotate ? 84 : 52;
  const { left, band, barW, width } = L;
  const plotH = h - top - bottom;
  const vals = data.map((d) => d.variance);
  const ticks = axisTicks(Math.min(0, ...vals), Math.max(0, ...vals));
  const lo = Math.min(...ticks);
  const hi = Math.max(...ticks);
  const y = (v) => top + ((hi - v) / (hi - lo || 1)) * plotH;
  const zero = y(0);
  const labelY = h - bottom + 16;
  return (
    <figure className="hj-chart">
      <figcaption className="hj-chart-title">Expected − Actual by job <span className="muted">(labor hours)</span></figcaption>
      <div className="hj-chart-scroll" ref={ref}>
        <svg
          viewBox={`0 0 ${width} ${h}`} width={L.scrolls ? width : '100%'} height={h}
          preserveAspectRatio="xMinYMid meet" role="img" aria-label="Expected minus actual hours by job"
        >
          {ticks.map((t) => (
            <g key={t} className="hj-tick">
              <line x1={left} x2={width - L.right} y1={y(t)} y2={y(t)} />
              <text x={left - 6} y={y(t)} dy="0.32em" textAnchor="end">{n2(t)}</text>
            </g>
          ))}
          <text className="hj-axis-title" transform={`translate(14 ${top + plotH / 2}) rotate(-90)`} textAnchor="middle">Variance (Expected − Actual hours)</text>
          {data.map((d, i) => {
            const cx = left + i * band + band / 2;
            const x = cx - barW / 2;
            const yv = y(d.variance);
            return (
              <g key={d.job_number}>
                <rect
                  className={`hj-bar ${d.variance >= 0 ? 'pos' : 'neg'}`} x={x} width={barW}
                  y={Math.min(yv, zero)} height={Math.max(1, Math.abs(zero - yv))}
                >
                  <title>{`${d.job_number} ${d.job_name || ''}: expected ${n2(d.expected)} h, actual ${n2(d.actual)} h, ${d.variance >= 0 ? 'under' : 'over'} by ${n2(Math.abs(d.variance))} h`}</title>
                </rect>
                {L.rotate
                  ? <text className="hj-bar-label" x={cx} y={labelY} textAnchor="end" transform={`rotate(-45 ${cx} ${labelY})`}>{d.job_number}</text>
                  : <text className="hj-bar-label" x={cx} y={labelY} textAnchor="middle">{d.job_number}</text>}
              </g>
            );
          })}
          <line className="hj-zero" x1={left} x2={width - L.right} y1={zero} y2={zero} />
          <text className="hj-axis-title" x={left + (width - left - L.right) / 2} y={h - 8} textAnchor="middle">Jobs</text>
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
  const f = useKit(v);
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
    />
  );

  return (
    <ReportPage
      title={title} value={v} onApply={setV} open={open} onOpenChange={setOpen} strip={strip} templates={false}
      titleRow={(
        <div className="hj-page-title-row">
          <h1>{title}</h1>
          {/* Only labor hours are computed against budget here, so "Analyzing" is a label, not a choice. */}
          <span className="hj-analyzing" title="This report compares labor hours with the budgeted hours."><Icon name="chart" size={14} /> Analyzing: <b>Labor Hours</b></span>
        </div>
      )}
      sections={[sec.date(), sec.jobs(), sec.foremen(foremen), sec.codes(), sec.scope()]}
    >
      <Loading st={st}>
        <VarianceChart data={chart} />
        <p className="small muted">Expected = actual quantity × budgeted hours per unit. Performance factor = expected ÷ actual labor hours (above 1 is better than budget). Budgets come from Setup → Cost Codes.</p>
        <DataGrid
          variant="hjReport" columns={PRODUCTION_COLUMNS} rows={shown} rowKey="id" totalsToggle exportName={`production_analysis_${f.from}_${f.to}`}
          pdfTitle={title} emptyText="No production for these filters." className="hj-report-grid" rowGroups
          initialSort={[{ key: 'job_number', dir: 'asc' }, { key: 'code', dir: 'asc' }]}
          paging={shown.length > 1000 ? { pageSize: 500, sizes: [100, 500, 1000] } : false}
        />
        <details className="hj-report-more">
          <summary>Detail by day</summary>
          <ProductionDetail f={f} rows={st.rows?.prod || []} st={st} />
        </details>
      </Loading>
    </ReportPage>
  );
}
