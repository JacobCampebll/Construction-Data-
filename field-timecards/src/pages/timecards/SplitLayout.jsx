import Icon from '../../components/hj/Icon.jsx';

/*
 * Desktop split: work area on the left, pinned list (~300px) on the right.
 * Un-pinned, the list shrinks to a thin rail with a Pin button.
 * Phones stack the two; `phoneFocus` hides the list while a card is open.
 */
export default function SplitLayout({ left, right, pinned = true, onPin, phoneFocus = false }) {
  return (
    <div className={`tc-split ${pinned ? 'pinned' : 'unpinned'} ${phoneFocus ? 'phone-focus' : ''}`}>
      <div className="tc-left">{left}</div>
      <aside className="tc-right" aria-label="Time card list">
        {/* Phones always show the list; Un-Pin only applies on desktop. */}
        <div className="tc-right-list">{right}</div>
        {!pinned && (
          <button type="button" className="tc-rail" onClick={onPin} aria-label="Pin time card list" title="Pin time card list">
            <Icon name="pin" size={14} /><span>Time Cards</span>
          </button>
        )}
      </aside>
    </div>
  );
}

