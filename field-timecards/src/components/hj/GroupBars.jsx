import { useState } from 'react';
import Icon from './Icon.jsx';

/*
 * HeavyJob's group bars (Setup Filters, Transaction Tags): a first row "+ Add Group",
 * then one gray bar per group: › chevron (turns when open), the name, and at the right
 * a green "✎ Edit" link and, when onDelete is given, a red "⊖ Delete" link.
 * groups: [{ key, label, count?, children }] - children shows under an open bar.
 */
export default function GroupBars({ groups = [], onAdd, onEdit, onDelete, addLabel = 'Add Group', initialOpen = [], empty }) {
  const [open, setOpen] = useState(() => new Set(initialOpen));
  const flip = (k) => setOpen((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });
  return (
    <div className="hj-group-bars">
      {onAdd && (
        <div className="hj-group-bars-add">
          <button type="button" className="hj-link-btn plain" onClick={onAdd}><Icon name="plus" size={12} />{addLabel}</button>
        </div>
      )}
      {groups.length === 0 && empty}
      {groups.map((g) => {
        const isOpen = open.has(g.key);
        return (
          <section key={g.key} className={`hj-group-bars-item${isOpen ? ' open' : ''}`}>
            <div className="hj-group-bar-row">
              <button type="button" className="hj-group-bar-toggle" aria-expanded={isOpen} onClick={() => flip(g.key)}>
                <span className="hj-group-chev" aria-hidden="true">›</span>
                <span className="hj-group-name">{g.label}</span>
                {g.count != null && <span className="hj-group-count">({g.count})</span>}
              </button>
              <span className="hj-group-bar-links">
                {onEdit && (
                  <button type="button" className="hj-bar-link edit" aria-label={`Edit ${g.label}`} onClick={() => onEdit(g)}>
                    <Icon name="pencil" size={11} />Edit
                  </button>
                )}
                {onDelete && (
                  <button type="button" className="hj-bar-link delete" aria-label={`Delete ${g.label}`} onClick={() => onDelete(g)}>
                    <Icon name="minus" size={11} />Delete
                  </button>
                )}
              </span>
            </div>
            {isOpen && <div className="hj-group-bar-body">{g.children}</div>}
          </section>
        );
      })}
    </div>
  );
}
