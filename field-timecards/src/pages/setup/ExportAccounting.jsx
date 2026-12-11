import { useEffect, useRef, useState } from 'react';
import { ErrorNote } from '../../components/ui.jsx';
import { useSession } from '../../lib/session.jsx';
import Icon from '../../components/hj/Icon.jsx';
import { useSettings } from '../Admin.jsx';
import { DEFAULT_COST_FORMAT } from '../../lib/costExport.js';
import {
  PAYROLL_FIELDS, PAYROLL_GROUPS, COST_FIELD_DEFS, COST_GROUPS, FIXED_GROUP,
  groupColumns, addFields, addFixed, removeColumn, updateColumn, moveColumn,
  checkPayrollFormat, checkCostFormat, withColumns,
} from '../../lib/exportMap.js';

export const TEMPLATES = [['viewpoint', 'Viewpoint CS Accounting Template']];

/*
 * The two layouts this screen edits. Both are saved exactly as before:
 *   Accounting Fields -> setting payroll_format   (payroll file, built by create_payroll_batch)
 *   Hours             -> setting cost_export_format (job cost hours and costs file, Cost export)
 */
export const LAYOUTS = {
  fields: { key: 'payroll_format', label: 'Accounting Fields', defs: PAYROLL_FIELDS, groups: PAYROLL_GROUPS, check: checkPayrollFormat, fallback: { delimiter: ',', header: true, date_format: 'MM/DD/YYYY', extension: '.csv', columns: [] } },
  hours: { key: 'cost_export_format', label: 'Hours', defs: COST_FIELD_DEFS, groups: COST_GROUPS, check: checkCostFormat, fallback: DEFAULT_COST_FORMAT },
};

// Export to Accounting: field mapping for the payroll and cost (hours) files.
export default function ExportAccounting() {
  const st = useSettings();
  const [tab, setTab] = useState('fields');
  const [template, setTemplate] = useState('viewpoint');
  if (!st.s) return <section className="panel"><ErrorNote error={st.error} /></section>;
  return (
    <section className="panel stack ea">
      <div className="ea-top">
        <label>Accounting System Template
          <select aria-label="Accounting System Template" value={template} onChange={(e) => setTemplate(e.target.value)}>
            {TEMPLATES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <span className="ea-primary" title="This template builds the payroll and cost export files."><Icon name="check" size={13} />Primary template</span>
      </div>
      <div className="hj-tabs folder" role="tablist" aria-label="Mapping">
        {Object.entries(LAYOUTS).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l.label}</button>
        ))}
      </div>
      <MappingEditor key={tab} layout={LAYOUTS[tab]} saved={st.s[LAYOUTS[tab].key]} st={st} />
    </section>
  );
}

function TemplateOptions({ format, setFormat, isCost, onReset }) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState(false);
  const ref = useRef();
  useEffect(() => {
    if (!open) return undefined;
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);
  const set = (k, v) => setFormat({ ...format, [k]: v });
  return (
    <>
      <div className="ea-menu" ref={ref}>
        <button type="button" className="btn hj-btn outline" aria-expanded={open} onClick={() => setOpen(!open)}>Template Options ▾</button>
        {open && (
          <ul className="ea-menu-list" role="menu">
            <li><button type="button" role="menuitem" onClick={() => { setFile(!file); setOpen(false); }}>{file ? 'Hide file settings' : 'File settings'}</button></li>
            {isCost && <li><button type="button" role="menuitem" onClick={() => { onReset(); setOpen(false); }}>Reset to the standard layout</button></li>}
          </ul>
        )}
      </div>
      {file && (
        <div className="ea-file grid3" aria-label="File settings">
          <label>Delimiter<input value={format.delimiter ?? ','} onChange={(e) => set('delimiter', e.target.value)} maxLength={3} /></label>
          <label>Date format<input value={format.date_format ?? 'MM/DD/YYYY'} onChange={(e) => set('date_format', e.target.value)} /></label>
          <label>File extension<input value={format.extension ?? '.csv'} onChange={(e) => set('extension', e.target.value)} /></label>
          <label className="check"><input type="checkbox" checked={format.header !== false} onChange={(e) => set('header', e.target.checked)} /> Header row</label>
          {isCost && (
            <label>Group by
              <select value={format.group_by || 'job_cost_code'} onChange={(e) => set('group_by', e.target.value)}>
                <option value="job_cost_code">Job and cost code</option>
                <option value="job_cost_code_day">Job, cost code and day</option>
              </select>
            </label>
          )}
        </div>
      )}
    </>
  );
}

