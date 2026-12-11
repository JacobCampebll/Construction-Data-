import { Link } from 'react-router-dom';
import Icon from '../hj/Icon.jsx';
import FieldMenu from './FieldMenu.jsx';

/*
 * Bottom toolbar (HeavyJob time card): icon over a short label, centered, with an optional
 * right slot. items: [{ key, label, icon, onClick, to, menu: [...], disabled }].
 */
export default function FieldToolbar({ items = [], right = null, label = 'Time card tools' }) {
  return (
    <nav className="fa-toolbar" aria-label={label}>
      <div className="fa-toolbar-items">
        {items.filter(Boolean).map((it) => {
          const body = <><Icon name={it.icon} size={22} /><span>{it.label}</span></>;
          if (it.menu) return <FieldMenu key={it.key} trigger={body} ariaLabel={it.label} items={it.menu} up align="left" />;
          if (it.to) return <Link key={it.key} to={it.to} className="fa-tool">{body}</Link>;
          return <button key={it.key} type="button" className="fa-tool" disabled={it.disabled} onClick={it.onClick}>{body}</button>;
        })}
      </div>
      {right && <div className="fa-toolbar-right">{right}</div>}
    </nav>
  );
}
