import { useWidth } from '../reports/production.jsx';
import { isWeekend, dayAxisLines, labelEvery, scaleTicks, mdy, SHOW_MODES } from '../../lib/quantities.js';

// Allen green first, then the existing series colors.
export const COLORS = ['#166534', '#1f6fb2', '#e07b00', '#3c9a4c', '#c0392b', '#8e44ad', '#16a085', '#d35400', '#2c3e50', '#b8860b', '#7f8c8d'];

const LEFT = 70; const RIGHT = 14; const TOP = 12; const AXIS = 40;
const fmtTick = (t, pct) => (pct ? `${t.toFixed(1)}%` : Number(t.toFixed(3)).toLocaleString('en-US'));
const fmtVal = (v, pct) => (pct ? `${v.toFixed(1)}%` : Number(v.toFixed(3)).toLocaleString('en-US'));

// Shared x geometry: fills the box, long ranges keep a 36px day and scroll.
function xScale(days, boxW) {
  const step = Math.max(36, (Math.max(boxW, 320) - LEFT - RIGHT) / Math.max(days.length, 1));
  const width = LEFT + RIGHT + step * days.length;
  return { step, width, fluid: width <= boxW + 1, x: (i) => LEFT + step / 2 + i * step };
}

function Weekends({ days, g, top, h }) {
  return days.map((d, i) => (isWeekend(d) ? <rect key={`w${d}`} className="qt-weekend" data-weekend={d} x={g.x(i) - g.step / 2} y={top} width={g.step} height={h} /> : null));
}

function DayLabels({ days, g, y }) {
  const every = labelEvery(days.length, g.width - LEFT, 70);
  return days.map((d, i) => {
    if (i % every !== 0) return null;
    const [wd, date] = dayAxisLines(d);
    return (
      <text key={`l${d}`} className="hj-bar-label qt-day" x={g.x(i)} y={y} textAnchor="middle">
        <tspan x={g.x(i)}>{wd}</tspan><tspan x={g.x(i)} dy="1.2em">{date}</tspan>
      </text>
    );
  });
}

/*
 * Line chart for the five Show modes: one line per cost code, a dot on each day with a value,
 * straight segments joining the dots across empty days. The y-axis scales to the data.
 */
export function QuantityChart({ series = [], allSeries = series, days = [], show = 'qty_pct', height = 240, emptyText = '' }) {
  const [boxRef, boxW] = useWidth(960);
  const mode = SHOW_MODES.find((m) => m.key === show) || SHOW_MODES[0];
  const g = xScale(days, boxW);
  const plotH = height - TOP - AXIS;
  const vals = series.flatMap((s) => s.points.map((p) => p.value)).filter((v) => v != null);
  const ticks = scaleTicks(vals.length ? Math.max(...vals) : 0);
  const hi = ticks[ticks.length - 1] || 1;
  const y = (v) => TOP + ((hi - v) / hi) * plotH;
  return (
    <div className="qt-chart-box" ref={boxRef}>
      <figure className="hj-chart qt-chart">
        <div className="hj-chart-scroll">
          <svg viewBox={`0 0 ${g.width} ${height}`} width={g.fluid ? '100%' : g.width} height={height} preserveAspectRatio="none" role="img" aria-label="Quantities by day">
            <text className="hj-axis-title" transform={`translate(12 ${TOP + plotH / 2}) rotate(-90)`} textAnchor="middle">{mode.axis}</text>
            <Weekends days={days} g={g} top={TOP} h={plotH} />
            {ticks.map((t) => (
              <g key={t} className="hj-tick">
                <line x1={LEFT} x2={g.width - RIGHT} y1={y(t)} y2={y(t)} />
                <text x={LEFT - 6} y={y(t)} dy="0.32em" textAnchor="end">{fmtTick(t, mode.pct)}</text>
              </g>
            ))}
            {series.map((s) => {
              const color = COLORS[Math.max(0, allSeries.findIndex((a) => a.code === s.code)) % COLORS.length];
              const pts = s.points.map((p, i) => (p.value == null ? null : { ...p, i })).filter(Boolean);
              return (
                <g key={s.code} className="qt-series-g" data-code={s.code}>
                  {pts.length > 1 && <polyline className="qt-line" stroke={color} points={pts.map((p) => `${g.x(p.i)},${y(p.value)}`).join(' ')} />}
                  {pts.map((p) => (
                    <circle key={p.date} className="qt-dot" data-date={p.date} cx={g.x(p.i)} cy={y(p.value)} r={3.5} fill={color}>
                      <title>{`${s.code} · ${mdy(p.date)} · ${fmtVal(p.value, mode.pct)}`}</title>
                    </circle>
                  ))}
                </g>
              );
            })}
            {!series.length && emptyText && <text className="qt-empty-text" x={g.width / 2} y={TOP + plotH / 2} textAnchor="middle">{emptyText}</text>}
            <DayLabels days={days} g={g} y={height - AXIS + 14} />
          </svg>
        </div>
      </figure>
    </div>
  );
}

/*
 * Actual vs Targets: two stacked panels on one x-axis, Quantities on top and Labor Hours
 * below, with an Actual / Target legend. actual and target are { qty: [...], hours: [...] }
 * per day (0 where nothing was done or set).
 */
