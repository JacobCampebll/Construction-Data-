import { useEffect } from 'react';
import Icon from '../../components/hj/Icon.jsx';
import { CC_OPTION_SECTIONS, CC_UNTRACKED } from '../../lib/digest.js';

/*
 * "Cost Code Options" slide-out (opened by the orange gear tab on the band): icon tiles per
 * section, selected tiles dark and bold. Changes apply at once; the page saves them.
 * Supplies and Misc 1-3 have no data in TACCon yet, so their tiles are disabled.
 */
export default function CostCodeOptions({ open, value, onChange, onClose, isOffice = true }) {
  useEffect(() => {
    if (!open) return undefined;
    const k = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, onClose]);
  const toggle = (key) => onChange(value.includes(key) ? value.filter((k) => k !== key) : [...value, key]);
  return (
    <aside className={`hj-filter-panel dg-ccopts ${open ? 'is-open' : ''}`} aria-label="Cost Code Options" aria-hidden={!open}>
      <div className="hj-filter-head"><span>Cost Code Options</span>
        <button type="button" className="hj-filter-close" aria-label="Close" onClick={onClose}><Icon name="close" size={13} /></button>
      </div>
      <div className="hj-filter-body">
        {CC_OPTION_SECTIONS.map((s) => (
          <section key={s.key} className="dg-ccopts-sec">
            <h3>{s.label}</h3>
            <div className="dg-tiles">
              {s.items.map((o) => {
                const noCost = o.cost && !isOffice;
                const off = o.disabled || noCost;
                const on = !off && value.includes(o.key);
                return (
                  <button key={o.key} type="button" className={`dg-tile ${on ? 'on' : ''}`} aria-pressed={on} disabled={off}
                    title={o.disabled ? CC_UNTRACKED : noCost ? 'Costs are shown to the office only' : undefined}
                    aria-label={`${{ labor: 'Labor ', equipment: 'Equipment ' }[s.key] || ''}${o.label}`}
                    onClick={() => toggle(o.key)}>
                    <Icon name={o.icon} size={18} /><span>{o.label}</span>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </aside>
  );
}
