import Icon from '../hj/Icon.jsx';
import FieldSheet from './FieldSheet.jsx';

/*
 * A bottom sheet with one list to pick from (the Near Miss / Incident selector buttons).
 * options: [value] or [[value, label]].
 */
export default function PickSheet({ title, options = [], value, onPick, onClose }) {
  const opts = options.map((o) => (Array.isArray(o) ? o : [o, o]));
  return (
    <FieldSheet title={title} onClose={onClose} side="bottom">
      <ul className="fa-list" aria-label={title}>
        {opts.map(([k, l]) => (
          <li key={k}>
            <button type="button" className={`fa-row${value === k ? ' on' : ''}`} aria-pressed={value === k} onClick={() => { onPick(k); onClose(); }}>
              <span className="fa-row-label">{l}</span>
              {value === k && <span className="fa-row-check"><Icon name="check" size={20} /></span>}
            </button>
          </li>
        ))}
      </ul>
    </FieldSheet>
  );
}

// A green outlined selector button: the prompt until a value is picked.
export function Selector({ prompt, value, label, onClick, required = false }) {
  return (
    <button type="button" className={`fa-selector${value ? ' filled' : ''}`} aria-label={label ? `${label}: ${value || prompt}` : undefined} onClick={onClick}>
      {value || `${prompt}${required ? '*' : ''}`}
    </button>
  );
}
