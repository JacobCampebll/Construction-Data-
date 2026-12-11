import { useEffect, useRef, useState } from 'react';
import { Modal } from '../../../components/ui.jsx';
import Icon from '../../../components/hj/Icon.jsx';
import { presetRange } from '../../../components/hj/FilterPanel.jsx';
import { today as todayFn } from '../../../lib/dates.js';
import { loadTemplates, saveTemplate, deleteTemplate, renameTemplate, syncTemplates } from '../../../lib/templates.js';

/*
 * Report template select plus its options menu (Save, Save as…, Rename, Delete).
 * The built-in template cannot be saved over, renamed or deleted. Templates are kept
 * per user in this browser.
 *   report   key for lib/templates.js; builtIn  name of the built-in template
 *   current  the form values to save; onPick(name, savedValue | null) when a template is picked
 *   menuLabel  'Template Options' or 'Options'; extra [{ label, onClick }] more menu items
 */
export default function TemplateMenu({ report, builtIn, current, onPick, menuLabel = 'Template Options', extra = [], selectClass = '', name, setName }) {
  const [all, setAll] = useState(() => loadTemplates(report));
  const [open, setOpen] = useState(false);
  const [ask, setAsk] = useState(null);
  const ref = useRef();
  const isBuiltIn = name === builtIn;
  // Saved templates live in report_template (follow the user across devices).
  useEffect(() => {
    let live = true;
    syncTemplates(report).then((r) => { if (live) setAll(r.all); }, () => {});
    return () => { live = false; };
  }, [report]);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  const pick = (n) => { setName(n); onPick(n, n === builtIn ? null : all[n] || null); };
  const item = (label, onClick, disabled = false) => (
    <button type="button" role="menuitem" disabled={disabled} onClick={() => { setOpen(false); onClick(); }}>{label}</button>
  );

  return (
    <span className="sf-tpl">
      <select aria-label="Template" className={selectClass} value={name} onChange={(e) => pick(e.target.value)}>
        <option value={builtIn}>{builtIn}</option>
        {Object.keys(all).sort().map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
      <span className="hj-chooser" ref={ref}>
        <button type="button" className="btn hj-btn outline sf-tpl-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>{menuLabel} ▾</button>
        {open && (
          <span className="hj-chooser-menu sf-menu" role="menu">
            {item('Save', () => setAll(saveTemplate(report, name, current)), isBuiltIn)}
            {item('Save as…', () => setAsk({ kind: 'save', value: '' }))}
            {item('Rename', () => setAsk({ kind: 'rename', value: name }), isBuiltIn)}
            {item('Delete', () => {
              if (!window.confirm(`Delete the template "${name}"?`)) return;
              setAll(deleteTemplate(report, name)); setName(builtIn); onPick(builtIn, null);
            }, isBuiltIn)}
            {extra.map((x) => <span key={x.label}>{item(x.label, x.onClick)}</span>)}
          </span>
        )}
      </span>
      {ask && (
        <NameModal title={ask.kind === 'save' ? 'Save as…' : 'Rename'} start={ask.value} taken={[builtIn, ...Object.keys(all)].filter((n) => n !== (ask.kind === 'rename' ? name : null))}
          onClose={() => setAsk(null)}
          onSave={(n) => {
            if (ask.kind === 'save') setAll(saveTemplate(report, n, current));
            else setAll(renameTemplate(report, name, n));
            setName(n); setAsk(null);
          }} />
      )}
    </span>
  );
}

function NameModal({ title, start, taken, onClose, onSave }) {
  const [v, setV] = useState(start);
  const n = v.trim();
  const clash = taken.includes(n);
  return (
    <Modal title={title} onClose={onClose} className="sf-modal">
      <label>Template name <input aria-label="Template name" value={v} autoFocus onChange={(e) => setV(e.target.value)} /></label>
      {clash && <p className="small error">A template already has that name.</p>}
      <div className="sf-modal-foot">
        <button type="button" className="btn hj-btn outline" onClick={onClose}><Icon name="close" size={12} /> Cancel</button>
        <button type="button" className="btn hj-btn run" disabled={!n || clash} onClick={() => onSave(n)}><Icon name="check" size={12} /> Save</button>
      </div>
    </Modal>
  );
}

// Date range presets used on the Safety report forms.
export const REPORT_PRESETS = [
  ['today', 'Today'], ['last7', 'Last 7 days'], ['last30', 'Last 30 days'], ['thisMonth', 'This Month'], ['lastMonth', 'Last Month'],
  ['last90', 'Last 90 days'], ['thisYear', 'This Year'], ['custom', 'Custom'],
];

// [preset ▾] [from] – [to]; the dates are gray unless the preset is Custom.
export function DateRangeRow({ value, onChange, presets = REPORT_PRESETS, label = 'Date Range', today }) {
  const custom = value.preset === 'custom';
  return (
    <span className="sf-daterange">
      <select aria-label={label} value={value.preset} onChange={(e) => onChange({ preset: e.target.value, ...(presetRangeFor(e.target.value, today) || { from: value.from, to: value.to }) })}>
        {presets.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
      <input type="date" aria-label="From" value={value.from || ''} disabled={!custom} onChange={(e) => onChange({ ...value, from: e.target.value })} />
      <span>–</span>
      <input type="date" aria-label="To" value={value.to || ''} disabled={!custom} onChange={(e) => onChange({ ...value, to: e.target.value })} />
    </span>
  );
}

const presetRangeFor = (p, today) => presetRange(p, today || todayFn());

// A template's dates, worked out again for relative presets (Last Month stays last month).
export const freshRange = (r, today) => (r && r.preset !== 'custom' ? { ...r, ...(presetRangeFor(r.preset, today) || {}) } : r);
