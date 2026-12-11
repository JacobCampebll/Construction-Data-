// End-Of-Job Review (B9–B16): one job, estimate against actual by cost type and by cost code.
import { useMemo, useRef, useState } from 'react';
import { db, must } from '../../lib/supabase.js';
import { useSession } from '../../lib/session.jsx';
import { niceDate } from '../../lib/dates.js';
import { toCsv, download } from '../../lib/csv.js';
import DataGrid from '../../components/hj/DataGrid.jsx';
import Icon from '../../components/hj/Icon.jsx';
import { loadAllJobs } from '../../components/hj/SelectJobModal.jsx';
import { jobHeading } from '../../lib/jobsData.js';
import { fetchAll, useRows, GroupTable, CsvButton, Loading, ResultTable, n2, h2, money, sum, rate } from './kit.jsx';
import { useWidth, axisTicks } from './production.jsx';
import {
  parseList, costByCode, eojActuals, eojEstimates, eojTotals, unmatchedActivities, EOJ_TYPES, round, COST_NOTE,
} from '../../lib/reportCalc.js';

export const ESTIMATE_SOURCES = [['setup', 'Setup budgets'], ['mmr', 'Latest Monday Morning Report']];

// "(\$ 18,802.88)": negatives in parentheses, red (B11).
export function paren(v, kind = 'money') {
  const n = Number(v) || 0;
  const t = kind === 'money' ? money(Math.abs(n)).replace('$', '$ ') : `${h2(Math.abs(n))} h`;
  return n < 0 ? <span className="neg">({t})</span> : t;
}

async function loadEoj(job, office) {
  const [progress, phases, mmr, cards, signs, prod, costs, mats, jobs] = await Promise.all([
    db.from('v_cost_code_progress').select('*').eq('job_number', job).order('code').then(must),
    db.from('v_phase_budget').select('*').eq('job_number', job).order('phase').then(must),
    db.from('v_mmr_jobs').select('*').eq('job_number', job).maybeSingle().then(must),
    fetchAll(() => db.from('v_card_summary').select('id,work_date,status,labor_hours,equipment_hours,signoffs_no').eq('job_number', job).order('work_date')),
    fetchAll(() => db.from('v_signoff_detail').select('answer').eq('job_number', job).eq('answer', 'no')),
    fetchAll(() => db.from('v_production').select('code,quantity,labor_hours,equipment_hours,status').eq('job_number', job).neq('status', 'rejected')),
    // Office only: every cost line on the job (the view returns nothing to anyone else).
    office ? fetchAll(() => db.from('v_cost_detail').select('cost_code,line_type,cost,hours,source_id,status').eq('job_number', job).neq('status', 'rejected').neq('line_type', 'quantity')) : [],
    office ? fetchAll(() => db.from('v_material_detail').select('id,cost_type,status').eq('job_number', job)) : [],
    loadAllJobs().catch(() => []),
  ]);
  return { progress: progress || [], phases: phases || [], mmr, cards, signs, prod, costs, mats, jobName: (jobs.find((j) => j.job_number === job) || {}).job_name };
}

/*
 * B12: Cost Comparison, grouped bars by cost type. Estimated bars --action, Actual bars
 * --primary-dark; legend under the chart; ☰ menu: Download PNG, Download CSV, Print chart.
 */
