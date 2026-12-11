import { useCallback, useState } from 'react';
import Icon from '../hj/Icon.jsx';
import { refreshedText } from '../../lib/fieldApp.js';
import { useField } from './context.js';
import { useTicker } from './FieldFooter.jsx';

export const MASTER_KEY = 'taccon.field.master';

const readPinned = () => { try { return localStorage.getItem(MASTER_KEY) !== '0'; } catch { return true; } };

/*
 * Show / hide state for a FieldSplit list. Landscape keeps the list pinned beside the detail
 * (the header list button hides it; remembered on this iPad). Portrait, phone or mode 'drawer':
 * the list slides over the detail and starts closed.
 */
export function useMaster(mode = 'pinned') {
  const f = useField();
  const drawer = mode === 'drawer' || f.layout !== 'landscape';
  const [pinned, setPinned] = useState(readPinned);
  const [open, setOpen] = useState(false);
  const toggle = useCallback(() => {
    if (drawer) { setOpen((o) => !o); return; }
    setPinned((p) => { try { localStorage.setItem(MASTER_KEY, p ? '0' : '1'); } catch { /* private mode */ } return !p; });
  }, [drawer]);
  const close = useCallback(() => setOpen(false), []);
  return { drawer, shown: drawer ? open : pinned, toggle, close };
}

/*
 * HeavyJob's master / detail page: the gray grouped list (filters, then the filtered rows) and
 * the detail beside it. ctl comes from useMaster(). footer sits under the list.
 */
export default function FieldSplit({ ctl, master, detail, masterTitle = 'List', footer = null, className = '' }) {
  const drawer = ctl.drawer;
  const list = (
    <aside className={`fa-master${drawer ? ' fa-master-drawer' : ''}`} aria-label={masterTitle}>
      {drawer && (
        <div className="fa-master-head">
          <h2>{masterTitle}</h2>
          <button type="button" className="fa-icon-btn" aria-label="Close list" onClick={ctl.close}><Icon name="close" size={18} /></button>
        </div>
      )}
      <div className="fa-master-body">{master}</div>
      {footer}
    </aside>
  );
  return (
    <div className={`fa-fsplit${!drawer && ctl.shown ? ' is-pinned' : ''} ${className}`.trim()}>
      {!drawer && ctl.shown && list}
      <section className="fa-detail" aria-label="Detail">{detail}</section>
      {drawer && ctl.shown && (
        <div className="fa-scrim" data-testid="master-scrim" onMouseDown={(e) => e.target === e.currentTarget && ctl.close()}>{list}</div>
      )}
    </div>
  );
}

// "FILTERS" / "FILTERED ENTRIES" captions in the list.
export function SectionLabel({ children }) {
  return <h3 className="fa-master-label">{children}</h3>;
}

// One filter row: icon, label, the value (muted) and a chevron. Tapping opens its picker.
export function FilterRow({ icon, label, value, onClick }) {
  return (
    <button type="button" className="fa-filter-row" onClick={onClick} aria-label={`${label}: ${value}`}>
      {icon && <span className="fa-filter-icon" aria-hidden="true"><Icon name={icon} size={18} /></span>}
      <span className="fa-filter-label">{label}</span>
      <span className="fa-filter-value">{value}</span>
      <Icon name="right" size={14} className="fa-row-chev" />
    </button>
  );
}

/*
 * A picker pushed inside the list (iOS style): "< Filters" back, the title, then the choices.
 * options: [[key, label]]. multi: value is { key: bool } and taps toggle; else value is a key
 * and a tap picks and goes back.
 */
export function MasterPicker({ title, options = [], value, multi = false, onChange, onBack, children = null }) {
  return (
    <div className="fa-picker" role="group" aria-label={title}>
      <div className="fa-picker-head">
        <button type="button" className="fa-back fa-link" onClick={onBack}><Icon name="left" size={16} />Filters</button>
        <h3>{title}</h3>
      </div>
      <div className="fa-group fa-picker-list" role="listbox" aria-label={title} aria-multiselectable={multi || undefined}>
        {options.map(([k, l]) => {
          const on = multi ? Boolean(value?.[k]) : value === k;
          return (
            <button key={k} type="button" role="option" aria-selected={on} className={`fa-picker-row${on ? ' on' : ''}`}
              onClick={() => { if (multi) onChange({ ...value, [k]: !on }); else { onChange(k); onBack(); } }}>
              <span>{l}</span>{on && <Icon name="check" size={16} />}
            </button>
          );
        })}
      </div>
      {children}
    </div>
  );
}

// Under the list: "Refreshed …" and ↻ Refresh.
export function MasterFooter({ onRefresh }) {
  const f = useField();
  const now = useTicker();
  return (
    <div className="fa-master-foot">
      <span className="fa-refreshed">{refreshedText(f.refreshedAt, now)}</span>
      <button type="button" className="fa-action" onClick={onRefresh || (() => f.refresh())}><Icon name="refresh" size={16} /><span>Refresh</span></button>
    </div>
  );
}
