import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { db, friendly } from '../../lib/supabase.js';
import { today, addDays, niceDate } from '../../lib/dates.js';
import { toCsv, download } from '../../lib/csv.js';
import { JobPicker, ErrorNote } from '../../components/ui.jsx';
import { Spinner } from '../../components/hj/Feedback.jsx';
import DataGrid from '../../components/hj/DataGrid.jsx';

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

// Apply the common filters to a query over a view with work_date / job_number / status / foreman_name columns.
// f.foreman: one foreman name; f.foremen / f.jobs: lists; f.codes: cost code prefixes (needs codeCol);
// f.statuses: exact statuses (wins over scope).
// f.jobsActive: the Active jobs list (FB-A7). A long list is not sent as a huge in(): the rows
// are filtered here, after the query (fetchAll reads q.keepJobs). f.pending: a list the filter
// needs is still loading, so fetchAll waits (throws PENDING, useRows stays loading).
const clean = (s) => String(s).trim().replace(/[%*,()"]/g, ' ').trim();
export const ACTIVE_IN_LIMIT = 150;
export function common(q, f, { dates = true, job = true, scope = true, foreman = true, codeCol = null } = {}) {
  if (f.pending) q.pending = true;
  if (dates && f.from) q = q.gte('work_date', f.from);
  if (dates && f.to) q = q.lte('work_date', f.to);
  if (job && f.job) q = q.eq('job_number', f.job.job_number);
  if (job && f.jobs?.length && f.jobsActive && f.jobs.length > ACTIVE_IN_LIMIT) q.keepJobs = new Set(f.jobs);
  else if (job && f.jobs?.length) q = q.in('job_number', f.jobs);
  if (foreman && f.foreman) q = q.ilike('foreman_name', clean(f.foreman));
  if (foreman && f.foremen?.length) q = q.in('foreman_name', f.foremen);
  if (codeCol && f.codes?.length) {
    q = f.codes.length === 1
      ? q.ilike(codeCol, `${clean(f.codes[0])}%`)
      : q.or(f.codes.map((c) => `${codeCol}.ilike.${clean(c)}*`).join(','));
  }
  if (scope && f.statuses) q = q.in('status', f.statuses.length ? f.statuses : ['none']);
  else if (scope && f.scope === 'active') q = q.neq('status', 'rejected');
  else if (scope && f.scope === 'approved') q = q.in('status', ['approved', 'sent_to_payroll']);
  return q;
}

export const like = (s) => `%${String(s).trim().replace(/[%,()"]/g, ' ')}%`;

// Read every row of a query, 1000 at a time (stops at 20,000).
export const PENDING = Object.assign(new Error('Filters are still loading'), { pending: true });
export async function fetchAll(make) {
  const out = [];
  for (let from = 0; from < 20000; from += 1000) {
    const q = make();
    if (q.pending) throw PENDING;
    const keep = q.keepJobs;
    const { data, error } = await q.range(from, from + 999);
    if (error) throw error;
    out.push(...(keep ? data.filter((r) => keep.has(r.job_number)) : data));
    if (data.length < 1000) break;
  }
  return out;
}

// Run a loader whenever deps change. Returns { rows, err, loading }.
// A loader that throws PENDING (filters still loading) leaves the report loading.
export function useRows(load, deps) {
  const [st, setSt] = useState({ rows: null, err: '' });
  useEffect(() => {
    let live = true;
    setSt({ rows: null, err: '' });
    load().then((rows) => live && setSt({ rows, err: '' }), (e) => live && !e?.pending && setSt({ rows: [], err: friendly(e) }));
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
// Fixed decimals, as HeavyJob's Quantities grids print them: q3(2) = '2.000', h2(39) = '39.00', q3(11923) = '11,923.000'.
const fixed = (dp) => (v) => (v == null || v === '' || Number.isNaN(Number(v)) ? '' : Number(v).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp }));
export const q3 = fixed(3);
export const h2 = fixed(2);
// Money as HeavyJob prints it: $1,906.69; negatives -$2,432.96 in red (A19).
export const money = (v) => {
  if (v == null || v === '' || Number.isNaN(Number(v))) return '';
  const n = Number(v);
  const s = Math.abs(n).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  return n < 0 ? `-${s}` : s;
};
export const moneyCell = (v) => { const t = money(v); return Number(v) < 0 ? <span className="neg">{t}</span> : t; };
export const pct2 = (v) => (v == null || v === '' || Number.isNaN(Number(v)) ? '' : `${h2(v)}%`);
export const sum = (rows, k) => rows.reduce((s, r) => s + (Number(typeof k === 'function' ? k(r) : r[k]) || 0), 0);
export const rate = (a, b) => (b > 0 && a ? Number((a / b).toFixed(3)) : null);
export const dateCell = (r) => niceDate(r.work_date);
export const cardLink = (r, label) => <Link to={`/card/${r.card_id || r.id}`}>{label ?? niceDate(r.work_date)}</Link>;
// A cost code links to Cost Code Detail for that job, code and date range (A19).
export function codeHref(job, code, f = {}) {
  const p = new URLSearchParams();
  if (job) p.set('job', job);
  if (code) p.set('code', code);
  if (f.from) p.set('from', f.from);
  if (f.to) p.set('to', f.to);
  return `/reports/cost-code-detail?${p}`;
}
export const codeLink = (job, code, label, f) => (code ? <Link className="hj-code-link" to={codeHref(job, code, f)}>{label ?? code}</Link> : (label ?? ''));

// ---------------------------------------------------------------------------
// Grouped table with subtotals and a grand total. Kept for the page-style reports (Job Summary,
// End-Of-Job Review, the MMR phases); the grid reports use ResultTable.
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

export function Loading({ st, children }) {
  return (
    <>
      <ErrorNote error={st.err} />
      {st.loading ? <Spinner /> : children}
    </>
  );
}

// A report's rows: HeavyJob's report grid (A12–A21). Same column specs as GroupTable.
// Numbers are right-aligned and printed as HeavyJob does: quantities 3 decimals (kind 'qty'),
// money $1,906.69 with red negatives (kind 'money'), percentages 2 decimals (kind 'pct'),
// counts as whole numbers (kind 'int'), anything else 2 decimals.
const QTY_KEYS = /(^|_)(qty|quantity)(_|$)/;
const INT_KEYS = new Set(['crew', 'crew_count', 'days', 'workers', 'shift', 'loads']);
export function numKind(c) {
  if (c.kind) return c.kind;
  if (QTY_KEYS.test(c.key || '')) return 'qty';
  if (INT_KEYS.has(c.key)) return 'int';
  return 'num';
}
const FORMAT = { qty: q3, money, pct: pct2, int: (v) => (v == null || v === '' ? '' : Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 })), num: h2 };
export function toGridColumns(columns) {
  return columns.map((c) => {
    const kind = c.num ? numKind(c) : null;
    const fmt = c.fmt || (kind ? FORMAT[kind] : undefined);
    const get = c.get || ((r) => r[c.key]);
    const render = c.show || (kind === 'money' ? (r) => moneyCell(get(r)) : kind ? (r) => fmt(get(r)) : undefined);
    return {
      key: c.key || c.label, label: c.label, get, render, num: c.num,
      total: c.total, csv: c.csv, fmt, band: c.band, hidden: c.hidden, sortable: c.sortable,
      title: c.title, date: c.date ?? c.key === 'work_date', groupLabel: c.groupLabel ?? (c.key === 'work_date' ? (r) => niceDate(r.work_date) : undefined),
    };
  });
}

/*
 * initialGroups: the columns the grid starts grouped by (was each report's Group by default).
 * initialSort: HeavyJob's default sort, one { key, dir } or a list.
 * rowDetail(row): an expandable detail under a row (Expand All / Collapse All open them too).
 */
export function ResultTable({
  rows, columns, name, empty, totals = false, initialSort, initialGroups, groupHint = 'Drag a column header here to group by that column',
  rowDetail, title, initialFilters,
}) {
  const hasTotals = columns.some((c) => c.total);
  return (
    <DataGrid
      variant="hjReport" columns={toGridColumns(columns)} rows={rows} rowKey={(r, i) => r.id ?? i}
      totals={totals && hasTotals} totalsToggle={hasTotals} exportName={name} pdfTitle={title}
      emptyText={empty || 'Nothing to display'} initialSort={initialSort} initialGroups={initialGroups}
      rowGroups groupHint={groupHint} rowDetail={rowDetail} initialFilters={initialFilters}
      paging={rows.length > 1000 ? { pageSize: 500, sizes: [100, 500, 1000, 5000] } : false}
      className="hj-report-grid"
    />
  );
}

export { Fragment };