export function CostComparisonChart({ rows = [], unit = 'money', name = 'cost_comparison' }) {
  const [ref, containerWidth] = useWidth();
  const [menu, setMenu] = useState(false);
  const svgRef = useRef();
  const h = 280;
  const top = 16;
  const bottom = 44;
  const left = 84;
  const right = 16;
  const width = Math.max(containerWidth, left + rows.length * 90 + right);
  const band = rows.length ? (width - left - right) / rows.length : 0;
  const barW = Math.min(40, band * 0.32);
  const plotH = h - top - bottom;
  const ticks = axisTicks(0, Math.max(1, ...rows.flatMap((r) => [r.estimated, r.actual])));
  const hi = Math.max(...ticks);
  const y = (v) => top + ((hi - Math.max(0, v)) / (hi || 1)) * plotH;
  const fmt = unit === 'money' ? money : n2;
  const title = unit === 'money' ? 'Total Cost' : 'Total Hours';
  function csv() {
    setMenu(false);
    download(`${name}.csv`, toCsv(rows, [{ label: 'Cost Type', get: (r) => r.type }, { label: 'Estimated', get: (r) => r.estimated }, { label: 'Actual', get: (r) => r.actual }]));
  }
  function png() {
    setMenu(false);
    const svg = svgRef.current;
    if (!svg || typeof XMLSerializer === 'undefined') return;
    const src = new XMLSerializer().serializeToString(svg);
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = width * 2; c.height = h * 2;
      const g = c.getContext('2d');
      if (!g) return;
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.scale(2, 2); g.drawImage(img, 0, 0, width, h);
      const a = document.createElement('a'); a.href = c.toDataURL('image/png'); a.download = `${name}.png`; a.click();
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(src)}`;
  }
  function print() { setMenu(false); window.print(); }
  return (
    <figure className="hj-chart hj-eoj-chart">
      <figcaption className="hj-chart-title">
        Cost Comparison
        <span className="hj-menu-wrap no-print">
          <button type="button" className="hj-icon-btn" aria-label="Chart menu" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((x) => !x)}><Icon name="menu" size={13} /></button>
          {menu && (
            <span className="hj-menu right" role="menu">
              <button type="button" role="menuitem" onClick={png}>Download PNG</button>
              <button type="button" role="menuitem" onClick={csv}>Download CSV</button>
              <button type="button" role="menuitem" onClick={print}>Print chart</button>
            </span>
          )}
        </span>
      </figcaption>
      <div className="hj-chart-scroll" ref={ref}>
        <svg ref={svgRef} xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${width} ${h}`} width="100%" height={h} role="img" aria-label={`Estimated and actual ${title.toLowerCase()} by cost type`}>
          {ticks.map((t) => (
            <g key={t} className="hj-tick">
              <line x1={left} x2={width - right} y1={y(t)} y2={y(t)} />
              <text x={left - 6} y={y(t)} dy="0.32em" textAnchor="end">{fmt(t)}</text>
            </g>
          ))}
          <text className="hj-axis-title" transform={`translate(14 ${top + plotH / 2}) rotate(-90)`} textAnchor="middle">{title}</text>
          {rows.map((r, i) => {
            const cx = left + i * band + band / 2;
            return (
              <g key={r.type}>
                <rect className="hj-bar est" x={cx - barW - 2} width={barW} y={y(r.estimated)} height={Math.max(r.estimated > 0 ? 1 : 0, y(0) - y(r.estimated))}>
                  <title>{`${r.type}: estimated ${fmt(r.estimated)}`}</title>
                </rect>
                <rect className="hj-bar act" x={cx + 2} width={barW} y={y(r.actual)} height={Math.max(r.actual > 0 ? 1 : 0, y(0) - y(r.actual))}>
                  <title>{`${r.type}: actual ${fmt(r.actual)}`}</title>
                </rect>
                <text className="hj-bar-label" x={cx} y={h - bottom + 16} textAnchor="middle">{r.type}</text>
              </g>
            );
          })}
          <line className="hj-zero" x1={left} x2={width - right} y1={y(0)} y2={y(0)} />
        </svg>
      </div>
      <div className="hj-legend" aria-label="Legend">
        <span><i className="hj-swatch est" />Estimated</span>
        <span><i className="hj-swatch act" />Actual</span>
      </div>
    </figure>
  );
}

