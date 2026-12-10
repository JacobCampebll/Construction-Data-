import { useEffect, useRef } from 'react';
import Icon from './Icon.jsx';

// Eye button with a list of columns to show or hide. hidden: Set of column keys.
export default function ColumnChooser({ columns, hidden, setHidden, open, setOpen }) {
  const ref = useRef();
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open, setOpen]);
  return (
    <div className="hj-chooser" ref={ref}>
      <button type="button" className="btn hj-btn outline sf-eye" aria-label="Show or hide columns" title="Show or hide columns" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="eye" size={13} />
      </button>
      {open && (
        <div className="hj-chooser-menu right" role="menu">
          {columns.map((c) => (
            <label key={c.key} className="hj-radio">
              <input type="checkbox" checked={!hidden.has(c.key)}
                onChange={() => setHidden((h) => { const n = new Set(h); n.has(c.key) ? n.delete(c.key) : n.add(c.key); return n; })} />{c.label}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
