import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { phaseGroupsByCode } from '../lib/fieldOps.js';
import { db, must } from '../lib/supabase.js';
import { today, addDays, niceDate } from '../lib/dates.js';
import { useLoad, ErrorNote, JobPicker } from '../components/ui.jsx';
import DataGrid from '../components/hj/DataGrid.jsx';
import Icon from '../components/hj/Icon.jsx';
import { NothingToDisplay, Spinner } from '../components/hj/Feedback.jsx';
import { fetchAll, n2 } from './reports/kit.jsx';
import { axisTicks, useWidth } from './reports/production.jsx';
import { quantitySeries, quantityDetails, dayRange, isWeekend, shiftRange, groupPhases, rememberJob, lastJob, rangeLabel, dayAxisLines } from '../lib/quantities.js';

export const SHOW_OPTIONS = [['percent', 'Quantity Percent Complete'], ['quantity', 'Installed Quantity']];
// Allen green first, then the existing series colors.
export const COLORS = ['#166534', '#1f6fb2', '#e07b00', '#3c9a4c', '#c0392b', '#8e44ad', '#16a085', '#d35400', '#2c3e50', '#b8860b', '#7f8c8d'];
const iso = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null);

/*
 * Line chart: one line per cost code across the days in range, weekends shaded.
 * show 'percent' draws a dashed 100% (budgeted) line.
 */
export function QuantityChart({ series = [], days = [], show = 'percent', height = 320 }) {
  // The measured box is always rendered, so the chart can read its width once data arrives.
  const [boxRef, boxW] = useWidth(960);
  return <div className="qt-chart-box" ref={boxRef}><ChartBody series={series} days={days} show={show} height={height} boxW={boxW} /></div>;
}

function ChartBody({ series, days, show, height, boxW }) {
  if (!series.length || !days.length) {
    return <div className="hj-hatched"><NothingToDisplay>{show === 'percent' ? 'Nothing to chart: no budgeted cost codes with quantities in this range.' : 'Nothing to chart.'}</NothingToDisplay></div>;
  }
  const top = 14; const bottom = 46; const left = 70; const right = 14;
  // Fill the card's width; long ranges keep a 36px day and scroll.
  const step = Math.max(36, (Math.max(boxW, 320) - left - right) / days.length);
  const width = left + right + step * days.length;
  const fluid = width <= boxW + 1;
  const plotH = height - top - bottom;
  const vals = series.flatMap((s) => s.points.map((p) => p.value));
  const ticks = axisTicks(0, Math.max(show === 'percent' ? 100 : 0, ...vals, 1));
  const hi = Math.max(...ticks);
  const x = (i) => left + step / 2 + i * step;
  const y = (v) => top + ((hi - v) / (hi || 1)) * plotH;
  const labelEvery = Math.ceil(days.length / Math.max(4, Math.floor((width - left) / 64)));
  const yTitle = show === 'percent' ? 'Actual Qty / Budgeted Qty' : 'Installed Quantity';
  return (
    <figure className="hj-chart qt-chart">
      <div className="hj-chart-scroll">
        <svg viewBox={`0 0 ${width} ${height}`} width={fluid ? '100%' : width} height={height} preserveAspectRatio="none" role="img" aria-label="Quantities by day">
          <text className="hj-axis-title" transform={`translate(14 ${top + plotH / 2}) rotate(-90)`} textAnchor="middle">{yTitle}</text>
          {days.map((d, i) => (isWeekend(d) ? <rect key={`w${d}`} className="qt-weekend" data-weekend={d} x={x(i) - step / 2} y={top} width={step} height={plotH} /> : null))}
          {ticks.map((t) => (
            <g key={t} className="hj-tick">
              <line x1={left} x2={width - right} y1={y(t)} y2={y(t)} />
              <text x={left - 6} y={y(t)} dy="0.32em" textAnchor="end">{show === 'percent' ? `${n2(t)}%` : n2(t)}</text>
            </g>
          ))}
          {show === 'percent' && <line className="qt-line qt-budget" x1={left} x2={width - right} y1={y(100)} y2={y(100)} />}
          {series.map((s, si) => (
            <polyline key={s.code} className="qt-line" data-code={s.code} stroke={COLORS[si % COLORS.length]}
              points={s.points.map((p, i) => `${x(i)},${y(p.value)}`).join(' ')}>
              <title>{`${s.code} ${s.description}`}</title>
            </polyline>
          ))}
          {days.map((d, i) => {
            if (i % labelEvery !== 0) return null;
            const [wd, date] = dayAxisLines(d);
            return (
              <text key={`l${d}`} className="hj-bar-label qt-day" x={x(i)} y={height - bottom + 16} textAnchor="middle">
                <tspan x={x(i)}>{wd}</tspan><tspan x={x(i)} dy="1.2em">{date}</tspan>
              </text>
            );
          })}
        </svg>
      </div>
    </figure>
  );
}

