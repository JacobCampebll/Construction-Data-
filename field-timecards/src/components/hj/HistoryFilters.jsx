import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Icon from './Icon.jsx';
import { Modal } from '../ui.jsx';
import { presetRange } from './FilterPanel.jsx';
import { today as todayFn } from '../../lib/dates.js';
import { pickedText } from '../../lib/safetyData.js';

// HCSS Safety's date range choices on the history pages.
export const HISTORY_PRESETS = [
  ['last7', 'Last 7 days'],
  ['last30', 'Last 30 days'],
  ['last60', 'Last 60 days'],
  ['last90', 'Last 90 days'],
  ['thisYear', 'This Year'],
  ['all', 'All'],
  ['custom', 'Custom'],
];

const list = (v) => (v ? v.split(',').map((x) => x.trim()).filter(Boolean) : []);

// Filters as the URL holds them: ?range&from&to&jobs=a,b&recorders=x,y&<advanced>=…
// An old ?job= link (one job) fills the Jobs filter.
export function readFilters(params, { defaultPreset = 'last7', multi = [], single = [] } = {}, today = todayFn()) {
  const custom = params.get('range') === 'custom' || (!params.get('range') && (params.get('from') || params.get('to')));
  const preset = custom ? 'custom' : params.get('range') || defaultPreset;
  const range = preset === 'custom'
    ? { from: params.get('from') || '', to: params.get('to') || '' }
    : presetRange(preset, today) || { from: '', to: '' };
  const v = { preset, ...range, jobs: list(params.get('jobs') || params.get('job')), recorders: list(params.get('recorders')) };
  for (const k of multi) v[k] = list(params.get(k));
  for (const k of single) v[k] = params.get(k) || '';
  return v;
}

export function writeFilters(v, { defaultPreset = 'last7', multi = [], single = [] } = {}, keep = new URLSearchParams()) {
  const p = new URLSearchParams(keep);
  for (const k of ['range', 'from', 'to', 'jobs', 'job', 'name', 'recorders', ...multi, ...single]) p.delete(k);
  if (v.preset && v.preset !== defaultPreset) p.set('range', v.preset);
  if (v.preset === 'custom') { if (v.from) p.set('from', v.from); if (v.to) p.set('to', v.to); }
  if (v.jobs?.length) p.set('jobs', v.jobs.join(','));
  if (v.recorders?.length) p.set('recorders', v.recorders.join(','));
  for (const k of multi) if (v[k]?.length) p.set(k, v[k].join(','));
  for (const k of single) if (v[k]) p.set(k, v[k]);
  return p;
}

