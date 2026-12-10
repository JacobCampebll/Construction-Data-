import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { Spinner, NothingToDisplay } from './Feedback.jsx';
import { toCsv, download } from '../../lib/csv.js';
import { useHideTestData, withoutTest } from '../../lib/testData.js';
import { Modal } from '../ui.jsx';

/*
 * Reusable data grid.
 * columns: [{ key, label, get(row), render(row), num, sortable, filterable, hidden, band, total, csv(row), width }]
 *   get     -> raw value for sort/filter/export (defaults to row[key])
 *   render  -> cell content (defaults to the value)
 *   hidden  -> starts hidden in the column chooser
 *   band    -> grouped header label; neighbours with the same band share one cell
 *   total   -> 'sum' or (rows) => value, shown when totals are on (fmt(total) formats it)
 * paging: false | { pageSize, sizes } adds DataTables-style length select, search and pager.
 *   paging.always shows them on short lists too; paging.hcss uses HCSS Safety's words
 *   ("Display [25] records", "Search:", « 1 »).
 * selectable: a first checkbox column. selected (ids) + onSelect(ids) control it; the
 *   header box selects only the rows on the visible page.
 * groupBy: a column key; rows are grouped under "<value> (N)" header rows (no group bar).
 * onShown(rows): called with the filtered, sorted rows whenever they change.
 * col.filterOps: 'text' | 'number' adds an operator button to the column's filter cell
 *   (text: contains / starts with / equals; number: = < > ≠).
 * col.chooser === false keeps a column out of the Show/Hide list. chooserModal shows that
 *   list in a modal with a Close button instead of a popover.
 */

export const cellValue = (col, row) => (col.get ? col.get(row) : row?.[col.key]);
const text = (v) => (v == null ? '' : String(v));
const isNum = (v) => typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v)));

export function compareValues(a, b) {
  const ea = a == null || a === '';
  const eb = b == null || b === '';
  if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1; // blanks last
  if (isNum(a) && isNum(b)) return Number(a) - Number(b);
  return text(a).localeCompare(text(b), undefined, { numeric: true, sensitivity: 'base' });
}

export function sortRows(rows, columns, sort) {
  if (!sort?.key) return rows;
  const col = columns.find((c) => c.key === sort.key);
  if (!col) return rows;
  const dir = sort.dir === 'desc' ? -1 : 1;
  return rows
    .map((r, i) => [r, i])
    .sort(([a, ia], [b, ib]) => compareValues(cellValue(col, a), cellValue(col, b)) * dir || ia - ib)
    .map(([r]) => r);
}

export const FILTER_OPS = {
  text: [['contains', 'Contains', '⊃'], ['starts', 'Starts with', 'A…'], ['equals', 'Equals', '=']],
  number: [['eq', 'Equals', '='], ['lt', 'Less than', '<'], ['gt', 'Greater than', '>'], ['ne', 'Not equal', '≠']],
};
export const defaultOp = (col) => (col?.filterOps ? FILTER_OPS[col.filterOps]?.[0][0] : 'contains');

// Does one cell pass one column filter? op defaults to "contains".
export function passFilter(raw, value, op = 'contains') {
  const want = String(value).trim();
  if (['eq', 'lt', 'gt', 'ne'].includes(op)) {
    const n = Number(want);
    if (Number.isNaN(n)) return text(raw).toLowerCase().includes(want.toLowerCase());
    if (raw == null || raw === '' || Number.isNaN(Number(raw))) return op === 'ne';
    const v = Number(raw);
    return op === 'eq' ? v === n : op === 'lt' ? v < n : op === 'gt' ? v > n : v !== n;
  }
  const t = text(raw).toLowerCase();
  const w = want.toLowerCase();
  return op === 'starts' ? t.startsWith(w) : op === 'equals' ? t === w : t.includes(w);
}

export function filterRows(rows, columns, filters = {}, search = '', ops = {}) {
  const active = Object.entries(filters).filter(([, v]) => v && String(v).trim());
  const s = search.trim().toLowerCase();
  if (!active.length && !s) return rows;
  const byKey = Object.fromEntries(columns.map((c) => [c.key, c]));
  return rows.filter((r) => {
    for (const [k, v] of active) {
      const col = byKey[k];
      if (col && !passFilter(cellValue(col, r), v, ops[k] || defaultOp(col))) return false;
    }
    if (s && !columns.some((c) => text(cellValue(c, r)).toLowerCase().includes(s))) return false;
    return true;
  });
}

