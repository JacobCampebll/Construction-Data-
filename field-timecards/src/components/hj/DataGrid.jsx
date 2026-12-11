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
 * Setup grids (SetupList variants):
 *   col.keyCol    -> HeavyJob's gray frozen key column (Code, Full Name): sticky, shaded.
 *   col.filterSelect -> the filter cell is a "Select… ▾" of the column's values (equals).
 *   toolStyle 'classic' -> boxed toolbar buttons (red Clear Filters, Choose Columns, Export);
 *   toolStyle 'grid'    -> gray header bar with link buttons: Export to Excel · Show/Hide Columns.
 *   filterPlaceholder  -> filter cell placeholder ("Search", "Filter...").
 *   paging.dt -> DataTables words: "Show [10] entries", "Search:", "« ‹ [n] of P › »".
 *   rowAction { label, icon, onClick(row) } -> a right-hand link column (Details, Edit).
 *   searchOnly(row) -> rows that only show once the Search box has text (inactive vendors).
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

// A sort is one { key, dir } or a list of them (HeavyJob's ↑1 ↑2 ↓3: Shift+click adds a key).
export const sortList = (sort) => (Array.isArray(sort) ? sort : sort?.key ? [sort] : []).filter((s) => s?.key);

export function sortRows(rows, columns, sort) {
  const keys = sortList(sort)
    .map((s) => ({ col: columns.find((c) => c.key === s.key), dir: s.dir === 'desc' ? -1 : 1 }))
    .filter((s) => s.col);
  if (!keys.length) return rows;
  return rows
    .map((r, i) => [r, i])
    .sort(([a, ia], [b, ib]) => {
      for (const { col, dir } of keys) {
        const c = compareValues(cellValue(col, a), cellValue(col, b)) * dir;
        if (c) return c;
      }
      return ia - ib;
    })
    .map(([r]) => r);
}

