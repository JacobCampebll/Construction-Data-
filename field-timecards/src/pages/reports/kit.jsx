import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { db, friendly } from '../../lib/supabase.js';
import { today, addDays, niceDate } from '../../lib/dates.js';
import { toCsv, download } from '../../lib/csv.js';
import { JobPicker, ErrorNote } from '../../components/ui.jsx';
import { Spinner } from '../../components/hj/Feedback.jsx';

// ---------------------------------------------------------------------------
// Filters shared by the reports
// ---------------------------------------------------------------------------
export const STATUS_SCOPE = [
  ['active', 'All but rejected'],
  ['approved', 'Approved only'],
  ['all', 'Everything'],
];

// ?from=, ?to= and ?job= in the URL (e.g. More Actions → Analyze Production) set the starting filters.
export function initialFilters(search = '', extra = {}) {
  const p = new URLSearchParams(search);
  const iso = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null);
  const job = p.get('job');
  return {
    from: iso(p.get('from')) || addDays(today(), -29),
    to: iso(p.get('to')) || today(),
    job: job ? { job_number: job, job_name: '' } : null,
    scope: 'active', text: '', tag: '', ...extra,
  };
}

export function useFilters(extra = {}) {
  return useState(() => initialFilters(typeof window === 'undefined' ? '' : window.location.search, extra));
}

