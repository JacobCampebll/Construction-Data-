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
 * outlined "Import X" (a menu when there is a CSV template), then a DataGrid with
 * a magnifier Details column and a right-aligned toolbar:
 * Clear Filters | Choose Columns | Export to Excel | Show ACTIVE ▾ <plural>.
 * Explanatory notes sit behind a ? next to the buttons.
 */
export default function SetupList({
  noun, plural, trail, icon,
  onAdd, onImport, addLabel, importLabel, actions,
  columns, rows = [], loading, error, onDetails, rowKey, rowClassName,
  activeFilter = true, active: activeProp, onActiveChange, isActive,
  exportName, notes, help, toolbar, paging, head, chooserLabel = 'Choose Columns', children,
  onTemplate,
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
        toolbarEnd={activeFilter && (
          <label className="hj-active-label">Show
            <select className="hj-active-select" value={active} onChange={(e) => setActive(e.target.value)} aria-label="Show active or inactive">
              {ACTIVE_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l.replace(/^Show /, '')}</option>)}
            </select>
            {(plural || noun || '').toLowerCase()}
          </label>
        )}
        paging={paging}
        chooserLabel={chooserLabel}
        className="hj-setup-grid"
      />
      {children}
    </section>
  );
}
