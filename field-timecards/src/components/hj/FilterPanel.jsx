import { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { today as todayFn, addDays, weekStartOf, parse, fmt } from '../../lib/dates.js';

export const DATE_PRESETS = [
  ['today', 'Today'],
  ['last7', 'Last 7 Days'],
  ['last30', 'Last 30 Days'],
  ['thisPayWeek', 'This Pay Week'],
  ['lastPayWeek', 'Last Pay Week'],
  ['thisMonth', 'This Month'],
  ['lastMonth', 'Last Month'],
  ['custom', 'Custom'],
];

// Date range for a preset. Returns null for 'custom'.
export function presetRange(preset, today = todayFn(), weekStart = 1) {
  const monthStart = (d) => `${d.slice(0, 8)}01`;
  const monthEnd = (d) => { const x = parse(monthStart(d)); x.setUTCMonth(x.getUTCMonth() + 1); x.setUTCDate(0); return fmt(x); };
  switch (preset) {
    case 'today': return { from: today, to: today };
    case 'last7': return { from: addDays(today, -6), to: today };
    case 'last30': return { from: addDays(today, -29), to: today };
    case 'thisPayWeek': { const s = weekStartOf(today, weekStart); return { from: s, to: addDays(s, 6) }; }
    case 'lastPayWeek': { const s = addDays(weekStartOf(today, weekStart), -7); return { from: s, to: addDays(s, 6) }; }
    case 'thisMonth': return { from: monthStart(today), to: monthEnd(today) };
    case 'lastMonth': { const prev = addDays(monthStart(today), -1); return { from: monthStart(prev), to: monthEnd(prev) }; }
    case 'last60': return { from: addDays(today, -59), to: today };
    case 'last90': return { from: addDays(today, -89), to: today };
    case 'thisYear': return { from: `${today.slice(0, 4)}-01-01`, to: today };
    // No limit: both ends blank.
    case 'all': return { from: '', to: '' };
    default: return null;
  }
}

export const RADIO_ALL_CUSTOM = [['all', 'All'], ['custom', 'Custom']];
export const RADIO_ACTIVE_TAGS_CUSTOM = [['active', 'Active'], ['tags', 'By Job Tags'], ['custom', 'Custom']];

/*
 * Slide-out filter panel anchored to an orange funnel handle on the right edge.
 *
 * sections: [{ key, label, icon, type, ... }]
 *   type 'date'   -> preset select + from/to.  value[key] = { preset, from, to }
 *   type 'radio'  -> options [[v, label]].     value[key] = v  (or { mode, ... } via renderCustom)
 *                    renderCustom(draft, setField) shown when the 'custom' option is picked;
 *                    renderTags(draft, setField) when 'tags' is picked.
 *   type 'checks' -> options [[v, label]].     value[key] = [v, ...]
 *   type 'tristate' -> items [[k, label]], Yes / No / Both per item. value[key] = { k: 'yes'|'no'|'both' }
 *                   check: [key, label] adds a checkbox under the rows. value[key] = true|false
 *   type 'number' -> min, max, default.       value[key] = number
 *   type 'fields' -> fields: [section, ...] each with its own small label, under one bar
 *   type 'custom' -> render(draft, setField)
 * value: applied filter values. onApply(next) fires on the Apply button.
 * variant: 'default' | 'report' (orange outline for reports).
 * canApply(draft): false disables Apply (e.g. a required job is missing).
 * inline: render in place (no handle, not fixed), e.g. inside the Time Cards side panel,
 *   whose own title bar stays on top. Only the `backLabel` link closes it (onClose).
 * header: show a green title bar with a white × (HCSS Safety drawer).
 * tabs: [[key, label]] under the header; tab + onTab pick one.
 * live: every change applies at once (no Apply button), as on HCSS Outstanding Items.
 * onClear: adds a Clear button at the bottom; it returns the cleared value.
 * onPrint: adds HeavyJob's print tab under the funnel handle (Daily / Weekly reports); printOpen
 *   marks it expanded while its Print Options panel is open.
 * Radio sections: renderTags(draft, set) for the 'tags' option; after(draft, set) under the radios.
 * Date sections: one row [preset][from][cal] - [to][cal]; stacked: preset on its own row.
 */
export default function FilterPanel({
  sections = [], value = {}, onApply, open: openProp, onOpenChange, defaultOpen = false,
  title = 'Filters', variant = 'default', weekStart = 1, today, inline = false, onClose, backLabel, canApply,
  header = false, tabs, tab, onTab, live = false, onClear, onPrint, printOpen = false,
}) {
  const [openState, setOpenState] = useState(defaultOpen || inline);
  const open = openProp ?? openState;
  const setOpen = (v) => { if (openProp == null) setOpenState(v); onOpenChange?.(v); };
  const [draft, setDraftState] = useState(value);
  // Latest draft, so two fields set in one handler both stick.
  const draftRef = useRef(value);
  const setDraft = (d) => { draftRef.current = d; setDraftState(d); };
  useEffect(() => { if (open || live) setDraft(value); }, [open, live ? value : null]); // eslint-disable-line react-hooks/exhaustive-deps
  const setField = (k, v) => {
    const next = { ...draftRef.current, [k]: v };
    setDraft(next);
    if (live) onApply?.(next);
  };

  const applyOk = canApply ? canApply(draft) : true;
  function apply() {
    if (!applyOk) return;
    onApply?.(draft);
    if (inline) onClose?.(); else setOpen(false);
  }
  const close = () => (inline ? onClose?.() : setOpen(false));

  const body = (
    <>
      {inline && backLabel && (
        <button type="button" className="hj-link-btn hj-filter-back" onClick={close}><Icon name="back" size={12} />{backLabel}</button>
      )}
      {/* No title bar here: inline, the host panel's title bar ("Time Cards") stays on top. */}
      {!inline && header && (
        <div className="hj-filter-head"><span>{title}</span>
          <button type="button" className="hj-filter-close" aria-label="Close" onClick={close}><Icon name="close" size={13} /></button>
        </div>
      )}
      {!inline && !header && (
        <button type="button" className="hj-filter-x" aria-label="Close" onClick={close}><Icon name="close" size={13} /></button>
      )}
      {tabs && (
        <div className="hj-filter-tabs" role="group" aria-label={`${title} view`}>
          {tabs.map(([k, l]) => (
            <button key={k} type="button" aria-pressed={tab === k} className={tab === k ? 'on' : ''} onClick={() => onTab?.(k)}>{l}</button>
          ))}
        </div>
      )}
      <div className="hj-filter-body">
        {sections.map((s) => {
          // disabled(draft): the section is greyed out (End-Of-Job Review's Cost Codes until a job is picked).
          const off = Boolean(s.disabled?.(draft));
          return (
            <section key={s.key} className={`hj-filter-section${off ? ' is-disabled' : ''}`}>
              <div className="hj-section-bar">{s.icon && <Icon name={s.icon} size={12} />}{s.label}</div>
              <fieldset className="hj-filter-fields" disabled={off} aria-disabled={off || undefined}>
                <SectionBody section={s} draft={draft} setField={setField} weekStart={weekStart} today={today} />
              </fieldset>
            </section>
          );
        })}
      </div>
      <div className="hj-filter-foot">
        {onClear && (
          <button type="button" className="btn hj-btn run" onClick={() => { const v = onClear(); if (v) setDraft(v); }}><Icon name="refresh" size={13} /> Clear</button>
        )}
        {!live && <button type="button" className="btn hj-btn run hj-apply" onClick={apply} disabled={!applyOk}><Icon name="check" size={13} /> Apply</button>}
      </div>
    </>
  );

  if (inline) {
    return <aside className={`hj-filter-panel inline is-open ${variant === 'report' ? 'report' : ''}`} aria-label={title}>{body}</aside>;
  }

  return (
    <>
      <button
        type="button"
        className={`hj-filter-handle ${open ? 'is-open' : ''}`}
        aria-label={open ? 'Close filters' : 'Open filters'}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon name={open && header ? 'minus' : 'funnel'} size={16} />
      </button>
      {onPrint && (
        <button type="button" className={`hj-print-handle no-print ${open ? 'is-open' : ''}`} aria-label="Print report" title="Print" aria-expanded={printOpen} onClick={onPrint}>
          <Icon name="print" size={15} />
        </button>
      )}
      <aside className={`hj-filter-panel ${variant === 'report' ? 'report' : ''} ${open ? 'is-open' : ''}`} aria-label={title} aria-hidden={!open}>
        {body}
      </aside>
    </>
  );
}

// A date box (MM/DD/YYYY in US browsers) with HeavyJob's calendar button beside it.
export function DateBox({ label, value, onChange }) {
  const ref = useRef();
  return (
    <span className="hj-date-box">
      <input ref={ref} type="date" aria-label={label} placeholder="MM/DD/YYYY" value={value || ''} onChange={(e) => onChange(e.target.value)} />
      <button type="button" className="hj-date-cal" aria-label={`Pick ${label} date`} tabIndex={-1}
        onClick={() => { try { ref.current?.showPicker?.(); } catch { ref.current?.focus(); } }}>
        <Icon name="calendar" size={12} />
      </button>
    </span>
  );
}

function SectionBody({ section: s, draft, setField, weekStart, today }) {
  const v = draft[s.key];
  if (s.type === 'date') {
    const d = v || { preset: 'thisPayWeek', ...presetRange('thisPayWeek', today, weekStart) };
    const pick = (preset) => setField(s.key, { preset, ...(presetRange(preset, today, weekStart) || { from: d.from, to: d.to }) });
    // HeavyJob: [Last 7 Days ▾] [12/04/2026 📅] - [12/10/2026 📅] on one row; the weekly
    // reports put the preset on its own full-width row (stacked).
    return (
      <div className={`hj-date-row ${s.stacked ? 'stacked' : ''}`}>
        <select aria-label={`${s.label} range`} value={d.preset} onChange={(e) => pick(e.target.value)}>
          {(s.presets || DATE_PRESETS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <div className="hj-date-pair">
          <DateBox label="From" value={d.from} onChange={(x) => setField(s.key, { ...d, preset: 'custom', from: x })} />
          <span className="hj-date-dash" aria-hidden="true">-</span>
          <DateBox label="To" value={d.to} onChange={(x) => setField(s.key, { ...d, preset: 'custom', to: x })} />
        </div>
      </div>
    );
  }
  if (s.type === 'radio') {
    const opts = s.options || RADIO_ALL_CUSTOM;
    const cur = v ?? opts[0][0];
    return (
      <>
        <div className={`hj-radio-group ${opts.length > 2 || s.stack ? 'stack' : ''}`} role="radiogroup" aria-label={s.label}>
          {opts.map(([k, l]) => (
            <label key={k} className="hj-radio">
              <input type="radio" name={`hj-${s.key}`} value={k} checked={cur === k} onChange={() => setField(s.key, k)} />{l}
            </label>
          ))}
        </div>
        {cur === 'custom' && s.renderCustom && <div className="hj-filter-custom">{s.renderCustom(draft, setField)}</div>}
        {cur === 'tags' && s.renderTags && <div className="hj-filter-custom">{s.renderTags(draft, setField)}</div>}
        {s.after && <div className="hj-filter-after">{s.after(draft, setField)}</div>}
      </>
    );
  }
  if (s.type === 'checks') {
    const cur = new Set(v || []);
    return (
      <div className="hj-check-group">
        {(s.options || []).map(([k, l]) => (
          <label key={k} className="hj-radio">
            <input type="checkbox" checked={cur.has(k)} onChange={() => { const n = new Set(cur); n.has(k) ? n.delete(k) : n.add(k); setField(s.key, [...n]); }} />{l}
          </label>
        ))}
      </div>
    );
  }
  if (s.type === 'tristate') {
    const cur = v || {};
    return (
      <div className="hj-tristate">
        {(s.items || []).map(([k, l]) => (
          <div key={k} className="hj-tristate-row" role="radiogroup" aria-label={l}>
            <span className="hj-tristate-label">{l}</span>
            {[['yes', 'Yes'], ['no', 'No'], ['both', 'Both']].map(([opt, ol]) => (
              <label key={opt} className="hj-radio">
                <input type="radio" name={`hj-${s.key}-${k}`} checked={(cur[k] || 'both') === opt}
                  onChange={() => setField(s.key, { ...cur, [k]: opt })} />{ol}
              </label>
            ))}
          </div>
        ))}
        {s.check && (
          <label className="hj-radio hj-tristate-check">
            <input type="checkbox" checked={draft[s.check[0]] !== false} onChange={(e) => setField(s.check[0], e.target.checked)} />{s.check[1]}
          </label>
        )}
      </div>
    );
  }
  if (s.type === 'number') {
    const cur = v ?? s.default ?? '';
    return (
      <input type="number" className="hj-number" aria-label={s.label} min={s.min} max={s.max} step={1} value={cur}
        onChange={(e) => setField(s.key, e.target.value === '' ? '' : Number(e.target.value))} />
    );
  }
  if (s.type === 'fields') {
    return (s.fields || []).map((f) => (
      <div key={f.key} className="hj-subfield">
        <span className="hj-sublabel">{f.label}</span>
        <SectionBody section={f} draft={draft} setField={setField} weekStart={weekStart} today={today} />
      </div>
    ));
  }
  if (s.type === 'custom' && s.render) return s.render(draft, setField);
  return null;
}