// show: list of filter names to offer — dates, job, scope, text (with textLabel), tag
export function Filters({ f, set, show, textLabel = 'Search', tags, children }) {
  const has = (k) => show.includes(k);
  const upd = (patch) => set((x) => ({ ...x, ...patch }));
  return (
    <div className="filter-row">
      {has('dates') && <>
        <label>From<input type="date" value={f.from} onChange={(e) => upd({ from: e.target.value })} /></label>
        <label>To<input type="date" value={f.to} onChange={(e) => upd({ to: e.target.value })} /></label>
      </>}
      {has('job') && <>
        <label className="grow">Job<JobPicker value={f.job} onChange={(job) => upd({ job })} placeholder="All jobs" /></label>
        {f.job && <button className="btn small ghost" onClick={() => upd({ job: null })}>All jobs</button>}
      </>}
      {has('tag') && (
        <label>Tag
          <select value={f.tag} onChange={(e) => upd({ tag: e.target.value })}>
            <option value="">Choose a tag…</option>
            {(tags || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
      )}
      {has('text') && <label>{textLabel}<input value={f.text} onChange={(e) => upd({ text: e.target.value })} placeholder="any part" /></label>}
      {has('scope') && (
        <label>Cards
          <select value={f.scope} onChange={(e) => upd({ scope: e.target.value })}>
            {STATUS_SCOPE.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
      )}
      {children}
    </div>
  );
}

// Apply the common filters to a query over a view with work_date / job_number / status columns.
export function common(q, f, { dates = true, job = true, scope = true } = {}) {
  if (dates) q = q.gte('work_date', f.from).lte('work_date', f.to);
  if (job && f.job) q = q.eq('job_number', f.job.job_number);
  if (scope && f.scope === 'active') q = q.neq('status', 'rejected');
  if (scope && f.scope === 'approved') q = q.in('status', ['approved', 'sent_to_payroll']);
  return q;
}

export const like = (s) => `%${String(s).trim().replace(/[%,()"]/g, ' ')}%`;

// Read every row of a query, 1000 at a time (stops at 20,000).
export async function fetchAll(make) {
  const out = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await make().range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

// Run a loader whenever deps change. Returns { rows, err, loading }.
export function useRows(load, deps) {
  const [st, setSt] = useState({ rows: null, err: '' });
  useEffect(() => {
    let live = true;
    setSt({ rows: null, err: '' });
    load().then((rows) => live && setSt({ rows, err: '' }), (e) => live && setSt({ rows: [], err: friendly(e) }));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return { ...st, loading: st.rows === null };
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------
export const n2 = (v) => (v == null || v === '' || Number.isNaN(Number(v)) ? '' : Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 }));
export const n3 = (v) => (v == null || v === '' || Number.isNaN(Number(v)) ? '' : Number(v).toLocaleString('en-US', { maximumFractionDigits: 3 }));
export const sum = (rows, k) => rows.reduce((s, r) => s + (Number(typeof k === 'function' ? k(r) : r[k]) || 0), 0);
export const rate = (a, b) => (b > 0 && a ? Number((a / b).toFixed(3)) : null);
export const dateCell = (r) => niceDate(r.work_date);
export const cardLink = (r, label) => <Link to={`/card/${r.card_id || r.id}`}>{label ?? niceDate(r.work_date)}</Link>;

// ---------------------------------------------------------------------------
// Grouped table with subtotals and a grand total.
// columns: [{ key, label, get?(row), show?(row) -> node, num?, total?: 'sum' | fn(rows), fmt?(total) }]
// groupBy: fn(row) -> label (or null for no grouping)
// ---------------------------------------------------------------------------
export function GroupTable({ rows, columns, groupBy, empty = 'Nothing for these filters.', maxRows = 3000 }) {
  const value = (c, r) => (c.get ? c.get(r) : r[c.key]);
  const total = (c, list) => (typeof c.total === 'function' ? c.total(list) : c.total === 'sum' ? sum(list, (r) => value(c, r)) : null);
  const groups = useMemo(() => {
    if (!groupBy) return [[null, rows]];
    const m = new Map();
    for (const r of rows) {
      const g = groupBy(r) ?? '—';
      if (!m.has(g)) m.set(g, []);
      m.get(g).push(r);
    }
    return [...m.entries()];
  }, [rows, groupBy]);
  const hasTotals = columns.some((c) => c.total);
  if (!rows.length) return <p className="muted">{empty}</p>;
  const cell = (c, r) => {
    if (c.show) return c.show(r);
    const v = value(c, r);
    return c.num ? n2(v) : v;
  };
  let shown = 0;
  return (
    <div className="grid-scroll">
      <table className="data report">
        <thead><tr>{columns.map((c) => <th key={c.key || c.label} className={c.num ? 'num' : ''}>{c.label}</th>)}</tr></thead>
        {groups.map(([g, list]) => (
          <tbody key={g ?? 'all'}>
            {g !== null && <tr className="group-row"><th colSpan={columns.length}>{g} <span className="muted small">({list.length})</span></th></tr>}
            {list.map((r, i) => (shown++ < maxRows ? (
              <tr key={r.id ?? i}>{columns.map((c) => <td key={c.key || c.label} className={c.num ? 'num' : c.cls || ''}>{cell(c, r)}</td>)}</tr>
            ) : null))}
            {g !== null && hasTotals && groups.length > 1 && (
              <tr className="subtotal">{columns.map((c, i) => <td key={c.key || c.label} className={c.num ? 'num' : ''}>{i === 0 ? 'Subtotal' : c.total ? (c.fmt || n2)(total(c, list)) : ''}</td>)}</tr>
            )}
          </tbody>
        ))}
        {hasTotals && (
          <tfoot><tr className="total">{columns.map((c, i) => <td key={c.key || c.label} className={c.num ? 'num' : ''}>{i === 0 ? 'Total' : c.total ? (c.fmt || n2)(total(c, rows)) : ''}</td>)}</tr></tfoot>
        )}
      </table>
      {shown > maxRows && <p className="small muted">Showing the first {maxRows} of {shown} rows. Download the CSV for all of them, or narrow the filters.</p>}
    </div>
  );
}

// CSV of what a GroupTable shows (raw values, not formatted).
export function CsvButton({ name, rows, columns, groupLabel, groupBy }) {
  function go() {
    const cols = [
      ...(groupBy ? [{ label: groupLabel || 'Group', get: groupBy }] : []),
      ...columns.filter((c) => !c.noCsv).map((c) => ({ label: c.label, get: c.csv || ((r) => (c.get ? c.get(r) : r[c.key])) })),
    ];
    download(`${name}.csv`, toCsv(rows, cols));
  }
  return <button className="btn small" disabled={!rows?.length} onClick={go}>CSV</button>;
}

// Small headline numbers.
export function Stats({ items }) {
  return (
    <div className="stats">
      {items.filter(Boolean).map(([label, value, note]) => (
        <div key={label} className="stat"><b>{value}</b><span>{label}</span>{note && <small>{note}</small>}</div>
      ))}
    </div>
  );
}

// Group-by chooser.
export function GroupBy({ value, onChange, options }) {
  return (
    <label>Group by
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
    </label>
  );
}

export function Loading({ st, children }) {
  return (
    <>
      <ErrorNote error={st.err} />
      {st.loading ? <Spinner /> : children}
    </>
  );
}

export { Fragment };
