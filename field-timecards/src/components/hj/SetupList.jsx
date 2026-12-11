import { useState } from 'react';
import Breadcrumb from './Breadcrumb.jsx';
import DataGrid from './DataGrid.jsx';
import { AddButton, ImportButton } from './Buttons.jsx';
import MenuButton from './MenuButton.jsx';
import Icon from './Icon.jsx';

export const ACTIVE_OPTIONS = [['active', 'Show ACTIVE'], ['inactive', 'Show INACTIVE'], ['all', 'Show ALL']];

// Rows kept by the Show ACTIVE select. Rows without an active flag always show.
export function filterActive(rows, mode, isActive = (r) => r.active !== false) {
  if (mode === 'all') return rows;
  return rows.filter((r) => (mode === 'inactive' ? !isActive(r) : isActive(r)));
}

/*
 * Standard setup list (HeavyJob 26/32): optional breadcrumb, filled "+ Add X",
 * outlined "Import X" (a menu when there is a CSV template), then a DataGrid.
 * Explanatory notes sit behind a ? next to the buttons.
 *
 * variant picks the HeavyJob grid generation the page uses (A6):
 *   classic    (Employee List, Equipment List): boxed toolbar buttons at the right, in order
 *              Clear Filters · Choose Columns · Export to Excel, then Show [ACTIVE ▾] <plural>;
 *              filter cells read "Search"; magnifier Details column.
 *   grid       (Pay Classes, Job List, job tabs…): Show [Active ▾] <plural> on its own row above
 *              the grid; inside, a gray header bar with Export to Excel · Show/Hide Columns
 *              (no Clear Filters); filter cells "Filter..." with an operator icon.
 *   datatables (Rates lists, Workers' Comp, Vendor List, Hour Codes): Show [10 ▾] entries ·
 *              Search:, sort icons, "Showing 1 to N of M entries" and « ‹ [n] of P › »; no
 *              Choose Columns / Export; a right-hand link column (rowAction: Details or Edit).
 * rowInvalid(row) marks a row HeavyJob would flag (red left bar).
 * gridOptions: extra DataGrid props a page needs (T&M lists toggle the filter row with Use Filter).
 */
export const SETUP_VARIANTS = ['classic', 'grid', 'datatables'];

export default function SetupList({
  noun, plural, trail, icon,
  onAdd, onImport, addLabel, importLabel, actions,
  columns, rows = [], loading, error, onDetails, rowKey, rowClassName,
  activeFilter = true, active: activeProp, onActiveChange, isActive,
  exportName, notes, help, toolbar, paging, head, chooserLabel, children,
  onTemplate, variant = 'classic', rowInvalid, rowAction, initialSort, emptyText, headRight, gridOptions,
}) {
  const [activeState, setActiveState] = useState('active');
  const active = activeProp ?? activeState;
  const setActive = (v) => { if (activeProp == null) setActiveState(v); onActiveChange?.(v); };
  const shown = activeFilter ? filterActive(rows, active, isActive) : rows;
  const v = SETUP_VARIANTS.includes(variant) ? variant : 'classic';
  const words = (plural || noun || '').toLowerCase();
  const showSelect = activeFilter && (
    <label className="hj-active-label">Show
      <select className="hj-active-select" value={active} onChange={(e) => setActive(e.target.value)} aria-label="Show active or inactive">
        {ACTIVE_OPTIONS.map(([k, l]) => <option key={k} value={k}>{v === 'classic' ? l.replace(/^Show /, '') : l.replace(/^Show (\w)(\w+)/, (m, a, b) => a + b.toLowerCase())}</option>)}
      </select>
      {words}
    </label>
  );
  // grid / datatables: operator icon in every filter cell (text or number).
  const cols = v === 'grid' ? columns.map((c) => (c.filterOps || c.filterSelect ? c : { ...c, filterOps: c.num ? 'number' : 'text' })) : columns;
  const cls = (r) => [rowClassName ? rowClassName(r) : '', rowInvalid && rowInvalid(r) ? 'invalid' : ''].filter(Boolean).join(' ');
  const gridProps = v === 'classic'
    ? { toolStyle: 'classic', rightTools: true, filterPlaceholder: 'Search', chooserLabel: chooserLabel || 'Choose Columns', toolbarEnd: showSelect, paging }
    : v === 'grid'
      ? { toolStyle: 'grid', clearFilters: false, filterPlaceholder: 'Filter...', chooserLabel: chooserLabel || 'Show/Hide Columns', paging }
      : {
        clearFilters: false, columnChooser: false, filterRow: false, chooserLabel: chooserLabel || 'Show/Hide Columns',
        paging: { pageSize: 10, sizes: [10, 25, 50, 100], ...(paging || {}), always: true, dt: true },
        rowAction: rowAction || (onDetails ? { label: 'Details', icon: 'search', onClick: onDetails } : undefined),
      };

  return (
    <section className={`hj-setup-list hj-setup-${v}`}>
      {trail && <Breadcrumb trail={trail} icon={icon} />}
      <div className="hj-setup-head">
        <div className="hj-setup-actions">
          {onAdd && <AddButton onClick={onAdd}>{addLabel || `Add ${noun}`}</AddButton>}
          {onImport && !onTemplate && <ImportButton onClick={onImport}>{importLabel || `Import ${plural || noun}`}</ImportButton>}
          {onImport && onTemplate && (
            <MenuButton
              className="hj-import-menu" align="left" icon="cloud"
              label={importLabel || `Import ${plural || noun}`}
              items={[
                { key: 'import', label: 'Import from CSV…', icon: 'cloud', onClick: onImport },
                { key: 'template', label: 'Download CSV template', icon: 'download', onClick: onTemplate },
              ]}
            />
          )}
          {actions}
          {help && <span className="hj-help-tip" title={help} aria-label={help} role="img"><Icon name="help" size={15} /></span>}
        </div>
        {headRight}
      </div>
      {v !== 'classic' && showSelect && <div className="hj-show-row">{showSelect}</div>}
      {head}
      {notes}
      <DataGrid
        columns={cols}
        rows={shown}
        rowKey={rowKey}
        loading={loading}
        error={error}
        onDetails={v === 'datatables' ? undefined : onDetails}
        rowClassName={cls}
        exportName={v === 'datatables' ? undefined : exportName || (plural || noun || 'list').toLowerCase().replace(/\s+/g, '_')}
        toolbar={toolbar}
        initialSort={initialSort}
        emptyText={emptyText}
        className="hj-setup-grid"
        {...gridProps}
        {...(gridOptions || {})}
      />
      {children}
    </section>
  );
}
