import { useEffect, useRef, useState } from 'react';
import { db, must } from '../../lib/supabase.js';
import { ErrorNote, useLoad } from '../../components/ui.jsx';
import { useSession } from '../../lib/session.jsx';
import Icon from '../../components/hj/Icon.jsx';
import MenuButton from '../../components/hj/MenuButton.jsx';
import { useSettings } from '../Admin.jsx';
import { DEFAULT_COST_FORMAT } from '../../lib/costExport.js';
import { putSetupValue, getSetupValue, LOCAL_NOTE } from '../../lib/setupStore.js';
import { EARN_KEY, normalizeEarnMap } from '../../lib/earnCodes.js';

export { EARN_KEY, normalizeEarnMap };
import {
  PAYROLL_FIELDS, PAYROLL_GROUPS, COST_FIELD_DEFS, COST_GROUPS, FIXED_GROUP,
  groupColumns, addFields, addFixed, removeColumn, updateColumn, moveColumn,
  checkPayrollFormat, checkCostFormat, withColumns,
} from '../../lib/exportMap.js';

export const TEMPLATES = [['viewpoint', 'Viewpoint CS Accounting Template']];

/*
 * Layouts this screen edits, saved exactly as before:
 *   Accounting Fields  -> setting payroll_format     (payroll file, built by create_payroll_batch)
 *   Cost Export (Allen)-> setting cost_export_format (job cost hours and costs file, Cost export)
 * The Hours tab is HeavyJob's hour code → earn code matrix (setting earn_code_map, H4).
 */
export const LAYOUTS = {
  fields: { key: 'payroll_format', label: 'Accounting Fields', defs: PAYROLL_FIELDS, groups: PAYROLL_GROUPS, check: checkPayrollFormat, fallback: { delimiter: ',', header: true, date_format: 'MM/DD/YYYY', extension: '.csv', columns: [] } },
  cost: { key: 'cost_export_format', label: 'Cost Export (Allen)', defs: COST_FIELD_DEFS, groups: COST_GROUPS, check: checkCostFormat, fallback: DEFAULT_COST_FORMAT },
};
export const EA_TABS = [['fields', 'Accounting Fields', 'columns'], ['hours', 'Hours', 'timecard'], ['cost', 'Cost Export (Allen)', 'dollar']];

