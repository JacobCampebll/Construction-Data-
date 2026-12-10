import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../../components/hj/Icon.jsx';
import FilterPanel from '../../components/hj/FilterPanel.jsx';
import { StatusSteps } from '../../components/hj/StatusIcon.jsx';
import { Spinner, NothingToDisplay } from '../../components/hj/Feedback.jsx';
import { groupByDate } from '../../lib/timecards.js';
import { useHideTestData, withoutTest } from '../../lib/testData.js';

/*
 * "Time Cards" list panel on the right of the workspace, laid out like HeavyJob's:
 * title bar, three equal toolbar cells (Filter | Refresh | Un-Pin), a centered
 * "New Time Card" link, then cards under date bars. Filter swaps the body for the
 * filter view in the same panel; the title bar stays.
 * Presentational: the container passes cards, loading state and handlers.
 *
 * pinned: false when the panel floats (Un-Pin). Then the title bar gets a drag
 * handle (.tc-drag, moved by SplitLayout) and an X (onHide), and the third cell reads Pin.
 * sort: 'date' groups rows under date bars; 'job' / 'foreman' show a flat list.
 * scope / onScope: office "My cards" toggle in the footer.
 */
export default function PinnedList({
  cards, loading, error, selectedId, view = 'list', onView,
  onRefresh, onUnpin, onPin, onHide, pinned = true, filterSections, filterValue, onApplyFilter,
  isOffice, sort = 'date', scope, onScope, weekStart,
}) {
  const [hideTest] = useHideTestData();
  const scrollRef = useRef(null);
  const shown = withoutTest(cards || [], hideTest);
  const groups = sort === 'date' ? groupByDate(shown) : [{ date: 'all', label: null, cards: shown }];

  // Bring the open card's row into view once the list has loaded (B5).
  useEffect(() => {
    if (view !== 'list' || loading || !selectedId) return;
    const el = scrollRef.current?.querySelector('.tc-row.selected');
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
  }, [view, loading, selectedId, cards]);

  const titleBar = (
    <div className="tc-list-title">
      {!pinned && (
        <button type="button" className="tc-drag" aria-label="Move time card list" title="Drag to move">
          <Icon name="grip" size={14} />
        </button>
      )}
      <span className="tc-list-title-text">Time Cards</span>
      {!pinned && onHide && (
        <button type="button" className="tc-list-x" aria-label="Close time card list" onClick={onHide}><Icon name="close" size={14} /></button>
      )}
    </div>
  );

  if (view === 'filter') {
    return (
      <div className="tc-list">
        {titleBar}
        <FilterPanel
          inline
          title="Time Cards"
          backLabel="Back to time card list"
          sections={filterSections}
          value={filterValue}
          onApply={onApplyFilter}
          onClose={() => onView('list')}
          weekStart={weekStart}
        />
      </div>
    );
  }

  return (
    <div className="tc-list">
      {titleBar}
      <div className="tc-list-toolbar">
        <button type="button" className="tc-tool" onClick={() => onView('filter')}><Icon name="funnel" size={12} />Filter</button>
        <button type="button" className="tc-tool" onClick={onRefresh}><Icon name="refresh" size={12} />Refresh</button>
        {pinned
          ? <button type="button" className="tc-tool tc-unpin" onClick={onUnpin}><Icon name="unpin" size={12} />Un-Pin</button>
          : <button type="button" className="tc-tool tc-unpin" onClick={onPin}><Icon name="pin" size={12} />Pin</button>}
      </div>
      <div className="tc-list-links">
        <Link to="/new" className="hj-link-btn"><Icon name="pluscircle" size={14} />New Time Card</Link>
      </div>
      {error && <p className="error small">{String(error)}</p>}
      <div className="tc-list-scroll" ref={scrollRef}>
        {loading ? <Spinner /> : shown.length === 0 ? <NothingToDisplay /> : groups.map((g) => (
          <section key={g.date} className="tc-date-group" aria-label={g.label || 'Time cards'}>
            {g.label && <div className="tc-date-bar">{g.label}</div>}
            <ul>
              {g.cards.map((c) => <ListRow key={c.id} c={c} selected={c.id === selectedId} />)}
            </ul>
          </section>
        ))}
      </div>
      {isOffice && (
        <div className="tc-list-foot">
          <Link to="/cards?view=table" className="hj-link-btn" title="Approve selected cards or download the list"><Icon name="columns" size={12} />Table view</Link>
          {onScope && (
            <button type="button" className="hj-link-btn" aria-pressed={scope === 'mine'} onClick={() => onScope(scope === 'mine' ? 'all' : 'mine')}>
              <Icon name="user" size={12} />{scope === 'mine' ? 'All cards' : 'My cards'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// Line 1: foreman (bold) + status icons. Line 2: clock + shift, "JOB: NAME".
// Line 3 only once sent to payroll: "$ Sent to Payroll".
function ListRow({ c, selected }) {
  return (
    <li>
      <Link to={`/card/${c.id}`} className={`tc-row ${selected ? 'selected' : ''}`} aria-current={selected ? 'true' : undefined}>
        <span className="tc-row-top">
          <b className="tc-row-name">{c.foreman_name}</b>
          <StatusSteps card={c} />
        </span>
        <span className="tc-row-job">
          <span className="tc-row-shift"><Icon name="timecard" size={12} />{c.shift || 1}</span>
          <span className="tc-row-jobtext">{c.job_number}: {c.job_name}</span>
        </span>
        {c.status === 'sent_to_payroll' && (
          <span className="tc-row-status"><Icon name="dollar" size={11} />Sent to Payroll</span>
        )}
      </Link>
    </li>
  );
}
