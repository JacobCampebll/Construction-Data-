import Icon from './Icon.jsx';

/*
 * Horizontal strip of label-over-value cells separated by vertical rules.
 * cells: [{ key, label, value, icon, onClick, title }]
 * A cell with onClick renders as a button (opens a picker or the filter panel).
 */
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
              {c.onClick && <Icon name="down" size={11} className="hj-strip-caret" />}
            </span>
          </>
        );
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
