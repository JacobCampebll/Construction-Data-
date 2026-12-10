import Icon from './Icon.jsx';

// Lightweight template bar: a select plus star / globe / gear icon buttons.
// groups: [[groupLabel, [[value, label], ...]], ...] renders optgroups instead of options.
export function ReportTemplateBar({ value, options = [], groups, onChange, label = 'Template', children }) {
  return (
    <div className="hj-template-bar no-print">
      <span className="hj-template-label">{label}</span>
      <select className="hj-template-select" value={value} onChange={(e) => onChange?.(e.target.value)} aria-label={label}>
        {groups
          ? groups.map(([g, items]) => <optgroup key={g} label={g}>{items.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</optgroup>)
          : options.map((o) => {
            const [v, l] = Array.isArray(o) ? o : [o, o];
            return <option key={v} value={v}>{l}</option>;
          })}
      </select>
      <button type="button" className="hj-icon-btn" title="Favorite" aria-label="Favorite"><Icon name="star" /></button>
      <button type="button" className="hj-icon-btn" title="Shared template" aria-label="Shared template"><Icon name="globe" /></button>
      <button type="button" className="hj-icon-btn" title="Template settings" aria-label="Template settings"><Icon name="setup" /></button>
      {children}
    </div>
  );
}

// White paper sheet on the gray page with the green print button on the right. Reports with the
// Print tab under the funnel (Daily, Weekly) pass printButton={false}: the tab prints them.
export default function ReportSheet({ title, onPrint, toolbar, children, printButton = true }) {
  const print = onPrint || (() => window.print());
  return (
    <div className="hj-report">
      {toolbar}
      <div className="hj-report-canvas">
        <div className="hj-sheet">
          <div className="hj-sheet-head">
            {title && <h2 className="hj-sheet-title">{title}</h2>}
            {printButton && <button type="button" className="btn hj-btn print no-print" onClick={print}><Icon name="print" size={13} />Print</button>}
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}
