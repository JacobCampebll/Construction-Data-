import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from './Icon.jsx';

/*
 * Dropdown button ("More Actions ▾").
 * items: [{ key, label, icon, onClick, to, disabled, title, danger }] or { key, divider: true }
 */
export default function MenuButton({ label = 'More Actions', items = [], align = 'right', className = '', icon, variant = 'outline', ariaLabel }) {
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
    <div className={`hj-pop hj-menubutton ${className}`} ref={ref}>
      <button
        type="button"
        className={{ link: 'hj-link-btn hj-more-link', approve: 'btn hj-btn approve hj-caret' }[variant] || 'btn hj-btn outline'}
        aria-haspopup="menu" aria-expanded={open} aria-label={ariaLabel} onClick={() => setOpen(!open)}
      >
        {icon && <Icon name={icon} size={13} />}{label}{label ? ' ' : ''}<Icon name="down" size={11} />
      </button>
      {open && (
        <div className={`hj-menu ${align === 'left' ? 'left' : ''}`} role="menu">
          {items.filter(Boolean).map((it) => {
            if (it.divider) return <hr key={it.key} className="hj-menu-sep" />;
            const body = <>{it.icon && <Icon name={it.icon} size={14} />}{it.label}</>;
            const cls = `hj-menu-item ${it.danger ? 'danger' : ''}`;
            if (it.to && !it.disabled) {
              return <Link key={it.key} to={it.to} className={cls} role="menuitem" onClick={() => setOpen(false)}>{body}</Link>;
            }
            return (
              <button key={it.key} type="button" className={cls} role="menuitem" disabled={it.disabled} title={it.title}
                onClick={() => { setOpen(false); it.onClick?.(); }}>
                {body}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