// Export to Accounting (H1): template select with a Template Options link, italic Primary template.
export default function ExportAccounting() {
  const st = useSettings();
  const [tab, setTab] = useState('fields');
  const [template, setTemplate] = useState('viewpoint');
  const [fileOpen, setFileOpen] = useState(false);
  const [resetTick, setResetTick] = useState(0);
  if (!st.s) return <section className="panel"><ErrorNote error={st.error} /></section>;
  const layout = LAYOUTS[tab];
  return (
    <section className="panel stack ea">
      <div className="ea-head">
        <label className="ea-template" htmlFor="ea-template">Accounting System Template</label>
        <div className="ea-template-row">
          <select id="ea-template" aria-label="Accounting System Template" value={template} onChange={(e) => setTemplate(e.target.value)}>
            {TEMPLATES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <TemplateOptions
            hasFile={Boolean(layout)} fileOpen={fileOpen} onFile={() => setFileOpen((f) => !f)}
            onReset={tab === 'cost' ? () => setResetTick((t) => t + 1) : undefined}
          />
        </div>
        <span className="ea-primary small" title="This template builds the payroll and cost export files.">Primary template</span>
      </div>
      <div className="hj-tabs folder" role="tablist" aria-label="Mapping">
        {EA_TABS.map(([k, l, icon]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><Icon name={icon} size={12} />{l}</button>
        ))}
      </div>
      <div className="hj-tab-body">
        {tab === 'hours'
          ? <EarnCodes st={st} />
          : <MappingEditor key={tab} layout={layout} saved={st.s[layout.key]} st={st} showFile={fileOpen} resetTick={resetTick} />}
      </div>
    </section>
  );
}

// "Template Options ▾" link (H1): File settings and, on the cost layout, Reset.
function TemplateOptions({ hasFile, fileOpen, onFile, onReset }) {
  const [open, setOpen] = useState(false);
  const ref = useRef();
  useEffect(() => {
    if (!open) return undefined;
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);
  return (
    <span className="ea-menu" ref={ref}>
      <button type="button" className="hj-link-btn ea-options" aria-expanded={open} onClick={() => setOpen(!open)}>Template Options ▾</button>
      {open && (
        <ul className="ea-menu-list" role="menu">
          {hasFile && <li><button type="button" role="menuitem" onClick={() => { onFile(); setOpen(false); }}>{fileOpen ? 'Hide file settings' : 'File settings'}</button></li>}
          {onReset && <li><button type="button" role="menuitem" onClick={() => { onReset(); setOpen(false); }}>Reset to the standard layout</button></li>}
          {!hasFile && !onReset && <li className="muted small">No options for this tab</li>}
        </ul>
      )}
    </span>
  );
}

function FileSettings({ format, setFormat, isCost }) {
  const set = (k, v) => setFormat({ ...format, [k]: v });
  return (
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
  );
}

/*
 * Accounting Fields (H2): + Select Fields, then Accounting Field (the catalog label) and an
 * editable Description (the file column heading for data fields, the value for Fixed Values),
 * red ⊖ remove, Save inside the card. Change order and the help sit behind the ⋯ menu.
 */
export function MappingEditor({ layout, saved, st, showFile = false, resetTick = 0 }) {
  const { isAdmin } = useSession() || {};
  const isCost = layout.key === 'cost_export_format';
  const start = saved && typeof saved === 'object' ? saved : layout.fallback;
  const [format, setFormat] = useState(start);
  const [cols, setCols] = useState(() => (Array.isArray(start.columns) ? start.columns : []));
  const [picking, setPicking] = useState(false);
  const [ordering, setOrdering] = useState(false);
  const [help, setHelp] = useState(false);
  const [picked, setPicked] = useState([]);
  const [fixed, setFixed] = useState({ header: '', value: '' });
  const [json, setJson] = useState('');
  const [problem, setProblem] = useState('');
  const groups = groupColumns(cols, layout.defs, layout.groups);
  const current = withColumns(format, cols);
  const dirty = JSON.stringify(current) !== JSON.stringify(start);
  const dataDefs = layout.defs.filter((d) => !d.fixedOnly);

  useEffect(() => { setJson(JSON.stringify(current, null, 2)); }, [JSON.stringify(current)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (resetTick && isCost) { setFormat(DEFAULT_COST_FORMAT); setCols(DEFAULT_COST_FORMAT.columns); } }, [resetTick]); // eslint-disable-line react-hooks/exhaustive-deps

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
  const leftLabel = (col) => (col.field ? layout.defs.find((d) => d.field === col.field)?.label || col.field : col.header || '');

  return (
    <div className="stack">
      {showFile && <FileSettings format={format} setFormat={setFormat} isCost={isCost} />}
      <div className="ea-card">
        <div className="ea-card-head">
          <button type="button" className="btn hj-btn primary" onClick={() => setPicking(!picking)}><Icon name="plus" size={12} />Select Fields</button>
          <span className="grow" />
          <MenuButton
            label="" icon="more" variant="link" ariaLabel="More layout actions" className="ea-more"
            items={[
              { key: 'order', label: ordering ? 'Done changing order' : 'Change order…', icon: 'pencil', onClick: () => setOrdering((o) => !o) },
              { key: 'help', label: help ? 'Hide help' : 'About this layout', icon: 'help', onClick: () => setHelp((h) => !h) },
            ]}
          />
        </div>
        {help && (
          <p className="small muted">
            {isCost
              ? 'Columns of the job cost hours and costs file (Cost export), in file order.'
              : 'Columns of the payroll file sent to accounting (Payroll), in file order.'}{' '}
            Accounting Field is what fills the column; Description is the column heading in the file (for a fixed value, the value itself).
          </p>
        )}
        {picking && (
          <fieldset className="ea-picker">
            <legend>Select fields to add</legend>
            <div className="ea-pick">
              {layout.defs.map((d) => (
                <label key={d.field}>
                  <input type="checkbox" checked={picked.includes(d.field)} onChange={() => setPicked(picked.includes(d.field) ? picked.filter((x) => x !== d.field) : [...picked, d.field])} />
                  {d.label} <span className="muted small">({d.group}{d.fixedOnly ? ', fixed value' : ''})</span>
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
        <div className="grid-scroll">
          <table className={`ea-table${ordering ? ' editing' : ''}`} aria-label={`${layout.label} mapping`}>
            <thead><tr>{ordering && <th>#</th>}<th>Accounting Field</th><th>Description (required)</th>{ordering && <th className="num">Order</th>}<th aria-label="Remove" /></tr></thead>
            <tbody>
              {groups.length === 0 && <tr><td colSpan={ordering ? 5 : 3} className="muted">No fields yet. Use + Select Fields.</td></tr>}
              {groups.map((g) => [
                <tr key={`g-${g.group}`} className="ea-group"><td colSpan={ordering ? 5 : 3}>{g.group}</td></tr>,
                ...g.rows.map(({ index, col }) => {
                  const isFixed = g.group === FIXED_GROUP;
                  return (
                    <tr key={index} data-index={index} className="ea-field-row">
                      {ordering && <td className="muted">{index + 1}</td>}
                      <td className="ea-field-cell">
                        {ordering && !isFixed ? (
                          <select aria-label={`Field ${index + 1}`} value={col.field} onChange={(e) => setCols(updateColumn(cols, index, { field: e.target.value }))}>
                            {dataDefs.map((d) => <option key={d.field} value={d.field}>{d.label}</option>)}
                          </select>
                        ) : ordering && isFixed ? (
                          <input aria-label={`Accounting field ${index + 1}`} value={col.header || ''} onChange={(e) => setCols(updateColumn(cols, index, { header: e.target.value }))} />
                        ) : <span className="ea-text">{leftLabel(col)}</span>}
                      </td>
                      <td>
                        {isFixed
                          ? <input className="ea-desc" aria-label={`Description for ${leftLabel(col) || `field ${index + 1}`}`} value={col.value ?? ''} placeholder="Fixed value" onChange={(e) => setCols(updateColumn(cols, index, { value: e.target.value }))} />
                          : <input className="ea-desc" aria-label={`Description for ${leftLabel(col)}`} value={col.header ?? ''} onChange={(e) => setCols(updateColumn(cols, index, { header: e.target.value }))} />}
                      </td>
                      {ordering && (
                        <td className="num">
                          <button type="button" className="ea-move" aria-label={`Move ${col.header} earlier`} disabled={index === 0} onClick={() => setCols(moveColumn(cols, index, -1))}>↑</button>
                          <button type="button" className="ea-move" aria-label={`Move ${col.header} later`} disabled={index === cols.length - 1} onClick={() => setCols(moveColumn(cols, index, 1))}>↓</button>
                        </td>
                      )}
                      <td className="ea-x"><button type="button" className="ea-remove" aria-label={`Remove ${col.header || 'field'}`} title="Remove" onClick={() => setCols(removeColumn(cols, index))}>⊖</button></td>
                    </tr>
                  );
                }),
              ])}
            </tbody>
          </table>
        </div>
        <ErrorNote error={problem || st.err || st.error} />
        {st.ok && !dirty && <p className="ok">{st.ok}</p>}
        <div className="ea-save">
          {dirty && <span className="small muted">Unsaved changes</span>}
          <button type="button" className="btn" disabled={!dirty} onClick={() => { setFormat(start); setCols(start.columns || []); setProblem(''); }}>Undo changes</button>
          <button type="button" className="btn hj-btn primary" onClick={() => save()}><Icon name="check" size={12} />Save</button>
        </div>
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

// ---------------------------------------------------------------------------
// Hours tab (H4): hour code → earn code matrix. FB-EARN: stored in setting earn_code_map; the
// payroll file is built by the database, which does not read it yet [DB-DEFERRED].
// ---------------------------------------------------------------------------
const EARN_COLS = [['reg', 'Regular'], ['ot', 'Overtime'], ['ot2', '2nd OT']];
const blankPay = () => ({ reg: '', ot: '', ot2: '' });

function EarnCodes({ st }) {
  const codes = useLoad(async () => must(await db.from('hour_code').select('code,description,active,sort').eq('active', true).order('sort')), []);
  const saved = normalizeEarnMap(getSetupValue(st.s, EARN_KEY, null));
  const [draft, setDraft] = useState(saved);
  const [msg, setMsg] = useState('');
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const rowOf = (code) => (code ? draft.codes[code] || { export: false, hourly: blankPay(), salaried: blankPay() } : { export: true, ...draft.worked });
  function setRow(code, patch) {
    setMsg('');
    setDraft((d) => (code
      ? { ...d, codes: { ...d.codes, [code]: { ...rowOf(code), ...patch } } }
      : { ...d, worked: { hourly: patch.hourly || d.worked.hourly, salaried: patch.salaried || d.worked.salaried } }));
  }
  async function save() {
    const res = await putSetupValue(st.putMany, EARN_KEY, draft);
    setMsg(res.local ? LOCAL_NOTE : res.ok ? 'Saved.' : 'Could not save.');
  }
  const row = (code, label) => {
    const r = rowOf(code);
    const on = !code || r.export;
    return (
      <tr key={code || 'worked'} className={on ? '' : 'off'}>
        <td className="ea-check">
          <input type="checkbox" aria-label={`Export ${label}`} checked={on} disabled={!code} onChange={(e) => setRow(code, { export: e.target.checked })} />
        </td>
        <td>{label}</td>
        {['hourly', 'salaried'].map((kind) => EARN_COLS.map(([k, l]) => (
          <td key={`${kind}-${k}`}>
            <input
              className="ea-earn" aria-label={`${label} ${kind === 'hourly' ? 'hourly' : 'salaried'} ${l}`} disabled={!on}
              value={r[kind][k] ?? ''} onChange={(e) => setRow(code, { [kind]: { ...r[kind], [k]: e.target.value } })}
            />
          </td>
        )))}
      </tr>
    );
  };
  return (
    <div className="stack ea-earn-codes">
      <h3 className="ea-section"><Icon name="user" size={13} />Employees</h3>
      <ErrorNote error={codes.error} />
      <div className="grid-scroll ea-card">
        <table className="ea-table ea-earn-table" aria-label="Hour code earn codes">
          <thead>
            <tr className="ea-band"><th colSpan={2} /><th colSpan={3}>Hourly Earn Codes</th><th colSpan={3}>Salaried Earn Codes</th></tr>
            <tr><th>Export</th><th>Hour Code</th>{[0, 1].flatMap((i) => EARN_COLS.map(([k, l]) => <th key={`${i}-${k}`}>{l}</th>))}</tr>
          </thead>
          <tbody>
            {row(null, 'Worked Hours')}
            {(codes.data || []).map((c) => row(c.code, `${c.code} - ${c.description}`))}
          </tbody>
        </table>
      </div>
      <div className="ea-save">
        {msg && <span className={msg === 'Saved.' ? 'ok' : 'small warn-text'}>{msg}</span>}
        <span className="pref-later" title="Saved here; the payroll file built by the database does not use these earn codes yet.">stored only</span>
        <button type="button" className="btn hj-btn primary" disabled={!dirty} onClick={save}><Icon name="check" size={12} />Save</button>
      </div>
    </div>
  );
}
