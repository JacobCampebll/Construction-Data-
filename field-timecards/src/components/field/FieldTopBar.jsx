import Icon from '../hj/Icon.jsx';
import { useField } from './context.js';

/*
 * Work Plan top bar: title on the left; Sync (red dot while anything is unsent),
 * List / Grid and Settings on the right.
 */
export default function FieldTopBar({ title = 'Work Plan' }) {
  const f = useField();
  const unsent = f.queue.length > 0;
  return (
    <header className="fa-topbar">
      <h1 className="fa-topbar-title"><Icon name="cone" size={22} />{title}</h1>
      <div className="fa-topbar-icons">
        <button type="button" className="fa-icon-btn" aria-label={unsent ? `Sync (${f.queue.length} unsent)` : 'Sync'} onClick={() => f.refresh()}>
          <Icon name="refresh" size={24} />
          {unsent && <span className="fa-dot" data-testid="sync-dot" aria-hidden="true" />}
        </button>
        <button
          type="button" className="fa-icon-btn" aria-label={f.view === 'list' ? 'Grid view' : 'List view'}
          aria-pressed={f.view === 'list'} onClick={() => f.setView(f.view === 'list' ? 'grid' : 'list')}
        >
          <Icon name={f.view === 'list' ? 'dashboard' : 'menu'} size={24} />
        </button>
        <button type="button" className="fa-icon-btn" aria-label="Settings" onClick={() => f.openSettings()}>
          <Icon name="gear" size={24} />
        </button>
      </div>
    </header>
  );
}
