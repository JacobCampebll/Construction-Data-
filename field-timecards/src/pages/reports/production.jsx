import { useEffect, useMemo, useRef, useState } from 'react';
import { db } from '../../lib/supabase.js';
import { useSession } from '../../lib/session.jsx';
import FilterStrip from '../../components/hj/FilterStrip.jsx';
import DataGrid from '../../components/hj/DataGrid.jsx';
import Icon from '../../components/hj/Icon.jsx';
import { common, fetchAll, useRows, Loading, n2, h2, money, moneyCell, codeLink } from './kit.jsx';
import { fkey, ProductionDetail } from './detail.jsx';
import { ReportPage, useReportFilter, useForemen, useKit, sec } from './panel.jsx';
import { loadJobToDate, costLines } from './data.js';
import {
  productionSummary, productionMeasure, varianceByJob, parseList, costByCode, MEASURES, measureKind, measureLabel, COST_NOTE,
} from '../../lib/reportCalc.js';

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
 * Expected − Actual by job, full width like HeavyJob: gridlines, a zero line, the y-axis title
 * "Variance (Expected - Actual)" with the measure's unit, job labels at −45° and "Jobs" under the
 * bars. Bars above zero (green) came in under the expected figure, bars below zero (red) went over.
 * unit: 'hours' (default) or 'money'.
 */