export function TargetsChart({ days = [], actual, target, unit = '', height = 300 }) {
  const [boxRef, boxW] = useWidth(960);
  const g = xScale(days, boxW);
  const gap = 18;
  const panelH = (height - TOP - AXIS - gap) / 2;
  const panels = [
    { key: 'qty', title: 'Quantities', top: TOP, a: actual?.qty || [], t: target?.qty || [] },
    { key: 'hours', title: 'Labor Hours', top: TOP + panelH + gap, a: actual?.hours || [], t: target?.hours || [] },
  ];
  return (
    <div className="qt-chart-box" ref={boxRef}>
      <div className="qt-tlegend" aria-label="Legend">
        <span><i className="qt-actual-sw" aria-hidden="true" />Actual</span>
        <span><i className="qt-target-sw" aria-hidden="true" />Target</span>
      </div>
      <figure className="hj-chart qt-chart">
        <div className="hj-chart-scroll">
          <svg viewBox={`0 0 ${g.width} ${height}`} width={g.fluid ? '100%' : g.width} height={height} preserveAspectRatio="none" role="img" aria-label="Actual vs targets">
            {panels.map((p) => {
              const ticks = scaleTicks(Math.max(0, ...p.a, ...p.t), 4);
              const hi = ticks[ticks.length - 1] || 1;
              const y = (v) => p.top + ((hi - v) / hi) * panelH;
              const line = (vals, cls, label) => (
                <g className={cls} data-panel={p.key}>
                  <polyline className="qt-line" points={vals.map((v, i) => `${g.x(i)},${y(v)}`).join(' ')} />
                  {vals.map((v, i) => (
                    <circle key={days[i]} className="qt-hit" data-date={days[i]} data-value={v} cx={g.x(i)} cy={y(v)} r={4}>
                      <title>{`${label} · ${mdy(days[i])} · ${p.key === 'qty' ? `${Number(v.toFixed(3))} ${unit}`.trim() : `${v.toFixed(2)} hours`}`}</title>
                    </circle>
                  ))}
                </g>
              );
              return (
                <g key={p.key} className="qt-panel">
                  <text className="hj-axis-title" transform={`translate(12 ${p.top + panelH / 2}) rotate(-90)`} textAnchor="middle">{p.title}</text>
                  <Weekends days={days} g={g} top={p.top} h={panelH} />
                  {ticks.map((t) => (
                    <g key={t} className="hj-tick">
                      <line x1={LEFT} x2={g.width - RIGHT} y1={y(t)} y2={y(t)} />
                      <text x={LEFT - 6} y={y(t)} dy="0.32em" textAnchor="end">{Number(t.toFixed(3))}</text>
                    </g>
                  ))}
                  {line(p.a, 'qt-actual', 'Actual')}
                  {line(p.t, 'qt-target', 'Target')}
                </g>
              );
            })}
            <DayLabels days={days} g={g} y={height - AXIS + 14} />
          </svg>
        </div>
      </figure>
    </div>
  );
}

/*
 * Legend on the right of the chart: Search with × clear, then one row per cost code
 * (color square, "code: DESCRIPTION"). Clicking a row hides or shows its line.
 */
export function SeriesLegend({ series, hidden, setHidden, q, setQ }) {
  const s = q.trim().toLowerCase();
  const shown = s ? series.filter((x) => `${x.code} ${x.description}`.toLowerCase().includes(s)) : series;
  const toggle = (code) => { const n = new Set(hidden); if (n.has(code)) n.delete(code); else n.add(code); setHidden(n); };
  return (
    <aside className="qt-series" aria-label="Series">
      <span className="qt-series-search">
        <input type="search" aria-label="Search series" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
        {q && <button type="button" aria-label="Clear search" onClick={() => setQ('')}>×</button>}
      </span>
      <ul>
        {shown.map((x) => {
          const off = hidden.has(x.code);
          return (
            <li key={x.code}>
              <button type="button" className={`qt-legend-row${off ? ' off' : ''}`} aria-pressed={!off} onClick={() => toggle(x.code)} title={`${x.code}: ${x.description || ''}`}>
                <i style={{ background: COLORS[series.indexOf(x) % COLORS.length] }} aria-hidden="true" />
                <span className="qt-series-label">{x.code}: {x.description}</span>
              </button>
            </li>
          );
        })}
        {!shown.length && <li className="muted small">No series</li>}
      </ul>
    </aside>
  );
}

// "Select All  Deselect All" at the chart frame's bottom-right; they act on the rows the search shows.
export function SeriesLinks({ series, hidden, setHidden, q }) {
  const s = q.trim().toLowerCase();
  const shown = s ? series.filter((x) => `${x.code} ${x.description}`.toLowerCase().includes(s)) : series;
  return (
    <div className="qt-select-links">
      <button type="button" className="hj-link-btn" onClick={() => setHidden(new Set([...hidden].filter((c) => !shown.some((x) => x.code === c))))}>Select All</button>
      <button type="button" className="hj-link-btn" onClick={() => setHidden(new Set([...hidden, ...shown.map((x) => x.code)]))}>Deselect All</button>
    </div>
  );
}
