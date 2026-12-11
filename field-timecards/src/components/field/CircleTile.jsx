import { Link } from 'react-router-dom';
import Icon from '../hj/Icon.jsx';

/*
 * One Work Plan tool: a big round button with its label under it. The whole tile is the tap
 * target. variant 'solid' (manager tools, filled green) | 'ring' (field tools, green ring).
 * view 'list' draws the same tool as a grouped-list row.
 */
export default function CircleTile({ icon, label, to, variant = 'ring', badge, overlay, view = 'grid', onClick }) {
  if (view === 'list') {
    return (
      <Link to={to} className="fa-row" onClick={onClick}>
        <span className={`fa-row-icon ${variant}`} aria-hidden="true"><Icon name={icon} size={22} /></span>
        <span className="fa-row-label">{label}</span>
        {badge ? <span className="fa-tile-badge">{badge}</span> : null}
        <Icon name="right" size={14} className="fa-row-chev" />
      </Link>
    );
  }
  return (
    <Link to={to} className={`fa-tile fa-tile-${variant}`} onClick={onClick}>
      <span className="fa-circle" aria-hidden="true">
        <Icon name={icon} size={variant === 'solid' ? 56 : 44} />
        {overlay && <span className="fa-circle-overlay"><Icon name={overlay} size={18} /></span>}
      </span>
      <span className="fa-tile-label">{label}</span>
      {badge ? <span className="fa-tile-badge">{badge}</span> : null}
    </Link>
  );
}