export function VarianceChart({ data = [], height = 260, unit = 'hours', measure = 'Labor Hours' }) {
  const [ref, containerWidth] = useWidth();
  if (!data.length) {
    return <p className="muted small hj-chart-empty">Nothing to chart: no cost codes in this range have a budgeted quantity and hours (Setup → Cost Codes).</p>;
  }
  const L = chartLayout(data.length, containerWidth);
  const h = Math.max(260, height);
  const top = 16;
  const bottom = 84;
  const { left, band, barW, width } = L;
  const plotH = h - top - bottom;
  const vals = data.map((d) => d.variance);
  const ticks = axisTicks(Math.min(0, ...vals), Math.max(0, ...vals));
  const lo = Math.min(...ticks);
  const hi = Math.max(...ticks);
  const y = (v) => top + ((hi - v) / (hi - lo || 1)) * plotH;
  const zero = y(0);
  const labelY = h - bottom + 16;
  const fmt = unit === 'money' ? money : n2;
  const unitWord = unit === 'money' ? '$' : 'hours';
  const say = (v) => (unit === 'money' ? money(v) : `${n2(v)} h`);
  return (
    <figure className="hj-chart">
      <figcaption className="hj-chart-title">Expected − Actual by job <span className="muted">({measure.toLowerCase()})</span></figcaption>
      <div className="hj-chart-scroll" ref={ref}>
        <svg
          viewBox={`0 0 ${width} ${h}`} width={L.scrolls ? width : '100%'} height={h}
          preserveAspectRatio="xMinYMid meet" role="img" aria-label={`Expected minus actual ${measure.toLowerCase()} by job`}
        >
          {ticks.map((t) => (
            <g key={t} className="hj-tick">
              <line x1={left} x2={width - L.right} y1={y(t)} y2={y(t)} />
              <text x={left - 6} y={y(t)} dy="0.32em" textAnchor="end">{fmt(t)}</text>
            </g>
          ))}
          <text className="hj-axis-title" transform={`translate(14 ${top + plotH / 2}) rotate(-90)`} textAnchor="middle">{`Variance (Expected - Actual) (${unitWord})`}</text>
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
                  <title>{`${d.job_number} ${d.job_name || ''}: expected ${say(d.expected)}, actual ${say(d.actual)}, ${d.variance >= 0 ? 'under' : 'over'} by ${say(Math.abs(d.variance))}`}</title>
                </rect>
                <text className="hj-bar-label" x={cx} y={labelY} textAnchor="end" transform={`rotate(-45 ${cx} ${labelY})`}>{d.job_number}</text>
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

// Expected / Actual / Variance follow the Analyzing measure: hours 2 decimals, money $.
function measureCols(kind) {
  const fmt = kind === 'money' ? money : h2;
  const cell = (v) => (v == null ? '' : kind === 'money' ? moneyCell(v) : (Number(v) < 0 ? <span className="neg">{h2(v)}</span> : h2(v)));
  const tip = kind === 'money' ? COST_NOTE : undefined;
  return [
    { key: 'm_expected', label: 'Expected', num: true, total: 'sum', fmt, title: tip, render: (r) => (r.m_expected == null ? '' : fmt(r.m_expected)) },
    { key: 'm_actual', label: 'Actual', num: true, total: 'sum', fmt, render: (r) => fmt(r.m_actual) },
    { key: 'm_variance', label: 'Variance', num: true, total: 'sum', fmt, title: 'Expected − Actual', render: (r) => cell(r.m_variance) },
  ];
}

export function productionColumns(kind = 'hours', f = {}) {
  return [
    { key: 'job_number', label: 'Code', band: 'Job' },
    { key: 'job_name', label: 'Description', band: 'Job' },
    { key: 'code', label: 'Code', band: 'Cost Code', render: (r) => codeLink(r.job_number, r.code, r.code, f) },
    { key: 'description', label: 'Description', band: 'Cost Code' },
    { key: 'unit', label: 'Unit' },
    { key: 'budget_qty', label: 'Budgeted Quantity', num: true, render: (r) => n2(r.budget_qty) },
    { key: 'actual_qty', label: 'Actual Quantity', num: true, render: (r) => n2(r.actual_qty) },
    { key: 'completion', label: 'Completion', num: true, render: (r) => pct(r.completion) },
    { key: 'performance', label: 'Performance Factor', num: true, render: (r) => (r.performance == null ? '' : <span className={r.performance < 1 ? 'over' : 'ok'}>{n2(r.performance)}</span>) },
    ...measureCols(kind),
  ];
}
export const PRODUCTION_COLUMNS = productionColumns('hours');

// B4: "12/6/2026 - 12/12/2026".
const mdy = (iso) => { if (!iso) return ''; const [y, m, d] = iso.split('-').map(Number); return `${m}/${d}/${y}`; };
export function stripDates(v = {}) {
  const { from, to } = v.date || {};
  if (!from && !to) return 'Any date';
  return from === to ? mdy(from) : `${mdy(from)} - ${mdy(to)}`;
}
export function stripJobs(v = {}) {
  if (v.jobs === 'custom') {
    const list = (v.jobList || []).length ? v.jobList : (v.job?.job_number ? [v.job] : []);
    if (list.length === 1) return `${list[0].job_number}${list[0].job_name ? ` ${list[0].job_name}` : ''}`;
    if (list.length > 1) return `${list.length} Jobs`;
  }
  if (v.jobs === 'active') return 'Active Jobs';
  if (v.jobs === 'tags' && (v.jobTags || []).length) return 'Jobs By Tag';
  return 'All Jobs';
}

export default function ProductionAnalysis({ title = 'Production Analysis Report' }) {
  const { isOffice } = useSession();
  const foremen = useForemen();
  const [v, setV] = useReportFilter({ preset: 'last7' });
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  // B1: Analyzing. Office starts on Total Cost, everyone else on Labor Hours; ?measure= keeps the
  // choice. The URL is updated in place (a router navigation would reload the report).
  const options = MEASURES.filter(([, , kind]) => isOffice || kind === 'hours');
  const [asked, setAsked] = useState(() => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('measure')));
  const measure = options.some(([k]) => k === asked) ? asked : (isOffice ? 'total_cost' : 'labor_hours');
  const kind = measureKind(measure);
  const pickMeasure = (m) => {
    setAsked(m);
    if (typeof window === 'undefined') return;
    const u = new URL(window.location.href);
    u.searchParams.set('measure', m);
    window.history.replaceState(window.history.state, '', `${u.pathname}${u.search}${u.hash}`);
  };
  const f = useKit(v);
  const cost = kind === 'money';
  const st = useRows(async () => {
    const prod = await fetchAll(() => common(db.from('v_production').select('*'), f, { codeCol: 'code' }).order('work_date'));
    const jobs = [...new Set(prod.map((r) => r.job_number))];
    const [jtd, rangeCost] = await Promise.all([
      loadJobToDate(jobs, { office: cost, equip: measure === 'equipment_hours' }),
      cost ? fetchAll(() => common(costLines(db.from('v_cost_detail')), f, { codeCol: 'cost_code' }).neq('line_type', 'quantity')) : [],
    ]);
    return { prod, ...jtd, range: costByCode(rangeCost) };
  }, [fkey(f), cost, measure === 'equipment_hours']);
  const summary = useMemo(() => productionMeasure(productionSummary(st.rows?.prod, st.rows?.progress), measure, st.rows || {}), [st.rows, measure]);
  const s = search.trim().toLowerCase();
  const shown = s ? summary.filter((r) => [r.job_number, r.job_name, r.code, r.description].some((x) => String(x || '').toLowerCase().includes(s))) : summary;
  const chart = useMemo(() => varianceByJob(shown, { expected: 'm_expected', actual: 'm_actual' }), [shown]);
  const columns = useMemo(() => productionColumns(kind, f), [kind, f.from, f.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const fl = (v.foremenList || []).length ? v.foremenList : (v.foreman ? [v.foreman] : []);
  const more = [
    v.foremen === 'custom' && fl.length && (fl.length === 1 ? fl[0] : `${fl.length} foremen`),
    v.codes === 'custom' && parseList(v.codeText).length && `Cost codes ${parseList(v.codeText).join(', ')}`,
    v.codes === 'tags' && (v.codeTags || []).length && 'Cost code tags',
    v.scope && v.scope !== 'active' && (v.scope === 'approved' ? 'Approved only' : 'All time cards'),
  ].filter(Boolean);

  const strip = (
    <FilterStrip
      className="hj-report-strip no-print"
      cells={[
        { key: 'search', label: 'SEARCH', value: <input className="hj-strip-input" aria-label="Search" placeholder="Search…" value={search} onChange={(e) => setSearch(e.target.value)} /> },
        { key: 'date', label: 'DATE RANGE', value: stripDates(v), icon: 'calendar', onClick: () => setOpen(true) },
        { key: 'jobs', label: 'JOB(S)', value: stripJobs(v), icon: 'user', onClick: () => setOpen(true) },
        { key: 'more', label: 'MORE FILTERS', value: more.length ? more.join(', ') : <span className="hj-strip-placeholder">Foreman, cost type, cost code…</span>, icon: 'setup', onClick: () => setOpen(true) },
      ]}
    />
  );

  return (
    <ReportPage
      title={title} value={v} onApply={setV} open={open} onOpenChange={setOpen} strip={strip} templates={false}
      titleRow={(
        <div className="hj-page-title-row">
          <h1>{title}</h1>
          <label className="hj-analyzing">
            <Icon name="chart" size={14} /> Analyzing:
            <select aria-label="Analyzing" value={measure} onChange={(e) => pickMeasure(e.target.value)}>
              {options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
        </div>
      )}
      sections={[sec.date(), sec.jobs(), sec.foremen(foremen), sec.codes(), sec.scope()]}
    >
      <Loading st={st}>
        <VarianceChart data={chart} unit={kind} measure={measureLabel(measure)} />
        {measure === 'equipment_hours' && <p className="small muted hj-measure-note">Expected equipment hours use job-to-date rates.</p>}
        <DataGrid
          key={measure} variant="hjReport" toolMode="pa" columns={columns} rows={shown} rowKey="id" totalsToggle exportName={`production_analysis_${measure}_${f.from}_${f.to}`}
          pdfTitle={`${title}: ${measureLabel(measure)}`} emptyText="No production for these filters." className="hj-report-grid" rowGroups
          initialSort={{ key: 'm_variance', dir: 'asc' }}
          paging={shown.length > 1000 ? { pageSize: 500, sizes: [100, 500, 1000] } : false}
        />
        <p className="small muted hj-report-foot">
          Expected = actual quantity × budgeted hours per unit. Performance factor = expected ÷ actual labor hours (above 1 is better than budget). Budgets come from Setup → Cost Codes.
          {cost && ` Expected cost: ${COST_NOTE.toLowerCase()}, using each cost code's job-to-date cost per labor hour.`}
        </p>
        <details className="hj-report-more">
          <summary>Detail by day</summary>
          <ProductionDetail f={f} rows={st.rows?.prod || []} st={st} />
        </details>
      </Loading>
    </ReportPage>
  );
}
