import { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';

/*
 * Horizontal strip of label-over-value cells separated by vertical rules.
 * On desktop the cells share the width equally, as in HeavyJob.
 * cells: [{ key, label, value, icon, onClick, title, popover }]
 * A cell with onClick renders as a button (opens a picker or the filter panel).
 * A cell with popover renders as a button that opens that content under it;
 * popover may be a function receiving close().
 */
function PopCell({ c, body }) {
  const [open, setOpen] = useState(false);
  const ref = useRef();
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div className="hj-strip-cell hj-strip-popcell" ref={ref}>
      <button type="button" className="hj-strip-popbtn" aria-expanded={open} title={c.title} onClick={() => setOpen(!open)}>{body}</button>
      {open && (
        <div className="hj-strip-pop" role="dialog" aria-label={c.title || c.label}>
          {typeof c.popover === 'function' ? c.popover(() => setOpen(false)) : c.popover}
        </div>
      )}
    </div>
  );
}

export default function FilterStrip({ cells = [], children, className = '' }) {
  return (
    <div className={`hj-filter-strip ${className}`} role="group" aria-label="Filters">
      {cells.map((c) => {
        const body = (
          <>
            <span className="hj-strip-label">{c.label}</span>
            <span className="hj-strip-value">
              {c.icon && <Icon name={c.icon} size={13} />}
              <span>{c.value == null || c.value === '' ? 'All' : c.value}</span>
              {(c.onClick || c.popover) && <Icon name="down" size={11} className="hj-strip-caret" />}
            </span>
          </>
        );
        if (c.popover) return <PopCell key={c.key} c={c} body={body} />;
        return c.onClick ? (
          <button key={c.key} type="button" className="hj-strip-cell" onClick={c.onClick} title={c.title}>{body}</button>
        ) : (
          <div key={c.key} className="hj-strip-cell" title={c.title}>{body}</div>
        );
      })}
      {children && <div className="hj-strip-extra">{children}</div>}
    </div>
  );
}