// URL-backed filter state for one history page. fields = advanced field defs.
export function useHistoryFilters({ defaultPreset = 'last7', advanced = [] } = {}) {
  const [params, setParams] = useSearchParams();
  const shape = useMemo(() => ({
    defaultPreset,
    multi: advanced.filter((f) => !f.type).map((f) => f.key),
    single: advanced.flatMap((f) => (f.type === 'select' ? [f.key] : f.type === 'custom' ? f.keys || [] : [])),
  }), [defaultPreset, advanced.map((f) => f.key).join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  const key = params.toString();
  const value = useMemo(() => readFilters(params, shape), [key, shape]); // eslint-disable-line react-hooks/exhaustive-deps
  const defaults = useMemo(() => readFilters(new URLSearchParams(), shape), [shape]);
  const apply = (v) => setParams(writeFilters(v, shape, params));
  return { value, defaults, apply, params, setParams };
}

/*
 * "Label: Click to select" link that opens a searchable multi-select list.
 * options: [[value, label]]; value: [values]; onChange(values).
 */
export function PickLink({ label, options = [], value = [], onChange, title }) {
  const [open, setOpen] = useState(false);
  const byVal = Object.fromEntries(options.map(([v, l]) => [v, l]));
  const text = pickedText(value.map((v) => byVal[v] || v));
  return (
    <span className="sf-pick">
      <b>{label}:</b>{' '}
      <button type="button" className="sf-pick-link" onClick={() => setOpen(true)} title={value.length ? value.map((v) => byVal[v] || v).join(', ') : undefined}>{text}</button>
      {open && <PickModal title={title || `Select ${label}`} options={options} value={value} onClose={() => setOpen(false)} onSave={(v) => { onChange(v); setOpen(false); }} />}
    </span>
  );
}

export function PickModal({ title, options, value, onClose, onSave }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(value);
  const s = q.trim().toLowerCase();
  const shown = s ? options.filter(([v, l]) => `${v} ${l}`.toLowerCase().includes(s)) : options;
  const toggle = (v) => setSel((x) => (x.includes(v) ? x.filter((y) => y !== v) : [...x, v]));
  return (
    <Modal title={title} onClose={onClose} className="sf-modal">
      <input type="search" aria-label="Find" placeholder="Search..." value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      <div className="sf-pick-actions">
        <button type="button" className="hj-link-btn" onClick={() => setSel([...new Set([...sel, ...shown.map(([v]) => v)])])}>Select all</button>
        <button type="button" className="hj-link-btn" onClick={() => setSel([])}>Select none</button>
        <span className="muted small">{sel.length} selected</span>
      </div>
      <ul className="sf-pick-list" role="listbox" aria-multiselectable="true" aria-label={title}>
        {shown.map(([v, l]) => (
          <li key={v}>
            <label className="hj-radio"><input type="checkbox" checked={sel.includes(v)} onChange={() => toggle(v)} />{l}</label>
          </li>
        ))}
        {!shown.length && <li className="muted small">Nothing matches.</li>}
      </ul>
      <div className="sf-modal-foot">
        <button type="button" className="btn hj-btn outline" onClick={onClose}><Icon name="close" size={12} /> Cancel</button>
        <button type="button" className="btn hj-btn run" onClick={() => onSave(sel)}><Icon name="check" size={12} /> OK</button>
      </div>
    </Modal>
  );
}

/*
 * HCSS history filter block (Meeting History, Inspection History, …).
 *   Row 1: <dateLabel> select · From · To (gray unless Custom) · ✖ Clear ✔ Apply
 *   Row 2: Jobs / Recorders links · Show Advanced Filters
 *   Advanced: a 3-column grid of "Label: Click to select" links or selects.
 * value/defaults/onApply come from useHistoryFilters. basic and advanced:
 *   [{ key, label, options: [[v, l]], type?: 'select', allLabel? }]
 *   or { key, type: 'custom', keys: [URL keys], render(draft, set) } for anything else.
 */
export default function HistoryFilters({ dateLabel, presets = HISTORY_PRESETS, value, defaults, onApply, basic = [], advanced = [] }) {
  const [draft, setDraft] = useState(value);
  const [adv, setAdv] = useState(() => advanced.some((f) => (f.type === 'custom' ? (f.keys || []).some((k) => value[k])
    : f.type === 'select' ? value[f.key] : value[f.key]?.length)));
  useEffect(() => { setDraft(value); }, [value]);
  const set = (k, v) => setDraft((d) => ({ ...d, [k]: v }));
  const pickPreset = (preset) => setDraft((d) => ({ ...d, preset, ...(presetRange(preset) || { from: d.from, to: d.to }) }));
  const custom = draft.preset === 'custom';
  const field = (f) => (f.type === 'custom' ? <div key={f.key} className="sf-adv-custom">{f.render(draft, set)}</div> : f.type === 'select' ? (
    <label key={f.key} className="sf-inline-select"><b>{f.label}:</b>
      <select aria-label={f.label} value={draft[f.key] || ''} onChange={(e) => set(f.key, e.target.value)}>
        <option value="">{f.allLabel || 'All'}</option>
        {f.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  ) : <PickLink key={f.key} label={f.label} options={f.options} value={draft[f.key] || []} onChange={(v) => set(f.key, v)} />);

  return (
    <section className="sf-filters" aria-label="Filters">
      <div className="sf-filter-row">
        <label className="sf-stack"><b>{dateLabel}</b>
          <select aria-label={dateLabel} value={draft.preset} onChange={(e) => pickPreset(e.target.value)}>
            {presets.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <label className="sf-stack"><b>From</b>
          <input type="date" aria-label="From" value={draft.from || ''} disabled={!custom} onChange={(e) => set('from', e.target.value)} />
        </label>
        <label className="sf-stack"><b>To</b>
          <input type="date" aria-label="To" value={draft.to || ''} disabled={!custom} onChange={(e) => set('to', e.target.value)} />
        </label>
        <span className="hj-grow" />
        <div className="sf-filter-buttons">
          <button type="button" className="btn hj-btn outline" onClick={() => onApply(defaults)}><Icon name="close" size={12} /> Clear</button>
          <button type="button" className="btn hj-btn run" onClick={() => onApply(draft)}><Icon name="check" size={12} /> Apply</button>
        </div>
      </div>
      <div className="sf-filter-row sf-filter-links">
        {basic.map(field)}
        <span className="hj-grow" />
        {advanced.length > 0 && (
          <button type="button" className="hj-link-btn" aria-expanded={adv} onClick={() => setAdv(!adv)}>
            {adv ? 'Hide Advanced Filters' : 'Show Advanced Filters'}
          </button>
        )}
      </div>
      {adv && advanced.length > 0 && <div className="sf-adv-grid">{advanced.map(field)}</div>}
    </section>
  );
}
