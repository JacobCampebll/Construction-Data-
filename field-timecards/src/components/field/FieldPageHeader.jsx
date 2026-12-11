import { Link } from 'react-router-dom';
import Icon from '../hj/Icon.jsx';

/*
 * Field sub-page header: "< Home" on the left, the title centered, actions on the right
 * (Refresh, Send …). onToggleMaster adds the split-pane list button left of the back link.
 * actions: [{ key, label, icon, onClick, disabled, node }] (node: a custom element such as a menu).
 */
export default function FieldPageHeader({ back = { label: 'Home', to: '/field' }, title, actions = [], onToggleMaster, toggleLabel = 'Show list' }) {
  return (
    <header className="fa-pagehead">
      <div className="fa-pagehead-left">
        {onToggleMaster && (
          <button type="button" className="fa-icon-btn" aria-label={toggleLabel} onClick={onToggleMaster}><Icon name="columns" size={20} /></button>
        )}
        {back && <Link to={back.to} className="fa-back" aria-label={back.label ? undefined : 'Back to Work Plan'}><Icon name="left" size={18} />{back.label}</Link>}
      </div>
      <h1 className="fa-pagehead-title">{title}</h1>
      <div className="fa-pagehead-actions">
        {actions.filter(Boolean).map((a) => (a.node ? <span key={a.key || a.label}>{a.node}</span> : (
          <button key={a.key || a.label} type="button" className="fa-action" disabled={a.disabled} onClick={a.onClick} aria-label={a.ariaLabel}>
            {a.icon && <Icon name={a.icon} size={18} />}{a.label && <span>{a.label}</span>}
          </button>
        )))}
      </div>
    </header>
  );
}
