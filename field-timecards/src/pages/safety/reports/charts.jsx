import { useState } from 'react';
import { shares } from '../../../lib/safetyReports.js';

// Allen palette shades, in order; light fills get a border.
export const CHART_COLORS = ['var(--primary)', 'var(--action)', 'var(--accent)', '#14532d', '#e7f2ea'];
const LIGHT = new Set(['#e7f2ea']);
const color = (i) => CHART_COLORS[i % CHART_COLORS.length];
const stroke = (i) => (LIGHT.has(color(i)) ? 'var(--primary)' : 'none');

function NoData() {
  return <p className="sf-chart-empty">No data</p>;
}

// Donut with percent callouts and a legend on the right.
export function Donut({ data }) {
  const total = data.reduce((s, [, n]) => s + n, 0);
  const rows = shares(data);
  if (!total) return <><NoData /><Legend data={data} /></>;
  const R = 80; const r = 48; const cx = 130; const cy = 110;
  let a0 = -Math.PI / 2;
  const arcs = [];
  rows.forEach(([label, n, pct], i) => {
    if (!n) return;
    const a1 = a0 + (n / total) * Math.PI * 2;
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const p = (rad, a) => [cx + rad * Math.cos(a), cy + rad * Math.sin(a)];
    const full = n === total;
    const d = full
      ? `M${cx} ${cy - R}A${R} ${R} 0 1 1 ${cx - 0.01} ${cy - R}L${cx - 0.01} ${cy - r}A${r} ${r} 0 1 0 ${cx} ${cy - r}Z`
      : `M${p(R, a0).join(' ')}A${R} ${R} 0 ${large} 1 ${p(R, a1).join(' ')}L${p(r, a1).join(' ')}A${r} ${r} 0 ${large} 0 ${p(r, a0).join(' ')}Z`;
    const mid = (a0 + a1) / 2;
    const [lx, ly] = p(R + 18, mid);
    arcs.push(
      <g key={label}>
        <path d={d} fill={color(i)} stroke={stroke(i)} />
        <text x={lx} y={ly} fontSize="10" textAnchor={Math.cos(mid) >= 0 ? 'start' : 'end'} dominantBaseline="middle">{pct}</text>
      </g>,
    );
    a0 = a1;
  });
  return (
    <div className="sf-chart-row">
      <svg viewBox="0 0 260 220" className="sf-chart-svg" role="img" aria-label={rows.map(([l, n, p]) => `${l} ${n} (${p})`).join(', ')}>{arcs}</svg>
      <Legend data={data} />
    </div>
  );
}

function Legend({ data }) {
  return (
    <ul className="sf-legend-list">
      {data.map(([label, n], i) => <li key={label}><i style={{ background: color(i), borderColor: stroke(i) === 'none' ? color(i) : 'var(--primary)' }} />{label} <span className="muted">({n})</span></li>)}
    </ul>
  );
}

// Horizontal bars, largest first as given. suffix e.g. '%'.
export function Bars({ data, suffix = '', max: maxIn }) {
  const rows = data.slice(0, 12);
  if (!rows.length || rows.every(([, n]) => !n)) return <NoData />;
  const max = maxIn || Math.max(...rows.map(([, n]) => n), 1);
  const h = 22;
  return (
    <svg viewBox={`0 0 520 ${rows.length * h + 8}`} className="sf-chart-svg wide" role="img" aria-label={rows.map(([l, n]) => `${l} ${n}${suffix}`).join(', ')}>
      {rows.map(([label, n], i) => (
        <g key={label} transform={`translate(0 ${i * h + 4})`}>
          <text x="170" y="12" fontSize="10" textAnchor="end">{String(label).length > 30 ? `${String(label).slice(0, 29)}…` : label}</text>
          <rect x="178" y="2" width={Math.max(1, (n / max) * 290)} height="14" fill={color(0)} rx="2" />
          <text x={182 + (n / max) * 290} y="12" fontSize="10">{n}{suffix}</text>
        </g>
      ))}
    </svg>
  );
}

/*
 * One chart at a time: ‹ › buttons outside the card, dots under it and a pin that keeps the
 * current chart as this tab's first one (in this browser).
 *   charts: [{ title, render() }]
 */
export function ChartCarousel({ charts, pinKey }) {
  const pinned = () => { try { return Number(localStorage.getItem(pinKey)) || 0; } catch { return 0; } };
  const [i, setI] = useState(() => Math.min(pinned(), charts.length - 1));
  const [pin, setPin] = useState(pinned);
  const at = Math.min(i, charts.length - 1);
  const c = charts[at];
  const go = (d) => setI((x) => (x + d + charts.length) % charts.length);
  function togglePin() {
    const next = pin === at ? 0 : at;
    try { localStorage.setItem(pinKey, String(next)); } catch { /* private mode */ }
    setPin(next);
  }
  return (
    <div className="sf-carousel">
      <button type="button" className="sf-car-nav prev" aria-label="Previous chart" onClick={() => go(-1)}>‹</button>
      <section className="panel sf-chart-card" aria-label={c.title}>
        <button type="button" className={`sf-pin${pin === at ? ' on' : ''}`} aria-pressed={pin === at} aria-label="Pin this chart" title="Show this chart first" onClick={togglePin}>📌</button>
        <h3 className="sf-chart-title">{c.title}</h3>
        {c.render()}
      </section>
      <button type="button" className="sf-car-nav next" aria-label="Next chart" onClick={() => go(1)}>›</button>
      <div className="sf-dots" role="group" aria-label="Charts">
        {charts.map((x, k) => <button key={x.title} type="button" className={k === at ? 'on' : ''} aria-label={x.title} aria-pressed={k === at} onClick={() => setI(k)} />)}
      </div>
    </div>
  );
}
