import { useEffect, useRef } from 'react';

/*
 * A side or bottom sheet for the Field App. Focus moves inside on open and stays there
 * (Tab wraps); Escape or the backdrop closes it.
 */
export default function FieldSheet({ title, onClose, children, side = 'right', actions = null, className = '', closeLabel = 'Close' }) {
  const ref = useRef();
  useEffect(() => {
    const el = ref.current;
    const first = el?.querySelector('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
    first?.focus();
    const key = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
      if (e.key !== 'Tab' || !el) return;
      const all = [...el.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])')];
      if (!all.length) return;
      const [a, z] = [all[0], all[all.length - 1]];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [onClose]);
  return (
    <div className="fa-sheet-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`fa-sheet fa-sheet-${side} ${className}`} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div className="fa-sheet-head">
          <button type="button" className="fa-link" onClick={onClose}>{closeLabel}</button>
          <h2>{title}</h2>
          <span className="fa-sheet-actions">{actions}</span>
        </div>
        <div className="fa-sheet-body">{children}</div>
      </div>
    </div>
  );
}
