import { Link } from 'react-router-dom';
import Icon from '../../components/hj/Icon.jsx';
import FilterPanel from '../../components/hj/FilterPanel.jsx';
import { StatusSteps } from '../../components/hj/StatusIcon.jsx';
import { Spinner, NothingToDisplay } from '../../components/hj/Feedback.jsx';
import { groupByDate, STATUS_LINE } from '../../lib/timecards.js';
import { useHideTestData, withoutTest } from '../../lib/testData.js';

// Icon before the status words, like HeavyJob's "$ Sent to Payroll".
const ROW_ICON = { sent_to_payroll: 'dollar', approved: 'check', submitted: 'plane', rejected: 'x' };

/*
 * Pinned "Time Cards" list on the right of the workspace.
 * Presentational: the container passes cards, loading state and handlers.
 * view: 'list' | 'filter' — Filter swaps the panel to the filter view.
 */
export default function PinnedList({
  cards, loading, error, selectedId, view = 'list', onView,
  onRefresh, onUnpin, filterSections, filterValue, onApplyFilter, isOffice, title = 'Time Cards',
}) {
  if (view === 'filter') {
    return (
      <div className="tc-list">
        <FilterPanel
          inline
          title="Time Card Filters"
          backLabel="Back to time card list"
          sections={filterSections}
          value={filterValue}
          onApply={onApplyFilter}
          onClose={() => onView('list')}
        />
      </div>
    );
  }
  const [hideTest] = useHideTestData();
  const groups = groupByDate(withoutTest(cards || [], hideTest));
  return (
    <div className="tc-list">
      <div className="tc-list-title">{title}</div>
      <div className="tc-list-toolbar">
        <button type="button" className="tc-tool" onClick={() => onView('filter')}><Icon name="funnel" size={12} />Filter</button>
        <span className="tc-sep" aria-hidden="true">|</span>
        <button type="button" className="tc-tool" onClick={onRefresh}><Icon name="refresh" size={12} />Refresh</button>
        {onUnpin && <>
          <span className="tc-sep tc-unpin" aria-hidden="true">|</span>
          <button type="button" className="tc-tool tc-unpin" onClick={onUnpin}><Icon name="unpin" size={12} />Un-Pin</button>
        </>}
        {isOffice && <>
          <span className="tc-sep" aria-hidden="true">|</span>
          <Link to="/cards?view=table" className="tc-tool" title="Approve selected cards or download the list"><Icon name="columns" size={12} />Table</Link>
        </>}
      </div>
      <div className="tc-list-links">
        <Link to="/new" className="hj-link-btn"><Icon name="plus" size={12} />New Time Card</Link>
      </div>
      {error && <p className="error small">{String(error)}</p>}
      <div className="tc-list-scroll">
        {loading ? <Spinner /> : groups.length === 0 ? <NothingToDisplay /> : groups.map((g) => (
          <section key={g.date} className="tc-date-group" aria-label={g.label}>
            <div className="tc-date-bar">{g.label}</div>
            <ul>
              {g.cards.map((c) => (
                <li key={c.id}>
                  <Link to={`/card/${c.id}`} className={`tc-row ${c.id === selectedId ? 'selected' : ''}`} aria-current={c.id === selectedId ? 'true' : undefined}>
                    <span className="tc-row-top">
                      <b className="tc-row-name">{c.foreman_name}</b>
                      <StatusSteps status={c.status} />
                    </span>
                    <span className="tc-row-job"><Icon name="jobs" size={12} />{c.job_number} {c.job_name}{c.shift > 1 ? ` · Shift ${c.shift}` : ''}</span>
                    <span className={`tc-row-status s-text-${c.status}`}>
                      {ROW_ICON[c.status] && <Icon name={ROW_ICON[c.status]} size={11} />}{STATUS_LINE[c.status] || c.status}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
