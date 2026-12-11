import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Modal } from '../ui.jsx';
import Icon from './Icon.jsx';
import { Spinner } from './Feedback.jsx';

/*
 * HeavyJob picker modal ("Select Job", "Select Foreman"): green header with ×, Search: box
 * top-right, a sortable table (⇕ / ▲ / ▼), 10 rows a page, "Showing 1 to 10 of N entries",
 * a « ‹ [page] of N › » pager and ✖ Cancel / ✔ OK. Click highlights a row, double-click or
 * OK picks it. OK stays disabled until a row is highlighted.
 *   columns: [{ key, label, render?(row), text?(row) }]   rows: [...]   rowKey(row)
 *   toolbar: node at the top-left (radios)   footLeft: node at the footer's left
 *   columnFilters: a "Filter..." input under each header (filters combine with AND)
 *   pager 'numbers': « 1 2 3 … N » instead of the page box
 *   multi: a checkbox per row; clicks toggle rows and OK returns the list (values: keys ticked at the start)
 */

// Numbered pager pages: the first 3, an ellipsis and the last; around the current page further in.
export function numberPages(cur, pages) {
  if (pages <= 5) return Array.from({ length: pages }, (_, i) => i + 1);
  if (cur <= 3) return [1, 2, 3, '…', pages];
  if (cur >= pages - 2) return [1, '…', pages - 2, pages - 1, pages];
  return [1, '…', cur - 1, cur, cur + 1, '…', pages];
}
export default function PickTableModal({
  title, columns, rows, rowKey, loading = false, error = '', value = null, onOk, onCancel,
  toolbar = null, footLeft = null, pageSize = 10, initialSort, className = '', columnFilters = false, pager = 'input',
  multi = false, values = [],
}) {
  const [many, setMany] = useState(() => new Set(values));
  const toggle = (k) => setMany((m) => { const n = new Set(m); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const [colQ, setColQ] = useState({});
  const [q, setQ] = useState('');
  const [sort, setSort] = useState(initialSort || { key: columns[0].key, dir: 'asc' });
  const [page, setPage] = useState(1);
  const [sel, setSel] = useState(value);
  const [pageText, setPageText] = useState('1');
  const textOf = (c, r) => String(c.text ? c.text(r) : r[c.key] ?? '');

  const colSig = columns.map((c) => c.key).join('|');
  // Sort once per rows/sort change and keep a lower-cased text index per row, so each
  // keystroke is one substring pass (no re-sort) even over ~2,000 jobs.
  const sorted = useMemo(() => {
    const col = columns.find((c) => c.key === sort.key) || columns[0];
    const list = (rows || []).map((r) => ({ r, lower: columns.map((c) => textOf(c, r).toLowerCase()) }));
    const ci = columns.indexOf(col);
    const keys = list.map((x) => x.lower[ci]);
    const order = list.map((_, i) => i).sort((a, b) => keys[a].localeCompare(keys[b], undefined, { numeric: true, sensitivity: 'base' }) * (sort.dir === 'asc' ? 1 : -1));
    return order.map((i) => list[i]);
  }, [rows, sort, colSig]); // eslint-disable-line react-hooks/exhaustive-deps
  const qDeferred = useDeferredValue(q);
  const shown = useMemo(() => {
    const s = qDeferred.trim().toLowerCase();
    const cf = Object.entries(colQ).map(([k, v]) => [columns.findIndex((c) => c.key === k), v.trim().toLowerCase()]).filter(([i, v]) => i >= 0 && v);
    if (!s && !cf.length) return sorted.map((x) => x.r);
    return sorted.filter((x) => (!s || x.lower.some((t) => t.includes(s))) && cf.every(([i, v]) => x.lower[i].includes(v))).map((x) => x.r);
  }, [sorted, qDeferred, colQ, colSig]); // eslint-disable-line react-hooks/exhaustive-deps

  const pages = Math.max(1, Math.ceil(shown.length / pageSize));
  const cur = Math.min(page, pages);
  useEffect(() => { setPage(1); }, [q, colQ, rows]);
  useEffect(() => { setPageText(String(cur)); }, [cur]);
  const slice = shown.slice((cur - 1) * pageSize, cur * pageSize);
  const picked = multi ? (many.size ? (rows || []).filter((r) => many.has(rowKey(r))) : null) : (rows || []).find((r) => rowKey(r) === sel);
  const go = (n) => setPage(Math.max(1, Math.min(pages, n)));
  const sortBy = (key) => setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }));
  const first = shown.length ? (cur - 1) * pageSize + 1 : 0;
  const last = Math.min(cur * pageSize, shown.length);

  return (
    <Modal title={title} onClose={onCancel} className={`hj-pick-modal ${className}`.trim()} wide>
      <div className="hj-pick-top">
        <div className="hj-pick-toolbar">{toolbar}</div>
        {!columnFilters && <label className="hj-pick-search">Search:<input type="search" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} autoFocus /></label>}
      </div>
      <table className="hj-pick-table">
        <thead>
          <tr>{multi && <th className="hj-pick-check"><span className="sr-only">Pick</span></th>}{columns.map((c) => {
            const on = sort.key === c.key;
            return (
              <th key={c.key} aria-sort={on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'} className={on ? 'on' : ''}>
                <button type="button" onClick={() => sortBy(c.key)}>{c.label} <span aria-hidden="true">{on ? (sort.dir === 'asc' ? '▲' : '▼') : '⇕'}</span></button>
              </th>
            );
          })}</tr>
          {columnFilters && (
            <tr className="hj-pick-filters">{multi && <th />}{columns.map((c) => (
              <th key={c.key}><input aria-label={`Filter ${c.label}`} placeholder="Filter..." value={colQ[c.key] || ''} onChange={(e) => setColQ((x) => ({ ...x, [c.key]: e.target.value }))} /></th>
            ))}</tr>
          )}
        </thead>
        <tbody>
          {loading && <tr><td colSpan={columns.length + (multi ? 1 : 0)} className="hj-pick-loading"><Spinner label="Loading" /></td></tr>}
          {!loading && error && <tr><td colSpan={columns.length + (multi ? 1 : 0)} className="error">{error}</td></tr>}
          {!loading && !error && slice.map((r) => {
            const k = rowKey(r);
            const on = multi ? many.has(k) : k === sel;
            return (
              <tr key={k} className={on ? 'sel' : ''} aria-selected={on} onClick={() => (multi ? toggle(k) : setSel(k))} onDoubleClick={() => !multi && onOk(r)}>
                {multi && <td className="hj-pick-check"><input type="checkbox" aria-label={`Pick ${textOf(columns[0], r)}`} checked={on} onChange={() => toggle(k)} onClick={(e) => e.stopPropagation()} /></td>}
                {columns.map((c) => <td key={c.key}>{c.render ? c.render(r) : r[c.key]}</td>)}
              </tr>
            );
          })}
          {!loading && !error && !slice.length && <tr><td colSpan={columns.length + (multi ? 1 : 0)} className="muted">No matching entries found</td></tr>}
        </tbody>
      </table>
      <div className="hj-pick-info">
        <span className="small">Showing {first} to {last} of {shown.length} entries{multi && many.size ? ` · ${many.size} picked` : ''}</span>
        {pager === 'numbers' ? (
          <span className="hj-pager hj-pager-nums" role="navigation" aria-label="Pages">
            <button type="button" aria-label="Previous page" disabled={cur <= 1} onClick={() => go(cur - 1)}>«</button>
            {numberPages(cur, pages).map((n, i) => (n === '…'
              ? <span key={`g${i}`} className="hj-pager-gap">…</span>
              : <button key={n} type="button" className={n === cur ? 'on' : ''} aria-current={n === cur ? 'page' : undefined} onClick={() => go(n)}>{n}</button>))}
            <button type="button" aria-label="Next page" disabled={cur >= pages} onClick={() => go(cur + 1)}>»</button>
          </span>
        ) : (
        <span className="hj-pager" role="navigation" aria-label="Pages">
          <button type="button" aria-label="First page" disabled={cur <= 1} onClick={() => go(1)}>«</button>
          <button type="button" aria-label="Previous page" disabled={cur <= 1} onClick={() => go(cur - 1)}>‹</button>
          <input aria-label="Page" value={pageText} inputMode="numeric" onChange={(e) => setPageText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') go(Number(pageText) || 1); }} onBlur={() => go(Number(pageText) || cur)} />
          <span>of {pages}</span>
          <button type="button" aria-label="Next page" disabled={cur >= pages} onClick={() => go(cur + 1)}>›</button>
          <button type="button" aria-label="Last page" disabled={cur >= pages} onClick={() => go(pages)}>»</button>
        </span>
        )}
      </div>
      <div className="hj-pick-foot">
        <div>{footLeft}</div>
        <div className="hj-pick-foot-btns">
          <button type="button" className="btn hj-btn outline" onClick={onCancel}><Icon name="close" size={12} /> Cancel</button>
          <button type="button" className="btn hj-btn run" disabled={!picked} onClick={() => picked && onOk(picked)}><Icon name="check" size={12} /> OK</button>
        </div>
      </div>
    </Modal>
  );
}