export function computeTotals(rows, columns) {
  const out = {};
  for (const c of columns) {
    if (!c.total) continue;
    out[c.key] = typeof c.total === 'function'
      ? c.total(rows)
      : rows.reduce((s, r) => s + (Number(cellValue(c, r)) || 0), 0);
  }
  return out;
}

/*
 * Row groups (HeavyJob's "Drag here to set row groups"): rows grouped by one or
 * more columns, in first-seen order, each with its count and column totals.
 * Returns [{ key, values: [v...], rows, sums }].
 */
export function groupRows(rows, columns, keys = []) {
  const cols = keys.map((k) => columns.find((c) => c.key === k)).filter(Boolean);
  if (!cols.length) return null;
  const map = new Map();
  for (const r of rows) {
    const values = cols.map((c) => text(cellValue(c, r)));
    const key = values.join('\u0001');
    if (!map.has(key)) map.set(key, { key, values, rows: [] });
    map.get(key).rows.push(r);
  }
  return [...map.values()].map((g) => ({ ...g, sums: computeTotals(g.rows, columns) }));
}

export function paginate(rows, page, size) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const p = Math.min(Math.max(1, page), pages);
  const start = (p - 1) * size;
  return { page: p, pages, start, end: Math.min(start + size, rows.length), slice: rows.slice(start, start + size) };
}

export function bandsOf(columns) {
  if (!columns.some((c) => c.band)) return null;
  const out = [];
  for (const c of columns) {
    const last = out[out.length - 1];
    if (last && last.band === (c.band || '') ) last.span += 1;
    else out.push({ band: c.band || '', span: 1 });
  }
  return out;
}

export const PAGING_MIN = 50;

const fmtTotal = (v) => (typeof v === 'number' ? Number(v.toFixed(2)).toLocaleString('en-US') : v);

