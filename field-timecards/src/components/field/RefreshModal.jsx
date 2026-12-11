import FieldSheet from './FieldSheet.jsx';

/*
 * "Refresh Data?" (HeavyJob): New Changes Only reloads the page's rows; Full Refresh also
 * clears the cached job lists and weather first. Cancel leaves everything as it is.
 */
export default function RefreshModal({ onRefresh, onClose }) {
  return (
    <FieldSheet title="Refresh Data?" onClose={onClose} side="center" className="fa-refresh-sheet">
      <p className="fa-muted">Get the latest from the office. Anything not yet sent stays on this iPad.</p>
      <div className="fa-stack">
        <button type="button" className="fa-btn primary" onClick={() => { onRefresh('changes'); onClose(); }}>New Changes Only</button>
        <button type="button" className="fa-btn" onClick={() => { onRefresh('full'); onClose(); }}>Full Refresh</button>
        <button type="button" className="fa-btn ghost" onClick={onClose}>Cancel</button>
      </div>
    </FieldSheet>
  );
}
