import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../hj/Icon.jsx';

/*
 * A touch menu under a Field App button. trigger: the button's content; items like MenuButton's
 * ({ key, label, icon, onClick, to, disabled, danger } or { key, divider }). Escape closes it.
 */
export default function FieldMenu({ trigger, ariaLabel, items = [], className = '', buttonClass = 'fa-tool', align = 'right', up = false }) {
  const [open, setOpen] = useState(false);
  const ref = useRef();
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('touchstart', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('touchstart', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div className={`fa-pop ${className}`} ref={ref}>
      <button type="button" className={buttonClass} aria-label={ariaLabel} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {trigger}
      </button>
      {open && (
        <div className={`fa-menu ${align === 'left' ? 'left' : ''}${up ? ' up' : ''}`} role="menu" aria-label={ariaLabel}>
          {items.filter(Boolean).map((it) => {
            if (it.divider) return <hr key={it.key} className="fa-menu-sep" />;
            const body = <>{it.icon && <Icon name={it.icon} size={18} />}<span>{it.label}</span></>;
            const cls = `fa-menu-item${it.danger ? ' danger' : ''}`;
            if (it.to && !it.disabled) return <Link key={it.key} to={it.to} className={cls} role="menuitem" onClick={() => setOpen(false)}>{body}</Link>;
            return (
              <button key={it.key} type="button" className={cls} role="menuitem" disabled={it.disabled} title={it.title}
                onClick={() => { setOpen(false); it.onClick?.(); }}>{body}</button>
            );
          })}
        </div>
      )}
    </div>
  );
}