export default function DataGrid({
  columns = [], rows = [], rowKey = 'id', loading = false, error,
  onDetails, detailsLabel = 'Details', rowClassName,
  filterRow = true, columnChooser = true, clearFilters = true,
  totals = false, totalsToggle = false, exportName, exportLabel = 'Export to Excel',
  paging = false, emptyText = 'Nothing to display', toolbar, toolbarRight, hideToolbar = false,
  initialSort, className = '', chooserLabel = 'Show/Hide Columns', keepTest = false, toolbarEnd, hiddenKeys, onHiddenKeys, rightTools = false, rowGroups = false,
  selectable = false, selected: selectedProp, onSelect, groupBy, onShown, isSelectable, onRowClick, groupHint = 'Drag here to set row groups',
  chooserModal = false, exportFile,
}) {
  const [hideTest] = useHideTestData();
  const allRows = rows;
  // "Hide test data" (user menu) leaves sample rows out of every grid.
  rows = useMemo(() => (keepTest ? allRows : withoutTest(allRows, hideTest)), [allRows, keepTest, hideTest]);
  const [sort, setSort] = useState(initialSort || null);
  const [filters, setFilters] = useState({});
  const [ops, setOps] = useState({});
  const [opMenu, setOpMenu] = useState('');
  const [search, setSearch] = useState('');
  const [hiddenState, setHiddenState] = useState(() => new Set(columns.filter((c) => c.hidden).map((c) => c.key)));
  // Hidden columns can be controlled from outside (a COLUMNS cell in a filter strip).
  const hidden = hiddenKeys || hiddenState;
  const setHidden = (fn) => {
    const next = typeof fn === 'function' ? fn(hidden) : fn;
    if (onHiddenKeys) onHiddenKeys(next); else setHiddenState(next);
  };
  const [showTotals, setShowTotals] = useState(Boolean(totals));
  const [chooser, setChooser] = useState(false);
  const [size, setSize] = useState(paging ? paging.pageSize || 10 : 0);
  const [page, setPage] = useState(1);
  const [selState, setSelState] = useState([]);
  const selected = selectedProp || selState;
  const setSelected = (ids) => { if (!selectedProp) setSelState(ids); onSelect?.(ids); };
  const chooserRef = useRef();

  useEffect(() => {
    if (!chooser || chooserModal) return undefined;
    const close = (e) => { if (chooserRef.current && !chooserRef.current.contains(e.target)) setChooser(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [chooser]);

  const visible = columns.filter((c) => !hidden.has(c.key));
  const shown = useMemo(
    () => sortRows(filterRows(rows, columns, filters, search, ops), columns, sort),
    [rows, columns, filters, search, sort, ops],
  );
  useEffect(() => { setPage(1); }, [filters, ops, search, size, rows.length]);
  // Short lists show every row: the "Show N entries" / Search row and the pager
  // only appear once a list reaches PAGING_MIN rows.
  const [groupKeys, setGroupKeys] = useState([]);
  const [folded, setFolded] = useState(() => new Set());
  const fold = (k) => setFolded((f) => { const n = new Set(f); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const [dragOver, setDragOver] = useState(false);
  const groups = groupBy ? groupRows(shown, columns, [groupBy]) : rowGroups ? groupRows(shown, columns, groupKeys) : null;
  useEffect(() => { onShown?.(shown); }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps
  const addGroup = (k) => k && setGroupKeys((g) => (g.includes(k) ? g : [...g, k]));
  // Grouped grids show every row, so groups are never split across pages.
  const usePaging = !groups && Boolean(paging) && (paging.always || rows.length >= PAGING_MIN);
  const pg = usePaging ? paginate(shown, page, size) : null;
  const body = pg ? pg.slice : shown;
  const sums = showTotals ? computeTotals(shown, visible) : null;
  const bands = bandsOf(visible);
  const keyOf = (r, i) => (typeof rowKey === 'function' ? rowKey(r, i) : r?.[rowKey] ?? i);
  const anyFilter = Object.values(filters).some((v) => v && String(v).trim()) || search.trim();
  const lead = (onDetails ? 1 : 0) + (selectable ? 1 : 0);
  const canPick = (r) => !isSelectable || isSelectable(r);
  const selSet = new Set(selected);
  const pageIds = (groups ? shown : body).filter(canPick).map((r, i) => keyOf(r, i));
  const allOn = pageIds.length > 0 && pageIds.every((id) => selSet.has(id));
  const toggleAll = () => setSelected(allOn ? selected.filter((id) => !pageIds.includes(id)) : [...new Set([...selected, ...pageIds])]);
  const toggleOne = (id) => setSelected(selSet.has(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  const selCell = (r, i) => (selectable ? (
    <td className="hj-select-col">
      <input type="checkbox" aria-label="Select row" checked={selSet.has(keyOf(r, i))} disabled={!canPick(r)} onChange={() => toggleOne(keyOf(r, i))} />
    </td>
  ) : null);
  const hc = paging?.hcss;

  function clickSort(col) {
    if (col.sortable === false) return;
    setSort((s) => (s?.key !== col.key ? { key: col.key, dir: 'asc' } : s.dir === 'asc' ? { key: col.key, dir: 'desc' } : null));
  }

  function exportCsv() {
    const cols = visible.map((c) => ({ label: c.label, get: (r) => (c.csv ? c.csv(r) : cellValue(c, r)) }));
    download(exportFile || `${exportName}.csv`, toCsv(shown, cols));
  }

  const showToolbar = !hideToolbar && (clearFilters || columnChooser || totalsToggle || exportName || toolbar || toolbarRight || toolbarEnd);

  return (
    <div className={`hj-grid ${className}`}>
      {showToolbar && (
        <div className={`hj-grid-toolbar${rightTools ? ' right' : ''}`}>
          {rightTools && <span className="hj-grow" />}
          {toolbar}
          {clearFilters && (
            <button type="button" className="hj-link-btn" onClick={() => { setFilters({}); setOps({}); setSearch(''); }} disabled={!anyFilter}>
              <Icon name="funnel" size={12} />Clear Filters
            </button>
          )}
          {columnChooser && (
            <div className="hj-chooser" ref={chooserRef}>
              <button type="button" className="hj-link-btn" aria-expanded={chooser} onClick={() => setChooser((x) => !x)}>
                <Icon name="columns" size={12} />{chooserLabel}
              </button>
              {chooser && chooserModal && (
                <Modal title={chooserLabel} onClose={() => setChooser(false)} className="hj-chooser-modal">
                  <ul className="hj-chooser-list" aria-label="Columns">
                    {columns.filter((c) => c.chooser !== false).map((c) => (
                      <li key={c.key}>
                        <label className="hj-radio">
                          <input type="checkbox" checked={!hidden.has(c.key)}
                            onChange={() => setHidden((h) => { const n = new Set(h); n.has(c.key) ? n.delete(c.key) : n.add(c.key); return n; })} />{c.label || c.key}
                        </label>
                      </li>
                    ))}
                  </ul>
                  <div className="hj-chooser-foot">
                    <button type="button" className="btn hj-btn outline" onClick={() => setChooser(false)}>Close</button>
                  </div>
                </Modal>
              )}
              {chooser && !chooserModal && (
                <div className="hj-chooser-menu" role="menu">
                  {columns.map((c) => (
                    <label key={c.key} className="hj-radio">
                      <input
                        type="checkbox" checked={!hidden.has(c.key)}
                        onChange={() => setHidden((h) => { const n = new Set(h); n.has(c.key) ? n.delete(c.key) : n.add(c.key); return n; })}
                      />{c.label || c.key}
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}
          {totalsToggle && (
            <label className="hj-radio hj-totals-toggle">
              <input type="checkbox" checked={showTotals} onChange={(e) => setShowTotals(e.target.checked)} />Show totals
            </label>
          )}
          <span className="hj-grow" />
          {toolbarRight}
          {exportName && (
            <button type="button" className="hj-link-btn" onClick={exportCsv} disabled={!shown.length}>
              <Icon name="excel" size={12} />{exportLabel}
            </button>
          )}
          {toolbarEnd}
        </div>
      )}

      {rowGroups && (
        <div
          className={`hj-group-bar${dragOver ? ' over' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => { e.preventDefault(); setDragOver(false); addGroup(e.dataTransfer.getData('text/hj-col')); }}
        >
          <Icon name="menu" size={12} />
          {groupKeys.length === 0 && <span className="hj-group-hint">{groupHint}</span>}
          {groupKeys.map((k) => {
            const c = columns.find((x) => x.key === k);
            return (
              <span key={k} className="hj-group-chip">{c?.label || k}
                <button type="button" aria-label={`Stop grouping by ${c?.label || k}`} onClick={() => setGroupKeys((g) => g.filter((x) => x !== k))}>×</button>
              </span>
            );
          })}
          <select className="hj-group-pick" aria-label="Group rows by" value="" onChange={(e) => addGroup(e.target.value)}>
            <option value="">{groupKeys.length ? 'Then by…' : 'or pick a column…'}</option>
            {visible.filter((c) => c.label && !groupKeys.includes(c.key) && !c.num).map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          </select>
        </div>
      )}

      {usePaging && paging.style !== 'grid' && (
        <div className="hj-dt-top">
          <label className="hj-dt-length">{hc ? 'Display' : 'Show'}
            <select value={size} onChange={(e) => setSize(Number(e.target.value))} aria-label="Rows per page">
              {(paging.sizes || [10, 25, 50, 100]).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            {hc ? 'records' : 'entries'}
          </label>
          <label className="hj-dt-search">{hc ? 'Search:' : 'Search'}
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search" />
          </label>
        </div>
      )}

      {error && <p className="error">{String(error)}</p>}

      <div className="hj-grid-scroll">
        <table className="hj-table">
          <thead>
            {bands && (
              <tr className="hj-band-row">
                {lead > 0 && <th colSpan={lead} />}
                {bands.map((b, i) => <th key={i} colSpan={b.span} className={b.band ? 'hj-band' : ''}>{b.band}</th>)}
              </tr>
            )}
            <tr>
              {selectable && (
                <th className="hj-select-col"><input type="checkbox" aria-label="Select all rows on this page" checked={allOn} onChange={toggleAll} /></th>
              )}
              {onDetails && <th className="hj-details-col" aria-label={detailsLabel} />}
              {visible.map((c) => {
                const dir = sort?.key === c.key ? sort.dir : null;
                return (
                  <th
                    key={c.key}
                    className={`${c.num ? 'num' : ''} ${c.sortable === false ? '' : 'sortable'}`}
                    style={c.width ? { width: c.width } : undefined}
                    aria-sort={dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : undefined}
                    onClick={() => clickSort(c)}
                    draggable={rowGroups && !c.num ? true : undefined}
                    onDragStart={rowGroups && !c.num ? (e) => e.dataTransfer.setData('text/hj-col', c.key) : undefined}
                  >
                    <span className="hj-th">
                      {c.label}
                      {c.sortable !== false && (
                        <span className={`hj-sort ${dir || ''}`} aria-hidden="true">
                          {dir === 'asc' ? '▲' : dir === 'desc' ? '▼' : '⇅'}
                        </span>
                      )}
                    </span>
                  </th>
                );
              })}
            </tr>
            {filterRow && (
              <tr className="hj-filter-row">
                {lead > 0 && <th colSpan={lead} />}
                {visible.map((c) => (
                  <th key={c.key}>
                    {c.filterable === false ? null : (
                      <span className="hj-col-filter">
                        {c.filterOps ? (
                          <OpButton col={c} op={ops[c.key] || defaultOp(c)} open={opMenu === c.key}
                            onToggle={() => setOpMenu(opMenu === c.key ? '' : c.key)}
                            onPick={(o) => { setOps((x) => ({ ...x, [c.key]: o })); setOpMenu(''); }} />
                        ) : <Icon name="funnel" size={10} />}
                        <input
                          placeholder="Filter…"
                          aria-label={`Filter ${c.label}`}
                          value={filters[c.key] || ''}
                          onChange={(e) => setFilters((f) => ({ ...f, [c.key]: e.target.value }))}
                        />
                      </span>
                    )}
                  </th>
                ))}
              </tr>
            )}
          </thead>
          <tbody>
            {!loading && groups && groups.map((g) => [
              <tr key={`g:${g.key}`} className="hj-group-row">
                {lead > 0 && <td colSpan={lead} />}
                {visible.map((c, ci) => (
                  <td key={c.key} className={c.num ? 'num' : ''}>
                    {ci === 0 ? (
                      <button type="button" className="hj-group-fold" aria-expanded={!folded.has(g.key)} onClick={() => fold(g.key)}>
                        <span aria-hidden="true">{folded.has(g.key) ? '▸' : '▾'}</span> <b>{g.values.join(' › ') || '(blank)'} <span className="muted">({g.rows.length})</span></b>
                      </button>
                    )
                      : c.key in g.sums ? (c.fmt ? c.fmt(g.sums[c.key]) : fmtTotal(g.sums[c.key])) : ''}
                  </td>
                ))}
              </tr>,
              ...(folded.has(g.key) ? [] : g.rows).map((r, i) => (
                <tr key={`${g.key}:${keyOf(r, i)}`} className={`hj-grouped ${rowClassName ? rowClassName(r) || '' : ''}`}>
                  {selCell(r, i)}
                  {onDetails && <td className="hj-details-col"><button type="button" className="hj-details-btn" title={detailsLabel} aria-label={detailsLabel} onClick={() => onDetails(r)}><Icon name="search" size={13} /></button></td>}
                  {visible.map((c) => <td key={c.key} className={c.num ? 'num' : ''}>{c.render ? c.render(r) : text(cellValue(c, r))}</td>)}
                </tr>
              )),
            ])}
            {!loading && !groups && body.map((r, i) => (
              <tr key={keyOf(r, i)} className={`${rowClassName ? rowClassName(r) || '' : ''}${onRowClick ? ' hj-row-link' : ''}`.trim()}
                onClick={onRowClick ? (e) => { if (!e.target.closest('a,button,input,select,label,textarea')) onRowClick(r); } : undefined}>
                {selCell(r, i)}
                {onDetails && (
                  <td className="hj-details-col">
                    <button type="button" className="hj-details-btn" title={detailsLabel} aria-label={detailsLabel} onClick={() => onDetails(r)}>
                      <Icon name="search" size={13} />
                    </button>
                  </td>
                )}
                {visible.map((c) => (
                  <td key={c.key} className={c.num ? 'num' : ''}>{c.render ? c.render(r) : text(cellValue(c, r))}</td>
                ))}
              </tr>
            ))}
          </tbody>
          {sums && !loading && shown.length > 0 && (
            <tfoot>
              <tr className="hj-totals">
                {lead > 0 && <td colSpan={lead} />}
                {visible.map((c, i) => (
                  <td key={c.key} className={c.num ? 'num' : ''}>{c.key in sums ? (c.fmt ? c.fmt(sums[c.key]) : fmtTotal(sums[c.key])) : i === 0 ? 'Totals' : ''}</td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
        {loading && <Spinner />}
        {!loading && shown.length === 0 && <NothingToDisplay>{emptyText}</NothingToDisplay>}
      </div>

      {pg && paging.style === 'grid' && (
        <div className="hj-dt-bottom hj-grid-pager">
          <div className="hj-size-chips" role="group" aria-label="Rows per page">
            {(paging.sizes || [10, 25, 50, 100]).map((n) => (
              <button key={n} type="button" className={n === size ? 'on' : ''} aria-pressed={n === size} onClick={() => setSize(n)}>{n}</button>
            ))}
          </div>
          <div className="hj-pager" role="navigation" aria-label="Pages">
            <span className="hj-dt-info">{`Page ${pg.page} of ${pg.pages} (${shown.length} items)`}</span>
            <button type="button" disabled={pg.page <= 1} onClick={() => setPage(pg.page - 1)} aria-label="Previous">‹</button>
            {pageList(pg.page, pg.pages).map((n, i) => (n === '…'
              ? <span key={`e${i}`} className="hj-pager-gap">…</span>
              : <button key={n} type="button" className={n === pg.page ? 'on' : ''} aria-current={n === pg.page ? 'page' : undefined} onClick={() => setPage(n)}>{n}</button>))}
            <button type="button" disabled={pg.page >= pg.pages} onClick={() => setPage(pg.page + 1)} aria-label="Next">›</button>
          </div>
        </div>
      )}
      {pg && paging.style !== 'grid' && (
        <div className="hj-dt-bottom">
          <span className="hj-dt-info">
            {shown.length ? `Showing ${pg.start + 1} to ${pg.end} of ${shown.length} entries` : 'Showing 0 to 0 of 0 entries'}
            {shown.length !== rows.length ? ` (filtered from ${rows.length} total entries)` : ''}
          </span>
          <div className="hj-pager" role="navigation" aria-label="Pages">
            <button type="button" disabled={pg.page <= 1} onClick={() => setPage(pg.page - 1)} aria-label={hc ? 'Previous' : undefined}>{hc ? '«' : 'Previous'}</button>
            {pageList(pg.page, pg.pages).map((n, i) => (n === '…'
              ? <span key={`e${i}`} className="hj-pager-gap">…</span>
              : <button key={n} type="button" className={n === pg.page ? 'on' : ''} aria-current={n === pg.page ? 'page' : undefined} onClick={() => setPage(n)}>{n}</button>))}
            <button type="button" disabled={pg.page >= pg.pages} onClick={() => setPage(pg.page + 1)} aria-label={hc ? 'Next' : undefined}>{hc ? '»' : 'Next'}</button>
          </div>
        </div>
      )}
    </div>
  );
}

// The operator button in a filter cell and its small menu.
function OpButton({ col, op, open, onToggle, onPick }) {
  const list = FILTER_OPS[col.filterOps] || FILTER_OPS.text;
  const cur = list.find(([k]) => k === op) || list[0];
  return (
    <span className="hj-op">
      <button type="button" className="hj-op-btn" title={cur[1]} aria-label={`Filter operator for ${col.label}: ${cur[1]}`} aria-expanded={open} onClick={onToggle}>{cur[2]}</button>
      {open && (
        <span className="hj-op-menu" role="menu">
          {list.map(([k, label, sym]) => (
            <button key={k} type="button" role="menuitemradio" aria-checked={k === op} className={k === op ? 'on' : ''} onClick={() => onPick(k)}>
              <b>{sym}</b> {label}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}

export function pageList(page, pages) {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const out = [1];
  const lo = Math.max(2, page - 1);
  const hi = Math.min(pages - 1, page + 1);
  if (lo > 2) out.push('…');
  for (let i = lo; i <= hi; i += 1) out.push(i);
  if (hi < pages - 1) out.push('…');
  out.push(pages);
  return out;
}