export function EndOfJob({ f, codes = [], estimates = 'setup' }) {
  const { isOffice } = useSession();
  const job = f.job?.job_number;
  const st = useRows(async () => (job ? loadEoj(job, isOffice) : null), [job, isOffice]);
  const raw = st.rows;
  // Cost Codes: Custom / By Tags keep codes starting with any of the entries.
  const want = (Array.isArray(codes) ? codes : parseList(codes)).map((c) => String(c).toLowerCase());
  const keep = (code) => !want.length || want.some((w) => String(code || '').toLowerCase().startsWith(w));
  const d = useMemo(() => (raw ? {
    ...raw,
    progress: raw.progress.filter((p) => keep(p.code)),
    costs: raw.costs.filter((c) => keep(c.cost_code)),
    prod: raw.prod.filter((p) => keep(p.code)),
  } : null), [raw, want.join()]); // eslint-disable-line react-hooks/exhaustive-deps

  const calc = useMemo(() => {
    if (!d) return null;
    const matTypes = new Map(d.mats.map((m) => [m.id, m.cost_type]));
    const byCode = costByCode(d.costs, (r) => String(r.cost_code ?? ''));
    const hoursByCode = new Map();
    for (const p of d.prod) {
      const x = hoursByCode.get(String(p.code)) || { labor: 0, equipment: 0 };
      x.labor += Number(p.labor_hours) || 0;
      x.equipment += Number(p.equipment_hours) || 0;
      hoursByCode.set(String(p.code), x);
    }
    const jtd = { labor: sum(d.costs.filter((c) => c.line_type === 'labor'), 'cost'), equipment: sum(d.costs.filter((c) => c.line_type === 'equipment'), 'cost'), laborHours: sum(d.costs.filter((c) => c.line_type === 'labor'), 'hours') };
    const perHour = jtd.laborHours > 0 ? (jtd.labor + jtd.equipment) / jtd.laborHours : 0;
    let types;
    let totals;
    if (isOffice) {
      types = EOJ_TYPES;
      totals = eojTotals(eojEstimates({ source: estimates, progress: d.progress, phases: d.phases, jtd }), eojActuals(d.costs, matTypes));
    } else {
      // Hours, without the office's dollars: labor against budget hours; no equipment budget is stored.
      types = ['Labor', 'Equipment'];
      totals = eojTotals(
        { Labor: sum(d.progress, 'budget_hours'), Equipment: 0 },
        { Labor: sum(d.prod, 'labor_hours'), Equipment: sum(d.prod, 'equipment_hours') },
        types,
      );
    }
    const codeRows = d.progress.map((p) => {
      const c = byCode.get(String(p.code));
      const hrs = hoursByCode.get(String(p.code)) || { labor: 0, equipment: 0 };
      const estimated = isOffice ? (estimates === 'setup' ? round((Number(p.budget_hours) || 0) * perHour, 2) : null) : (p.budget_hours == null ? null : Number(p.budget_hours));
      const actual = isOffice ? round(c?.total || 0, 2) : round(Number(p.hours_to_date) || 0, 2);
      return {
        ...p, id: p.code, estimated, actual, variance: estimated == null ? null : round(estimated - actual, 2),
        split: c || { labor: 0, equipment: 0, material: 0, sub: 0, total: 0 }, labor_hours: round(hrs.labor, 2), equipment_hours: round(hrs.equipment, 2),
      };
    });
    const actualByCode = new Map([...byCode.entries()].map(([k, x]) => [k, { cost: x.total, hours: hoursByCode.get(k)?.labor || 0 }]));
    for (const [k, x] of hoursByCode) if (!actualByCode.has(k)) actualByCode.set(k, { cost: 0, hours: x.labor });
    return { types, totals, codeRows, unmatched: unmatchedActivities(d.phases, d.progress, actualByCode) };
  }, [d, isOffice, estimates]);

  if (!job) return <p className="hj-required-note">Job is required. Pick one under JOB in the report filters.</p>;
  const kind = isOffice ? 'money' : 'hours';
  const word = isOffice ? 'COST' : 'HOURS';
  const fmt = isOffice ? money : h2;
  const negCell = (v) => (v == null ? '' : Number(v) < 0 ? <span className="neg">{fmt(v)}</span> : fmt(v));
  const live = d ? d.cards.filter((c) => c.status !== 'rejected') : [];
  const total = calc?.totals.find((r) => r.total);
  const name = `end_of_job_${job}`;
  const jobName = f.job.job_name || raw?.jobName || raw?.mmr?.job_name || '';

  const totalCols = [
    { key: 'type', label: 'Cost Type', render: (r) => (r.total ? <b>{r.type}</b> : r.type) },
    { key: 'estimated', label: 'Estimated', num: true, band: 'Totals', render: (r) => fmt(r.estimated) },
    { key: 'actual', label: 'Actual', num: true, band: 'Totals', render: (r) => fmt(r.actual) },
    { key: 'variance', label: 'Variance', num: true, band: 'Totals', render: (r) => negCell(r.variance) },
  ];
  const codeCols = [
    { key: 'code', label: 'Code' }, { key: 'description', label: 'Description' }, { key: 'unit', label: 'Unit' },
    { key: 'budget_qty', label: 'Budget Qty', num: true }, { key: 'qty_to_date', label: 'Actual Qty', num: true },
    { key: 'pct_complete', label: '% Complete', num: true, kind: 'pct' },
    { key: 'estimated', label: isOffice ? 'Estimated $' : 'Estimated Hours', num: true, total: 'sum', title: isOffice ? COST_NOTE : 'Budget labor hours', ...(isOffice ? { kind: 'money' } : {}) },
    { key: 'actual', label: isOffice ? 'Actual $' : 'Actual Hours', num: true, total: 'sum', ...(isOffice ? { kind: 'money' } : {}) },
    { key: 'variance', label: isOffice ? 'Variance $' : 'Hours Variance', num: true, total: 'sum', show: (r) => negCell(r.variance), csv: (r) => r.variance },
  ];
  // The ▸ detail under a cost code: cost by type, then budget against actual hours (the old table).
  const codeDetail = (r) => (
    <div className="hj-row-detail-body">
      {isOffice && (
        <table className="data small">
          <thead><tr><th>Labor</th><th>Equipment</th><th>Material</th><th>Subs</th><th>Total</th></tr></thead>
          <tbody><tr>{['labor', 'equipment', 'material', 'sub', 'total'].map((k) => <td key={k} className="num">{money(r.split[k])}</td>)}</tr></tbody>
        </table>
      )}
      <table className="data small">
        <thead><tr><th>Budget hrs</th><th>Actual hrs</th><th>Hrs over (+) / under (−)</th><th>Equipment hrs</th><th>Budget units / hr</th><th>Actual units / hr</th><th>Last day</th></tr></thead>
        <tbody>
          <tr>
            <td className="num">{n2(r.budget_hours)}</td>
            <td className="num">{n2(r.hours_to_date)}</td>
            <td className="num">{r.budget_hours ? <span className={Number(r.hours_to_date) > Number(r.budget_hours) ? 'over' : 'ok'}>{n2(Number(r.hours_to_date) - Number(r.budget_hours))}</span> : ''}</td>
            <td className="num">{n2(r.equipment_hours)}</td>
            <td className="num">{n2(rate(r.budget_qty, r.budget_hours))}</td>
            <td className="num">{n2(rate(r.qty_to_date, r.hours_to_date))}</td>
            <td>{niceDate(r.last_date)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
  const unmatchedCols = [
    { key: 'source', label: 'Source' }, { key: 'code', label: 'Code/Phase' }, { key: 'description', label: 'Description' },
    { key: 'budget', label: 'Budget', num: true, show: (r) => (r.budget == null ? '' : `${n2(r.budget)}${r.unit && r.unit !== '$' ? ` ${r.unit}` : ''}`), csv: (r) => r.budget },
    { key: 'actual', label: 'Actual', num: true, show: (r) => (r.actual == null ? '' : r.money ? money(r.actual) : `${n2(r.actual)}${r.unit && r.unit !== '$' && r.source === 'MMR phase' ? ` ${r.unit}` : ' h'}`), csv: (r) => r.actual },
  ];
  const phaseCols = [
    { key: 'phase', label: 'Phase' }, { key: 'unit', label: 'Unit' },
    { key: 'budget', label: 'Budget', num: true }, { key: 'used', label: 'Used', num: true }, { key: 'remain', label: 'Remaining', num: true },
    { key: 'pct', label: '% used', num: true, get: (r) => (Number(r.budget) ? Number(((100 * Number(r.used)) / Number(r.budget)).toFixed(1)) : null),
      show: (r) => (Number(r.budget) ? <span className={Number(r.used) > Number(r.budget) ? 'over' : ''}>{n2((100 * Number(r.used)) / Number(r.budget))}%</span> : '') },
  ];
  const over = d ? d.progress.filter((p) => p.budget_hours && p.hours_to_date > p.budget_hours) : [];
  return (
    <Loading st={st}>
      {d && calc && (
        <div className="stack hj-eoj">
          <h2 className="hj-eoj-title">{jobHeading(job, String(jobName).toUpperCase())}</h2>
          <section className="hj-card hj-eoj-estimates" aria-label="Estimates">
            <h3>Estimates</h3>
            <table className="data small">
              <thead><tr><th>Code</th><th>Name</th></tr></thead>
              <tbody>
                <tr className={estimates === 'setup' ? 'on' : ''}><td>{job}</td><td>Setup cost-code budgets ({d.progress.filter((p) => p.has_budget !== false).length} codes){estimates === 'setup' ? ' · used' : ''}</td></tr>
                {d.mmr && <tr className={estimates === 'mmr' ? 'on' : ''}><td>MMR</td><td>Monday Morning Report of {niceDate(d.mmr.report_date)}{estimates === 'mmr' ? ' · used' : ''}</td></tr>}
              </tbody>
            </table>
            {estimates === 'mmr' && !d.mmr && <p className="small muted">This job is not on the Monday Morning Report, so the estimates are $0.</p>}
          </section>
          <div className="hj-eoj-bar" role="group" aria-label="Summary">
            <div><span>ESTIMATED {word}</span><b>{paren(total.estimated, kind)}</b></div>
            <div><span>ACTUAL {word}</span><b>{paren(total.actual, kind)}</b></div>
            <div><span>VARIANCE</span><b>{paren(total.variance, kind)}</b></div>
          </div>
          <CostComparisonChart rows={calc.totals.filter((r) => !r.total)} unit={kind} name={`${name}_cost_comparison`} />
          <DataGrid columns={totalCols} rows={calc.totals} rowKey="id" hideToolbar filterRow={false} className="hj-report-grid hj-eoj-totals"
            rowClassName={(r) => (r.total ? 'hj-total-row' : '')} />
          {isOffice && <p className="small muted">{estimates === 'setup' ? `Estimates: ${COST_NOTE.toLowerCase()}. Labor and equipment use the job's cost per labor hour to date; materials, supplies, subs and other costs have no budget.` : 'Estimates: the latest Monday Morning Report phases kept in dollars, by phase name.'}</p>}
          <h3 className="hj-eoj-h">By Cost Code</h3>
          <ResultTable rows={calc.codeRows} columns={codeCols} rowDetail={codeDetail} initialSort={{ key: 'code', dir: 'asc' }} title={`End-Of-Job Review ${job}: by cost code`}
            name={`${name}_by_cost_code`} empty="No cost codes with budgets or time on this job yet." />
          <h3 className="hj-eoj-h">Activities Without Matching Cost Codes</h3>
          <ResultTable rows={calc.unmatched} columns={unmatchedCols} title={`End-Of-Job Review ${job}: activities without matching cost codes`}
            name={`${name}_unmatched`} empty="Every MMR phase matches a cost code, and every cost code with time has a budget." />
          <details className="hj-report-more">
            <summary>Hours, sign-offs &amp; MMR phases</summary>
            {d.mmr && <p className="small muted">{d.mmr.job_name} · {d.mmr.customer} · Superintendent {d.mmr.superintendent}{d.mmr.pm ? ` · PM ${d.mmr.pm}` : ''}{d.mmr.completion_date ? ` · Completion ${niceDate(d.mmr.completion_date)}` : ''} · MMR of {niceDate(d.mmr.report_date)}</p>}
            <p className="small muted hj-report-facts">
              {[`${new Set(live.map((c) => c.work_date)).size} days worked`,
                live.length ? `${niceDate(live[0].work_date)} – ${niceDate(live[live.length - 1].work_date)}` : null,
                `${n2(sum(live, 'labor_hours'))} labor hrs`, `${n2(sum(live, 'equipment_hours'))} equipment hrs`,
                `${over.length} cost codes over budget hours`, `${d.cards.length - live.length} rejected cards`, `${d.signs.length} "No" sign-offs`,
                `${live.filter((c) => !['approved', 'sent_to_payroll'].includes(c.status)).length} not yet approved`,
              ].filter(Boolean).join(' · ')}
            </p>
            <div className="row-between"><h3>MMR phases</h3><CsvButton name={`${name}_mmr_phases`} rows={d.phases} columns={phaseCols} /></div>
            <p className="small muted">From the latest Monday Morning Report for this job.</p>
            <GroupTable rows={d.phases} columns={phaseCols} empty="This job is not on the MMR." />
          </details>
        </div>
      )}
    </Loading>
  );
}
