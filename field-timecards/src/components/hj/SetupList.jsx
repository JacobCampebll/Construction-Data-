import { useState } from 'react';
import Breadcrumb from './Breadcrumb.jsx';
import DataGrid from './DataGrid.jsx';
import { AddButton, ImportButton } from './Buttons.jsx';

export const ACTIVE_OPTIONS = [['active', 'Show ACTIVE'], ['inactive', 'Show INACTIVE'], ['all', 'Show ALL']];

// Rows kept by the Show ACTIVE select. Rows without an active flag always show.
export function filterActive(rows, mode, isActive = (r) => r.active !== false) {
  if (mode === 'all') return rows;
  return rows.filter((r) => (mode === 'inactive' ? !isActive(r) : isActive(r)));
}

/*
 * Standard setup list: optional breadcrumb, blue "+ Add X", outlined "Import X",
 * orange Show ACTIVE select on the right, then a DataGrid with a magnifier
 * Details column at the left and Clear Filters / Choose Columns / Export to Excel.
 */
export default function SetupList({
  noun, plural, trail, icon,
  onAdd, onImport, addLabel, importLabel, actions,
  columns, rows = [], loading, error, onDetails, rowKey, rowClassName,
  activeFilter = true, active: activeProp, onActiveChange, isActive,
  exportName, notes, toolbar, paging, head, chooserLabel = 'Choose Columns', children,
}) {
  const [activeState, setActiveState] = useState('active');
  const active = activeProp ?? activeState;
  const setActive = (v) => { if (activeProp == null) setActiveState(v); onActiveChange?.(v); };
  const shown = activeFilter ? filterActive(rows, active, isActive) : rows;

  return (
    <section className="hj-setup-list">
      {trail && <Breadcrumb trail={trail} icon={icon} />}
      <div className="hj-setup-head">
        <div className="hj-setup-actions">
          {onAdd && <AddButton onClick={onAdd}>{addLabel || `Add ${noun}`}</AddButton>}
          {onImport && <ImportButton onClick={onImport}>{importLabel || `Import ${plural || noun}`}</ImportButton>}
          {actions}
        </div>
        {activeFilter && (
          <select className="hj-active-select" value={active} onChange={(e) => setActive(e.target.value)} aria-label="Show active or inactive">
            {ACTIVE_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        )}
      </div>
      {head}
      {notes}
      <DataGrid
        columns={columns}
        rows={shown}
        rowKey={rowKey}
        loading={loading}
        error={error}
        onDetails={onDetails}
        rowClassName={rowClassName}
        exportName={exportName || (plural || noun || 'list').toLowerCase().replace(/\s+/g, '_')}
        toolbar={toolbar}
        paging={paging}
        chooserLabel={chooserLabel}
        className="hj-setup-grid"
      />
      {children}
    </section>
  );
}