// Click: sort by that column alone (asc → desc → off). Shift+click: add it as the next key,
// or flip / drop it when it is already in the list.
export function nextSort(sort, key, add = false) {
  const list = sortList(sort);
  const at = list.findIndex((s) => s.key === key);
  if (!add) {
    const cur = list.length === 1 && at === 0 ? list[0] : null;
    if (!cur) return [{ key, dir: 'asc' }];
    return cur.dir === 'asc' ? [{ key, dir: 'desc' }] : [];
  }
  if (at < 0) return [...list, { key, dir: 'asc' }];
  if (list[at].dir === 'asc') return list.map((s, i) => (i === at ? { key, dir: 'desc' } : s));
  return list.filter((_, i) => i !== at);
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

/*
 * Nested row groups: one level per key, each { path, col, value, label, rows, sums, children }.
 * path is unique per group at every level (used to fold / unfold).
 */
export function groupTree(rows, columns, keys = [], parent = '') {
  const [first, ...rest] = keys;
  const col = columns.find((c) => c.key === first);
  if (!col) return null;
  const map = new Map();
  for (const r of rows) {
    const v = text(cellValue(col, r));
    if (!map.has(v)) map.set(v, []);
    map.get(v).push(r);
  }
  return [...map.entries()].map(([value, list]) => {
    const path = `${parent}\u0002${first}\u0001${value}`;
    const label = col.groupLabel ? col.groupLabel(list[0]) : value;
    return { path, col, value, label, rows: list, sums: computeTotals(list, columns), children: rest.length ? groupTree(list, columns, rest, path) : null };
  });
}

// Every group path in a tree (Collapse All folds them all).
export function groupPaths(tree) {
  const out = [];
  const walk = (gs) => { for (const g of gs || []) { out.push(g.path); walk(g.children); } };
  walk(tree);
  return out;
}

// Visible rows as tab-separated text (the copy button).
export function toTsv(rows, columns) {
  const clean = (v) => text(v).replace(/[\t\r\n]+/g, ' ');
  return [columns.map((c) => clean(c.label)).join('\t'), ...rows.map((r) => columns.map((c) => clean(c.csv ? c.csv(r) : cellValue(c, r))).join('\t'))].join('\n');
}

const isDateCol = (c) => Boolean(c.date) || c.key === 'work_date';
const opsFor = (c) => (c.filterOps ? FILTER_OPS[c.filterOps] : c.num ? [FILTER_OPS.text[0], ...FILTER_OPS.number] : FILTER_OPS.text);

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
  chooserModal = false, exportFile, variant, initialGroups, rowDetail, pdfTitle, pdfSubtitle, initialFilters, toolMode,
  toolStyle, filterPlaceholder = 'Filter…', rowAction, searchOnly,
}) {
  // variant="hjReport": HeavyJob's report grid (A12–A17): a right-aligned toolbar
  // (Show Totals · Expand All · Collapse All · export menu · copy · Search), header funnels,
  // multi-sort with order numbers, nested row groups and an always-visible search box.
  const hj = variant === 'hjReport';
  const [hideTest] = useHideTestData();
  const allRows = rows;
  // "Hide test data" (user menu) leaves sample rows out of every grid.
  rows = useMemo(() => (keepTest ? allRows : withoutTest(allRows, hideTest)), [allRows, keepTest, hideTest]);
  const [sort, setSort] = useState(() => sortList(initialSort));
  const [filters, setFilters] = useState(() => ({ ...(initialFilters || {}) }));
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
  const [exportMenu, setExportMenu] = useState(false);
  const [toast, setToast] = useState('');
  const [size, setSize] = useState(paging ? paging.pageSize || 10 : 0);
  const [page, setPage] = useState(1);
  const [selState, setSelState] = useState([]);
  const selected = selectedProp || selState;
  const setSelected = (ids) => { if (!selectedProp) setSelState(ids); onSelect?.(ids); };
  const chooserRef = useRef();
  const exportRef = useRef();
  const opRef = useRef();
  const modalChooser = chooserModal || hj;

  useEffect(() => {
    if (!chooser || modalChooser) return undefined;
    const close = (e) => { if (chooserRef.current && !chooserRef.current.contains(e.target)) setChooser(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [chooser]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!exportMenu) return undefined;
    const close = (e) => { if (exportRef.current && !exportRef.current.contains(e.target)) setExportMenu(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [exportMenu]);
  useEffect(() => {
    if (!hj || !opMenu) return undefined;
    const close = (e) => { if (opRef.current && !opRef.current.contains(e.target)) setOpMenu(''); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [hj, opMenu]);
  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(''), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  const visible = columns.filter((c) => !hidden.has(c.key));
  const shown = useMemo(
    () => sortRows(filterRows(searchOnly && !search.trim() ? rows.filter((r) => !searchOnly(r)) : rows, columns, filters, search, ops), columns, sort),
    [rows, columns, filters, search, sort, ops, searchOnly],
  );
  useEffect(() => { setPage(1); }, [filters, ops, search, size, rows.length]);
  // Short lists show every row: the "Show N entries" / Search row and the pager
  // only appear once a list reaches PAGING_MIN rows.
  const [groupKeys, setGroupKeys] = useState(() => (initialGroups || []).filter((k) => columns.some((c) => c.key === k)));
  const [folded, setFolded] = useState(() => new Set());
  const fold = (k) => setFolded((f) => { const n = new Set(f); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const [dragOver, setDragOver] = useState(false);
  const [openDetails, setOpenDetails] = useState(() => new Set());
  // hjReport grids nest one level per grouped column; other grids keep the flat "a › b" groups.
  const tree = !groupBy && rowGroups && hj && groupKeys.length ? groupTree(shown, columns, groupKeys) : null;
  const groups = tree ? null : groupBy ? groupRows(shown, columns, [groupBy]) : rowGroups ? groupRows(shown, columns, groupKeys) : null;
  const grouped = Boolean(tree || groups);
  useEffect(() => { onShown?.(shown); }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps
  const addGroup = (k) => k && setGroupKeys((g) => (g.includes(k) ? g : [...g, k]));
  // Grouped grids show every row, so groups are never split across pages.
  const usePaging = !grouped && Boolean(paging) && (paging.always || rows.length >= PAGING_MIN);
  const pg = usePaging ? paginate(shown, page, size) : null;
  const body = pg ? pg.slice : shown;
  const sums = showTotals ? computeTotals(shown, visible) : null;
  const bands = bandsOf(visible);
  const keyOf = (r, i) => (typeof rowKey === 'function' ? rowKey(r, i) : r?.[rowKey] ?? i);
  const anyFilter = Object.values(filters).some((v) => v && String(v).trim()) || search.trim();
  const lead = (onDetails ? 1 : 0) + (selectable ? 1 : 0) + (rowDetail ? 1 : 0);
  const canPick = (r) => !isSelectable || isSelectable(r);
  const selSet = new Set(selected);
  const pageIds = (grouped ? shown : body).filter(canPick).map((r, i) => keyOf(r, i));
  const allOn = pageIds.length > 0 && pageIds.every((id) => selSet.has(id));
  const toggleAll = () => setSelected(allOn ? selected.filter((id) => !pageIds.includes(id)) : [...new Set([...selected, ...pageIds])]);
  const toggleOne = (id) => setSelected(selSet.has(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  const selCell = (r, i) => (selectable ? (
    <td className="hj-select-col">
      <input type="checkbox" aria-label="Select row" checked={selSet.has(keyOf(r, i))} disabled={!canPick(r)} onChange={() => toggleOne(keyOf(r, i))} />
    </td>
  ) : null);
  const hc = paging?.hcss;
  const dt = paging?.dt;
  const [pageInput, setPageInput] = useState('');
  const keyCols = visible.filter((c) => c.keyCol).map((c) => c.key);
  const keyClass = (c) => (c.keyCol ? ` hj-key-col${c.key === keyCols[keyCols.length - 1] ? ' last' : ''}` : '');
  const selectOptions = (c) => [...new Set(rows.map((r) => text(cellValue(c, r))).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const hasTotals = columns.some((c) => c.total);
  const detailIds = rowDetail ? shown.map((r, i) => [keyOf(r, i), r]).filter(([, r]) => rowDetail(r) != null).map(([k]) => k) : [];
  const canFold = grouped || detailIds.length > 0;

  function clickSort(col, e) {
    if (col.sortable === false) return;
    setSort((s) => nextSort(s, col.key, Boolean(hj && e?.shiftKey)));
  }

  const exportCols = () => visible.map((c) => ({ label: c.label, get: (r) => (c.csv ? c.csv(r) : cellValue(c, r)) }));
  function exportCsv() {
    download(exportFile || `${exportName || 'report'}.csv`, toCsv(shown, exportCols()));
  }
  async function exportPdf() {
    setExportMenu(false);
    const { gridPdf } = await import('../../lib/pdf.js');
    gridPdf?.(pdfTitle || exportName || 'Report', exportCols(), shown, pdfSubtitle || '', `${exportName || 'report'}.pdf`);
  }
  async function copyRows() {
    const tsv = toTsv(shown, visible);
    try { await navigator.clipboard.writeText(tsv); setToast(`Copied ${shown.length} row${shown.length === 1 ? '' : 's'}`); }
    catch { setToast('Copy is not available in this browser'); }
  }
  const expandAll = () => { setFolded(new Set()); setOpenDetails(new Set(detailIds)); };
  const collapseAll = () => { setFolded(new Set(tree ? groupPaths(tree) : (groups || []).map((g) => g.key))); setOpenDetails(new Set()); };

  const chooserList = (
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
  );
  const chooserModalEl = chooser && modalChooser && (
    <Modal title={chooserLabel} onClose={() => setChooser(false)} className="hj-chooser-modal">
      {chooserList}
      <div className="hj-chooser-foot">
        <button type="button" className="btn hj-btn outline" onClick={() => setChooser(false)}>Close</button>
      </div>
    </Modal>
  );

  const showToolbar = !hideToolbar && (hj || clearFilters || columnChooser || totalsToggle || exportName || toolbar || toolbarRight || toolbarEnd);

  // toolMode="pa": Production Analysis's toolbar (B2): ▦ columns, a Show totals switch,
  // ⬇ DOWNLOAD (Excel .csv) and a ⋮ menu (Show/Hide Columns, Export to PDF).
  const paToolbar = (
    <div className="hj-grid-toolbar hj-report-tools hj-pa-tools">
      {toolbar}
      <span className="hj-grow" />
      {toolbarRight}
      <button type="button" className="hj-tool-btn icon" aria-label={chooserLabel} title={chooserLabel} onClick={() => setChooser(true)}>
        <Icon name="columns" size={13} />
      </button>
      {totalsToggle && hasTotals && (
        <label className="hj-switch">
          <input type="checkbox" role="switch" aria-checked={showTotals} checked={showTotals} onChange={() => setShowTotals((x) => !x)} />
          <span className="hj-switch-track" aria-hidden="true" />Show totals
        </label>
      )}
      <button type="button" className="hj-tool-btn hj-download" onClick={exportCsv} disabled={!shown.length}><Icon name="download" size={12} />DOWNLOAD</button>
      <span className="hj-menu-wrap" ref={exportRef}>
        <button type="button" className="hj-tool-btn icon" aria-label="More grid actions" aria-haspopup="menu" aria-expanded={exportMenu} onClick={() => setExportMenu((x) => !x)}>
          <span aria-hidden="true">⋮</span>
        </button>
        {exportMenu && (
          <span className="hj-menu right" role="menu">
            {columnChooser && <button type="button" role="menuitem" onClick={() => { setExportMenu(false); setChooser(true); }}>{chooserLabel}</button>}
            <button type="button" role="menuitem" disabled={!shown.length} onClick={exportPdf}>Export to PDF</button>
          </span>
        )}
      </span>
      {toolbarEnd}
      {chooserModalEl}
    </div>
  );

  const hjToolbar = toolMode === 'pa' ? paToolbar : (
    <div className="hj-grid-toolbar hj-report-tools">
      {toolbar}
      {clearFilters && anyFilter && (
        <button type="button" className="hj-link-btn" onClick={() => { setFilters({}); setOps({}); setSearch(''); }}>
          <Icon name="funnel" size={12} />Clear Filters
        </button>
      )}
      <span className="hj-grow" />
      {toolbarRight}
      {toast && <span className="hj-toast" role="status">{toast}</span>}
      {totalsToggle && hasTotals && (
        <button type="button" className={`hj-tool-btn${showTotals ? ' on' : ''}`} aria-pressed={showTotals} onClick={() => setShowTotals((x) => !x)}>
          <Icon name="menu" size={12} />Show Totals
        </button>
      )}
      <button type="button" className="hj-tool-btn" onClick={expandAll} disabled={!canFold}><Icon name="plus" size={12} />Expand All</button>
      <button type="button" className="hj-tool-btn" onClick={collapseAll} disabled={!canFold}><Icon name="minus" size={12} />Collapse All</button>
      <span className="hj-menu-wrap" ref={exportRef}>
        <button type="button" className="hj-tool-btn icon" aria-label="Export" title="Export" aria-haspopup="menu" aria-expanded={exportMenu} onClick={() => setExportMenu((x) => !x)}>
          <Icon name="excel" size={13} /><span aria-hidden="true">▾</span>
        </button>
        {exportMenu && (
          <span className="hj-menu right" role="menu">
            <button type="button" role="menuitem" disabled={!shown.length} onClick={() => { setExportMenu(false); exportCsv(); }}>Export to Excel (.csv)</button>
            <button type="button" role="menuitem" disabled={!shown.length} onClick={exportPdf}>Export to PDF</button>
            {columnChooser && <button type="button" role="menuitem" onClick={() => { setExportMenu(false); setChooser(true); }}>{chooserLabel}…</button>}
          </span>
        )}
      </span>
      <button type="button" className="hj-tool-btn icon" aria-label="Copy rows" title="Copy the rows (paste into Excel)" onClick={copyRows} disabled={!shown.length}>
        <Icon name="copy" size={13} />
      </button>
      <label className="hj-tool-search">
        <Icon name="search" size={12} />
        <input type="search" placeholder="Search…" aria-label="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
      </label>
      {toolbarEnd}
      {chooserModalEl}
    </div>
  );

  // One group header row, then (unless folded) its sub-groups or rows.
  const renderTree = (gs, depth) => (gs || []).flatMap((g) => {
    const isFolded = folded.has(g.path);
    // The group label spans the leading columns up to the first one that shows a subtotal.
    let labelSpan = 1;
    while (labelSpan < visible.length && !(showTotals && visible[labelSpan].key in g.sums)) labelSpan += 1;
    const head = (
      <tr key={`g:${g.path}`} className={`hj-group-row depth-${depth}`}>
        {lead > 0 && <td colSpan={lead} />}
        {visible.map((c, ci) => (ci > 0 && ci < labelSpan ? null : (
          <td key={c.key} className={c.num ? 'num' : ''} colSpan={ci === 0 ? labelSpan : undefined}>
            {ci === 0 ? (
              <button type="button" className="hj-group-fold" style={{ paddingLeft: `${depth * 1.1}rem` }} aria-expanded={!isFolded} onClick={() => fold(g.path)}>
                <span aria-hidden="true">{isFolded ? '▸' : '▾'}</span> <b>{g.col.label}: {g.label || '(blank)'} <span className="muted">({g.rows.length})</span></b>
              </button>
            )
              : showTotals && c.key in g.sums ? (c.fmt ? c.fmt(g.sums[c.key]) : fmtTotal(g.sums[c.key])) : ''}
          </td>
        )))}
      </tr>
    );
    if (isFolded) return [head];
    return [head, ...(g.children ? renderTree(g.children, depth + 1) : g.rows.flatMap((r, i) => rowEls(r, i, `${g.path}:`, 'hj-grouped')))];
  });

  function rowEls(r, i, prefix = '', extra = '') {
    const k = keyOf(r, i);
    const detail = rowDetail ? rowDetail(r) : null;
    const isOpen = detail != null && openDetails.has(k);
    const out = [(
      <tr key={`${prefix}${k}`} className={`${extra} ${rowClassName ? rowClassName(r) || '' : ''}${onRowClick ? ' hj-row-link' : ''}`.trim()}
        onClick={onRowClick ? (e) => { if (!e.target.closest('a,button,input,select,label,textarea')) onRowClick(r); } : undefined}>
        {rowDetail && (
          <td className="hj-details-col">
            {detail != null && (
              <button type="button" className="hj-row-toggle" aria-expanded={isOpen} aria-label={isOpen ? 'Hide detail' : 'Show detail'}
                onClick={() => setOpenDetails((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; })}>{isOpen ? '−' : '+'}</button>
            )}
          </td>
        )}
        {selCell(r, i)}
        {onDetails && (
          <td className="hj-details-col">
            <button type="button" className="hj-details-btn" title={detailsLabel} aria-label={detailsLabel} onClick={() => onDetails(r)}>
              <Icon name="search" size={13} />
            </button>
          </td>
        )}
        {visible.map((c) => (
          <td key={c.key} className={`${c.num ? 'num' : ''}${keyClass(c)}`.trim() || undefined}>{c.render ? c.render(r) : text(cellValue(c, r))}</td>
        ))}
        {rowAction && (
          <td className="hj-action-col">
            <button type="button" className="hj-row-action" onClick={() => rowAction.onClick(r)}>
              {rowAction.icon && <Icon name={rowAction.icon} size={12} />}{rowAction.label}
            </button>
          </td>
        )}
      </tr>
    )];
    if (isOpen) out.push(<tr key={`${prefix}${k}:detail`} className="hj-row-detail"><td colSpan={lead + visible.length + (rowAction ? 1 : 0)}>{detail}</td></tr>);
    return out;
  }

  return (
    <div className={`hj-grid ${hj ? 'hj-grid-report ' : ''}${className}`}>
      {showToolbar && hj && hjToolbar}
      {showToolbar && !hj && toolStyle === 'grid' && (
        <div className="hj-grid-toolbar hj-grid-headbar">
          {toolbar}
          <span className="hj-grow" />
          {toolbarRight}
          {exportName && (
            <button type="button" className="hj-link-btn plain" onClick={exportCsv} disabled={!shown.length}>
              <Icon name="excel" size={12} />{exportLabel}
            </button>
          )}
          {columnChooser && (
            <div className="hj-chooser" ref={chooserRef}>
              <button type="button" className="hj-link-btn plain" aria-expanded={chooser} onClick={() => setChooser((x) => !x)}>
                <Icon name="columns" size={12} />{chooserLabel}
              </button>
              {chooser && (
                <div className="hj-chooser-menu right" role="menu">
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
          {toolbarEnd}
        </div>
      )}
      {showToolbar && !hj && toolStyle !== 'grid' && (
        <div className={`hj-grid-toolbar${rightTools ? ' right' : ''}${toolStyle === 'classic' ? ' classic' : ''}`}>
          {rightTools && <span className="hj-grow" />}
          {toolbar}
          {clearFilters && (
            <button type="button" className={toolStyle === 'classic' ? 'hj-box-btn danger' : 'hj-link-btn'} onClick={() => { setFilters({}); setOps({}); setSearch(''); }} disabled={!anyFilter}>
              <Icon name="funnel" size={12} />Clear Filters
            </button>
          )}
          {columnChooser && (
            <div className="hj-chooser" ref={chooserRef}>
              <button type="button" className={toolStyle === 'classic' ? 'hj-box-btn' : 'hj-link-btn'} aria-expanded={chooser} onClick={() => setChooser((x) => !x)}>
                <Icon name="columns" size={12} />{chooserLabel}
              </button>
              {chooserModalEl}
              {chooser && !modalChooser && (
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
          {toolStyle !== 'classic' && <span className="hj-grow" />}
          {toolbarRight}
          {exportName && (
            <button type="button" className={toolStyle === 'classic' ? 'hj-box-btn' : 'hj-link-btn'} onClick={exportCsv} disabled={!shown.length}>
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
          {!hj && <Icon name="menu" size={12} />}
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
          <label className="hj-dt-length">{hc && !dt ? 'Display' : 'Show'}
            <select value={size} onChange={(e) => setSize(Number(e.target.value))} aria-label="Rows per page">
              {(paging.sizes || [10, 25, 50, 100]).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            {hc && !dt ? 'records' : 'entries'}
          </label>
          {!hj && (
            <label className="hj-dt-search">{hc || dt ? 'Search:' : 'Search'}
              <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search" />
            </label>
          )}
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
              {rowDetail && <th className="hj-details-col" aria-label="Detail" />}
              {selectable && (
                <th className="hj-select-col"><input type="checkbox" aria-label="Select all rows on this page" checked={allOn} onChange={toggleAll} /></th>
              )}
              {onDetails && <th className="hj-details-col" aria-label={detailsLabel} />}
              {visible.map((c) => {
                const list = sort;
                const at = list.findIndex((s) => s.key === c.key);
                const dir = at >= 0 ? list[at].dir : null;
                const filtered = Boolean(filters[c.key] && String(filters[c.key]).trim());
                const canFilter = hj && filterRow && c.filterable !== false;
                return (
                  <th
                    key={c.key}
                    className={`${c.num ? 'num' : ''} ${c.sortable === false ? '' : 'sortable'}${keyClass(c)}`}
                    style={c.width ? { width: c.width } : undefined}
                    title={c.title || (hj && c.sortable !== false ? 'Click to sort; Shift+click to add a sort' : undefined)}
                    aria-sort={at === 0 ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}
                    onClick={(e) => clickSort(c, e)}
                    draggable={rowGroups && !c.num ? true : undefined}
                    onDragStart={rowGroups && !c.num ? (e) => e.dataTransfer.setData('text/hj-col', c.key) : undefined}
                  >
                    <span className="hj-th">
                      {c.label}
                      {hj ? (dir && (
                        <span className={`hj-sort ${dir}`} aria-label={`sorted ${dir === 'asc' ? 'ascending' : 'descending'}${list.length > 1 ? `, order ${at + 1}` : ''}`}>
                          {dir === 'asc' ? '↑' : '↓'}{at + 1}
                        </span>
                      )) : c.sortable !== false && (
                        <span className={`hj-sort ${dir || ''}`} aria-hidden="true">
                          {dir === 'asc' ? '▲' : dir === 'desc' ? '▼' : '⇅'}
                        </span>
                      )}
                      {canFilter && (
                        <span className="hj-th-funnel-wrap" ref={opMenu === c.key ? opRef : undefined}>
                          <button type="button" className={`hj-th-funnel${filtered ? ' on' : ''}`} aria-label={`Filter options for ${c.label}`} aria-expanded={opMenu === c.key}
                            onClick={(e) => { e.stopPropagation(); setOpMenu(opMenu === c.key ? '' : c.key); }}>
                            <Icon name="funnel" size={10} />
                          </button>
                          {opMenu === c.key && (
                            <span className="hj-op-menu" role="menu" onClick={(e) => e.stopPropagation()}>
                              {opsFor(c).map(([k, label, sym]) => {
                                const cur = (ops[c.key] || defaultOp(c)) === k;
                                return (
                                  <button key={k} type="button" role="menuitemradio" aria-checked={cur} className={cur ? 'on' : ''}
                                    onClick={() => { setOps((x) => ({ ...x, [c.key]: k })); setOpMenu(''); }}>
                                    <b>{sym}</b> {label}
                                  </button>
                                );
                              })}
                              <button type="button" role="menuitem" onClick={() => { setFilters((f) => ({ ...f, [c.key]: '' })); setOps((x) => { const n = { ...x }; delete n[c.key]; return n; }); setOpMenu(''); }}>
                                <b>×</b> Clear
                              </button>
                            </span>
                          )}
                        </span>
                      )}
                    </span>
                  </th>
                );
              })}
              {rowAction && <th className="hj-action-col" aria-label={rowAction.label} />}
            </tr>
            {filterRow && (
              <tr className="hj-filter-row">
                {lead > 0 && <th colSpan={lead} />}
                {visible.map((c) => (
                  <th key={c.key} className={keyClass(c).trim() || undefined}>
                    {c.filterable === false ? null : c.filterSelect && !hj ? (
                      <span className="hj-col-filter">
                        <select aria-label={`Filter ${c.label}`} value={filters[c.key] || ''}
                          onChange={(e) => { const v = e.target.value; setFilters((f) => ({ ...f, [c.key]: v })); setOps((x) => ({ ...x, [c.key]: 'equals' })); }}>
                          <option value="">Select…</option>
                          {selectOptions(c).map((v) => <option key={v} value={v}>{v}</option>)}
                        </select>
                      </span>
                    ) : hj ? (
                      <span className="hj-col-filter">
                        <Icon name="search" size={10} />
                        <input
                          aria-label={`Filter ${c.label}`}
                          value={filters[c.key] || ''}
                          onChange={(e) => setFilters((f) => ({ ...f, [c.key]: e.target.value }))}
                        />
                        {isDateCol(c) && <DateFilter label={c.label} value={filters[c.key] || ''}
                          onPick={(d) => { setFilters((f) => ({ ...f, [c.key]: d })); setOps((x) => ({ ...x, [c.key]: 'equals' })); }} />}
                      </span>
                    ) : (
                      <span className="hj-col-filter">
                        {c.filterOps ? (
                          <OpButton col={c} op={ops[c.key] || defaultOp(c)} open={opMenu === c.key}
                            onToggle={() => setOpMenu(opMenu === c.key ? '' : c.key)}
                            onPick={(o) => { setOps((x) => ({ ...x, [c.key]: o })); setOpMenu(''); }} />
                        ) : <Icon name="funnel" size={10} />}
                        <input
                          placeholder={filterPlaceholder}
                          aria-label={`Filter ${c.label}`}
                          value={filters[c.key] || ''}
                          onChange={(e) => setFilters((f) => ({ ...f, [c.key]: e.target.value }))}
                        />
                      </span>
                    )}
                  </th>
                ))}
                {rowAction && <th />}
              </tr>
            )}
          </thead>
          <tbody>
            {!loading && tree && renderTree(tree, 0)}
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
                      : (!hj || showTotals) && c.key in g.sums ? (c.fmt ? c.fmt(g.sums[c.key]) : fmtTotal(g.sums[c.key])) : ''}
                  </td>
                ))}
              </tr>,
              ...(folded.has(g.key) ? [] : g.rows).flatMap((r, i) => rowEls(r, i, `${g.key}:`, 'hj-grouped')),
            ])}
            {!loading && !grouped && body.flatMap((r, i) => rowEls(r, i))}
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
      {pg && dt && (
        <div className="hj-dt-bottom">
          <span className="hj-dt-info">
            {shown.length ? `Showing ${pg.start + 1} to ${pg.end} of ${shown.length} entries` : 'Showing 0 to 0 of 0 entries'}
            {shown.length !== rows.length ? ` (filtered from ${rows.length} total entries)` : ''}
          </span>
          <div className="hj-pager hj-dt-pager" role="navigation" aria-label="Pages">
            <button type="button" disabled={pg.page <= 1} onClick={() => setPage(1)} aria-label="First page">«</button>
            <button type="button" disabled={pg.page <= 1} onClick={() => setPage(pg.page - 1)} aria-label="Previous page">‹</button>
            <input
              className="hj-page-input" aria-label="Page" inputMode="numeric" value={pageInput || String(pg.page)}
              onChange={(e) => setPageInput(e.target.value.replace(/\D/g, ''))}
              onBlur={() => { if (pageInput) setPage(Number(pageInput)); setPageInput(''); }}
              onKeyDown={(e) => { if (e.key === 'Enter') { if (pageInput) setPage(Number(pageInput)); setPageInput(''); } }}
            />
            <span className="hj-pager-of">of {pg.pages}</span>
            <button type="button" disabled={pg.page >= pg.pages} onClick={() => setPage(pg.page + 1)} aria-label="Next page">›</button>
            <button type="button" disabled={pg.page >= pg.pages} onClick={() => setPage(pg.pages)} aria-label="Last page">»</button>
          </div>
        </div>
      )}
      {pg && paging.style !== 'grid' && !dt && (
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

// The 📅 button in a date column's filter cell: picks one date (equals).
function DateFilter({ label, value, onPick }) {
  const ref = useRef();
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '';
  return (
    <span className="hj-date-filter">
      <button type="button" className="hj-date-cal" aria-label={`Pick a date for ${label}`}
        onClick={(e) => { e.stopPropagation(); try { ref.current?.showPicker?.(); } catch { ref.current?.focus(); } }}>
        <Icon name="calendar" size={10} />
      </button>
      <input ref={ref} type="date" tabIndex={-1} aria-label={`${label} date`} className="hj-date-filter-input" value={iso} onChange={(e) => onPick(e.target.value)} />
    </span>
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