// Series list beside the chart: search, Select All / Deselect All, one checkbox per cost code.
export function SeriesPicker({ series, hidden, setHidden }) {
  const [q, setQ] = useState('');
  const s = q.trim().toLowerCase();
  const shown = s ? series.filter((x) => `${x.code} ${x.description}`.toLowerCase().includes(s)) : series;
  return (
    <aside className="qt-series" aria-label="Series">
      <input type="search" aria-label="Search series" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="actions qt-select-links">
        <button type="button" className="hj-link-btn" onClick={() => setHidden(new Set([...hidden].filter((c) => !shown.some((x) => x.code === c))))}>Select All</button>
        <button type="button" className="hj-link-btn" onClick={() => setHidden(new Set([...hidden, ...shown.map((x) => x.code)]))}>Deselect All</button>
      </div>
      <ul>
        {shown.map((x) => {
          const i = series.indexOf(x);
          return (
            <li key={x.code}>
              <label>
                <input type="checkbox" checked={!hidden.has(x.code)} onChange={() => { const n = new Set(hidden); if (n.has(x.code)) n.delete(x.code); else n.add(x.code); setHidden(n); }} />
                <i style={{ background: COLORS[i % COLORS.length] }} aria-hidden="true" /><span className="qt-series-label" title={`${x.code} ${x.description || ''}`}>{x.code} <span className="muted">{x.description}</span></span>
              </label>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}

const pct = (v) => (v == null ? '' : `${n2(v)}%`);
export const DETAIL_COLUMNS = [
  { key: 'code', label: 'Cost Code' },
  { key: 'description', label: 'Description' },
  { key: 'unit', label: 'Unit' },
  { key: 'budget_qty', label: 'Budgeted Quantity', num: true, render: (r) => n2(r.budget_qty) },
  { key: 'qty_to_date', label: 'To-Date Quantity', num: true, render: (r) => n2(r.qty_to_date) },
  { key: 'remaining', label: 'Remaining Quantity', num: true, render: (r) => n2(r.remaining) },
  { key: 'pct', label: '% Complete', num: true, render: (r) => pct(r.pct) },
];

export const GROUP_OPTIONS = [['none', 'No grouping'], ['prefix', 'Cost code prefix'], ['unit', 'Unit (category)'], ['tag', 'Transaction tag'], ['phase_group', 'Phase group (Setup)']];
export const PREFIX_OPTIONS = [['1', 'First 1 character'], ['2', 'First 2 characters'], ['3', 'First 3 characters'], ['4', 'First 4 characters'], ['segment', 'Up to the first . or -']];
const hpct = (v) => (v == null ? '' : `${n2(v)}%`);
export const GROUP_COLUMNS = [
  { key: 'label', label: 'Group' },
  { key: 'count', label: 'Cost Codes', num: true },
  { key: 'codes', label: 'Codes', render: (r) => <span className="qt-group-codes">{r.codes.join(', ')}</span>, get: (r) => r.codes.join(' ') },
  { key: 'unit', label: 'Unit' },
  { key: 'budget_qty', label: 'Budgeted Quantity', num: true, render: (r) => n2(r.budget_qty) },
  { key: 'qty_to_date', label: 'To-Date Quantity', num: true, render: (r) => n2(r.qty_to_date) },
  { key: 'pct', label: '% Complete', num: true, render: (r) => pct(r.pct) },
  { key: 'budget_hours', label: 'Budgeted Hours', num: true, render: (r) => n2(r.budget_hours) },
  { key: 'hours_to_date', label: 'To-Date Hours', num: true, render: (r) => n2(r.hours_to_date) },
  { key: 'hours_pct', label: '% Hours Used', num: true, render: (r) => hpct(r.hours_pct) },
];

// Phase group names per cost code on one job (Setup → Phase Groups).
async function loadPhaseGroups(jobNo, codes) {
  const [groups, pats] = await Promise.all([
    db.from('phase_group').select('id,name,job_number,sort').then(must),
    db.from('phase_group_code').select('group_id,code_pattern').then(must),
  ]);
  return phaseGroupsByCode(codes, groups || [], pats || [], jobNo);
}

// Tag names per cost code on one job (cost_code → cost_code_tag → tag).
async function loadCodeTags(jobNo) {
  const codes = must(await db.from('cost_code').select('id,code').eq('job_number', jobNo).limit(5000));
  if (!codes.length) return {};
  const links = must(await db.from('cost_code_tag').select('cost_code_id,tag_id').in('cost_code_id', codes.map((c) => c.id)));
  if (!links.length) return {};
  const tags = must(await db.from('tag').select('id,name').in('id', [...new Set(links.map((l) => l.tag_id))]));
  const tagName = new Map(tags.map((t) => [t.id, t.name]));
  const codeOf = new Map(codes.map((c) => [c.id, c.code]));
  const out = {};
  for (const l of links) {
    const code = codeOf.get(l.cost_code_id);
    const name = tagName.get(l.tag_id);
    if (code && name) (out[code] ||= []).push(name);
  }
  return out;
}

// Quantities → Progress and Planning.
export default function Quantities() {
  const [params, setParams] = useSearchParams();
  const now = today();
  // Applied filter (job and cost code) lives in the URL; the bar edits a draft until Apply Filter.
  const jobNo = params.get('job') || '';
  const code = params.get('code') || '';
  const [draftJob, setDraftJob] = useState(jobNo ? { job_number: jobNo, job_name: '' } : null);
  const [draftCode, setDraftCode] = useState(code);
  const [range, setRange] = useState(() => ({ from: iso(params.get('from')) || addDays(now, -13), to: iso(params.get('to')) || now }));
  const [show, setShow] = useState('percent');
  const [cumulative, setCumulative] = useState(true);
  const [sub, setSub] = useState('chart');
  const [hidden, setHidden] = useState(() => new Set());
  const [groupBy, setGroupBy] = useState('none');
  const [prefixLen, setPrefixLen] = useState('1');

  // No job in the link: start on the last job this user opened, or the newest job with cards, and apply it.
  useEffect(() => {
    if (jobNo) { rememberJob(jobNo); if (draftJob?.job_number !== jobNo) setDraftJob({ job_number: jobNo, job_name: '' }); return undefined; }
    let live = true;
    (async () => {
      let pick = lastJob();
      if (!pick) {
        const { data } = await db.from('time_card').select('job_number').order('work_date', { ascending: false }).limit(1);
        pick = data?.[0]?.job_number || '';
      }
      if (live && pick) setParams({ job: pick }, { replace: true });
    })().catch(() => {});
    return () => { live = false; };
  }, [jobNo]); // eslint-disable-line react-hooks/exhaustive-deps

  const progress = useLoad(async () => (jobNo ? fetchAll(() => db.from('v_cost_code_progress').select('*').eq('job_number', jobNo).order('code')) : []), [jobNo]);
  const draftCodes = useLoad(async () => (draftJob ? must(await db.from('v_cost_code_progress').select('code,description').eq('job_number', draftJob.job_number).order('code')) : []), [draftJob?.job_number]);
  const prod = useLoad(async () => (jobNo ? fetchAll(() => db.from('v_production').select('code,description,unit,work_date,quantity')
    .eq('job_number', jobNo).lte('work_date', range.to).neq('status', 'rejected').order('work_date')) : []), [jobNo, range.to]);

  const codes = code ? [code] : undefined;
  const days = useMemo(() => dayRange(range.from, range.to), [range]);
  const series = useMemo(() => quantitySeries(prod.data || [], progress.data || [], { from: range.from, to: range.to, show, cumulative, codes }), [prod.data, progress.data, range, show, cumulative, code]); // eslint-disable-line react-hooks/exhaustive-deps
  const visible = series.filter((x) => !hidden.has(x.code));
  const details = useMemo(() => quantityDetails(progress.data || [], codes), [progress.data, code]); // eslint-disable-line react-hooks/exhaustive-deps
  const codeTags = useLoad(async () => {
    if (!jobNo) return {};
    if (groupBy === 'tag') return loadCodeTags(jobNo);
    if (groupBy === 'phase_group') return loadPhaseGroups(jobNo, details.map((d) => d.code));
    return {};
  }, [jobNo, groupBy, details.length]);
  const groups = useMemo(() => groupPhases(details, groupBy, { prefixLen, tagsByCode: codeTags.data || {} }), [details, groupBy, prefixLen, codeTags.data]);

  const apply = () => {
    const next = {};
    if (draftJob) next.job = draftJob.job_number;
    if (draftJob && draftCode) next.code = draftCode;
    setHidden(new Set());
    setParams(next);
  };
  const move = (dir) => setRange(shiftRange(range.from, range.to, dir));
  const [editRange, setEditRange] = useState(false);
  const rangeRef = useRef();
  useEffect(() => {
    if (!editRange) return undefined;
    const close = (e) => { if (rangeRef.current && !rangeRef.current.contains(e.target)) setEditRange(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [editRange]);

  return (
    <div className="page">
      <div className="hj-tabs qt-title-tabs" role="tablist" aria-label="Quantities">
        <button role="tab" aria-selected="true" className="on">Progress and Planning</button>
      </div>
      <div className="qt-bar" role="group" aria-label="Quantity filters">
        <label className="grow"><span><Icon name="cone" size={12} /> Job</span>
          <JobPicker value={draftJob} onChange={(j) => { setDraftJob(j); setDraftCode(''); }} placeholder="Select job" />
        </label>
        <label><span><Icon name="dollar" size={12} /> Cost Codes</span>
          <select aria-label="Cost codes" value={draftCode} onChange={(e) => setDraftCode(e.target.value)} disabled={!draftJob}>
            <option value="">All Cost Codes</option>
            {(draftCodes.data || []).map((c) => <option key={c.code} value={c.code}>{c.code} {c.description || ''}</option>)}
          </select>
        </label>
        <button type="button" className="btn hj-btn outline" onClick={apply} disabled={!draftJob}>Apply Filter</button>
      </div>

      {!jobNo ? (
        <section className="panel"><div className="hj-hatched"><NothingToDisplay>Select a job and Apply Filter to see its quantities.</NothingToDisplay></div></section>
      ) : (
        <section className="panel stack">
          <div className="qt-range">
            <div className="qt-range-center" ref={rangeRef}>
              <span className="qt-range-title">Date Range</span>
              <button type="button" className="qt-arrow" aria-label="Earlier dates" onClick={() => move(-1)}>◀</button>
              <button type="button" className="qt-range-label" aria-expanded={editRange} title="Change dates" onClick={() => setEditRange(!editRange)}>{rangeLabel(range.from, range.to)}</button>
              <button type="button" className="qt-arrow" aria-label="Later dates" onClick={() => move(1)}>▶</button>
              {editRange && (
                <div className="qt-range-pop" role="dialog" aria-label="Date range">
                  <label>From <input type="date" value={range.from} max={range.to} onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })} /></label>
                  <label>To <input type="date" value={range.to} min={range.from} onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })} /></label>
                  <button type="button" className="btn small" onClick={() => setEditRange(false)}>Done</button>
                </div>
              )}
            </div>
            <div className="qt-range-opts">
              <label>Show:
                <select aria-label="Show" value={show} onChange={(e) => setShow(e.target.value)}>
                  {SHOW_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </label>
              <label className="check"><input type="checkbox" checked={cumulative} onChange={(e) => setCumulative(e.target.checked)} /> Cumulative</label>
            </div>
          </div>
          <div className="hj-tabs" role="tablist" aria-label="Chart or details">
            <button role="tab" aria-selected={sub === 'chart'} className={sub === 'chart' ? 'on' : ''} onClick={() => setSub('chart')}>Chart</button>
            <button role="tab" aria-selected={sub === 'details'} className={sub === 'details' ? 'on' : ''} onClick={() => setSub('details')}>Details</button>
          </div>
          <ErrorNote error={progress.error || prod.error || draftCodes.error || codeTags.error} />
          {(progress.loading || prod.loading) ? <Spinner /> : sub === 'chart' ? (
            <>
              <div className="qt-layout">
                <QuantityChart series={visible} days={days} show={show} />
                {series.length > 0 && <SeriesPicker series={series} hidden={hidden} setHidden={setHidden} />}
              </div>
              <p className="small muted">{niceDate(range.from)} – {niceDate(range.to)}. {cumulative ? 'Cumulative from the start of the job.' : 'Each day on its own.'} Quantities come from time cards that are not rejected; budgets from Setup → Cost Codes. Weekends are shaded.</p>
            </>
          ) : (
            <>
              <div className="qt-group-bar" role="group" aria-label="Phase grouping">
                <label>Group phases by
                  <select aria-label="Group phases by" value={groupBy} onChange={(e) => setGroupBy(e.target.value)}>
                    {GROUP_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                </label>
                {groupBy === 'prefix' && (
                  <label>Prefix
                    <select aria-label="Prefix" value={prefixLen} onChange={(e) => setPrefixLen(e.target.value)}>
                      {PREFIX_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select>
                  </label>
                )}
                {groupBy === 'tag' && <span className="small muted">Tags come from Setup → Cost Codes. A code with two tags is counted in both groups.</span>}
              </div>
              {groups ? (
                codeTags.loading && groupBy === 'tag' ? <Spinner /> : (
                  <DataGrid
                    columns={GROUP_COLUMNS} rows={groups} rowKey="key"
                    exportName={`quantities_${jobNo}_by_${groupBy}`} emptyText="Nothing to display" className="qt-groups" clearFilters={false} rightTools
                  />
                )
              ) : (
                <DataGrid
                  columns={DETAIL_COLUMNS} rows={details} rowKey="code" initialSort={{ key: 'code', dir: 'asc' }}
                  exportName={`quantities_${jobNo}`} emptyText="Nothing to display" className="qt-details" clearFilters={false} rightTools
                />
              )}
              {groups && <p className="small muted">Quantities only add up within one unit, so groups with mixed units show hours only. Grouping is a view: nothing is saved.</p>}
            </>
          )}
        </section>
      )}
    </div>
  );
}