export function MappingEditor({ layout, saved, st }) {
  const { isAdmin } = useSession() || {};
  const isCost = layout.key === 'cost_export_format';
  const start = saved && typeof saved === 'object' ? saved : layout.fallback;
  const [format, setFormat] = useState(start);
  const [cols, setCols] = useState(() => (Array.isArray(start.columns) ? start.columns : []));
  const [picking, setPicking] = useState(false);
  const [ordering, setOrdering] = useState(false);
  const [picked, setPicked] = useState([]);
  const [fixed, setFixed] = useState({ header: '', value: '' });
  const [json, setJson] = useState('');
  const [problem, setProblem] = useState('');
  const groups = groupColumns(cols, layout.defs, layout.groups);
  const current = withColumns(format, cols);
  const dirty = JSON.stringify(current) !== JSON.stringify(start);

  useEffect(() => { setJson(JSON.stringify(current, null, 2)); }, [JSON.stringify(current)]); // eslint-disable-line react-hooks/exhaustive-deps

  function save(next = current) {
    const p = layout.check(next);
    setProblem(p);
    if (p) return;
    st.put(layout.key, next);
  }
  function applyJson() {
    try {
      const v = JSON.parse(json);
      const p = layout.check(v);
      if (p) { setProblem(p); return; }
      setFormat(v); setCols(v.columns); setProblem('');
    } catch (e) { setProblem(`Advanced JSON: ${e.message}`); }
  }

  return (
    <div className="stack">
      <div className="ea-top">
        <TemplateOptions format={format} setFormat={setFormat} isCost={isCost} onReset={() => { setFormat(DEFAULT_COST_FORMAT); setCols(DEFAULT_COST_FORMAT.columns); }} />
        <button type="button" className="btn hj-btn primary" onClick={() => setPicking(!picking)}><Icon name="plus" size={12} />Select Fields</button>
        <button type="button" className={`btn hj-btn outline${ordering ? ' on' : ''}`} aria-pressed={ordering} onClick={() => setOrdering(!ordering)}>
          <Icon name="pencil" size={12} />{ordering ? 'Done editing' : 'Edit order'}
        </button>
      </div>
      <p className="small muted">
        {isCost
          ? 'Columns of the job cost hours and costs file (Cost export), in file order.'
          : 'Columns of the payroll file sent to accounting (Payroll), in file order.'}{' '}
        Accounting Field is the column heading in the file; Description is what fills it.
        Use Edit order to rename fields or change their order.
      </p>
      {picking && (
        <fieldset className="ea-picker">
          <legend>Select fields to add</legend>
          <div className="ea-pick">
            {layout.defs.map((d) => (
              <label key={d.field}>
                <input type="checkbox" checked={picked.includes(d.field)} onChange={() => setPicked(picked.includes(d.field) ? picked.filter((x) => x !== d.field) : [...picked, d.field])} />
                {d.label} <span className="muted small">({d.group})</span>
              </label>
            ))}
          </div>
          <div className="filter-row">
            <label>Fixed value field<input placeholder="Accounting field, e.g. Company" value={fixed.header} onChange={(e) => setFixed({ ...fixed, header: e.target.value })} /></label>
            <label>Value<input placeholder="e.g. 1" value={fixed.value} onChange={(e) => setFixed({ ...fixed, value: e.target.value })} /></label>
          </div>
          <div className="actions">
            <button type="button" className="btn primary" disabled={!picked.length && !fixed.header.trim()} onClick={() => {
              let next = addFields(cols, picked, layout.defs);
              if (fixed.header.trim()) next = addFixed(next, fixed.header.trim(), fixed.value);
              setCols(next); setPicked([]); setFixed({ header: '', value: '' }); setPicking(false);
            }}>Add</button>
            <button type="button" className="btn" onClick={() => setPicking(false)}>Cancel</button>
          </div>
        </fieldset>
      )}
      <div className="grid-scroll ea-card">
        <table className={`ea-table${ordering ? ' editing' : ''}`} aria-label={`${layout.label} mapping`}>
          <thead><tr>{ordering && <th>#</th>}<th>Accounting Field</th><th>Description (required)</th>{ordering && <th className="num">Order</th>}<th aria-label="Remove" /></tr></thead>
          <tbody>
            {groups.length === 0 && <tr><td colSpan={ordering ? 5 : 3} className="muted">No fields yet. Use + Select Fields.</td></tr>}
            {groups.map((g) => [
              <tr key={`g-${g.group}`} className="ea-group"><td colSpan={ordering ? 5 : 3}>{g.group}</td></tr>,
              ...g.rows.map(({ index, col }) => (
                <tr key={index} data-index={index}>
                  {ordering && <td className="muted">{index + 1}</td>}
                  <td>
                    {ordering
                      ? <input aria-label={`Accounting field ${index + 1}`} value={col.header || ''} onChange={(e) => setCols(updateColumn(cols, index, { header: e.target.value }))} />
                      : <span className="ea-text">{col.header || '—'}</span>}
                  </td>
                  <td>
                    {g.group === FIXED_GROUP
                      ? (ordering
                        ? <input aria-label={`Fixed value ${index + 1}`} value={col.value ?? ''} onChange={(e) => setCols(updateColumn(cols, index, { value: e.target.value }))} placeholder="Fixed value" />
                        : <span className="ea-text">{col.value === '' || col.value == null ? '(blank)' : col.value}</span>)
                      : (ordering
                        ? (
                          <select aria-label={`Field ${index + 1}`} value={col.field} onChange={(e) => setCols(updateColumn(cols, index, { field: e.target.value }))}>
                            {layout.defs.map((d) => <option key={d.field} value={d.field}>{d.help}</option>)}
                          </select>
                        )
                        : <span className="ea-text">{layout.defs.find((d) => d.field === col.field)?.help || col.field}</span>)}
                  </td>
                  {ordering && (
                    <td className="num">
                      <button type="button" className="ea-move" aria-label={`Move ${col.header} earlier`} disabled={index === 0} onClick={() => setCols(moveColumn(cols, index, -1))}>↑</button>
                      <button type="button" className="ea-move" aria-label={`Move ${col.header} later`} disabled={index === cols.length - 1} onClick={() => setCols(moveColumn(cols, index, 1))}>↓</button>
                    </td>
                  )}
                  <td className="ea-x"><button type="button" className="ea-remove" aria-label={`Remove ${col.header || 'field'}`} title="Remove" onClick={() => setCols(removeColumn(cols, index))}>−</button></td>
                </tr>
              )),
            ])}
          </tbody>
        </table>
      </div>
      <ErrorNote error={problem || st.err || st.error} />
      {st.ok && !dirty && <p className="ok">{st.ok}</p>}
      <div className="ea-save">
        {dirty && <span className="small muted">Unsaved changes</span>}
        <button type="button" className="btn" disabled={!dirty} onClick={() => { setFormat(start); setCols(start.columns || []); setProblem(''); }}>Undo changes</button>
        <button type="button" className="btn primary" onClick={() => save()}>Save</button>
      </div>
      {isAdmin && (
      <details className="ea-advanced">
        <summary>Developer</summary>
        <p className="small muted">The saved layout ({layout.key}). Edit and press Use JSON, then Save.</p>
        <textarea className="mono" rows={14} value={json} onChange={(e) => setJson(e.target.value)} aria-label="Advanced JSON" />
        <div className="actions"><button type="button" className="btn" onClick={applyJson}>Use JSON</button></div>
      </details>
      )}
    </div>
  );
}
