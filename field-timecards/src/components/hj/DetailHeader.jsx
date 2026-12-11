import Icon from './Icon.jsx';

/*
 * Setup detail header (HeavyJob 19, 31): a small gray "✎ Edit" tab centered above the
 * title, "CODE: Description" title, ⏻ Active / Inactive, optional "Applied to N jobs"
 * with a "+View/select jobs" link, extra meta (address, coordinates) and, at the right,
 * a version select labeled VIEWING CURRENT RATES (green, never teal) or other actions.
 */
export default function DetailHeader({
  code, title, active, jobsCount, onViewJobs, onEdit, meta, right,
  versions, version, onVersion, versionLabel = 'VIEWING CURRENT RATES', level = 1,
}) {
  const H = level === 1 ? 'h1' : 'h2';
  return (
    <header className="hj-detail-head">
      {onEdit && (
        <div className="hj-detail-edit-row">
          <button type="button" className="hj-detail-edit" onClick={onEdit}><Icon name="pencil" size={11} />Edit</button>
        </div>
      )}
      <div className="hj-detail-main">
        <div className="hj-detail-text">
          <H className="hj-detail-title">{code}{title ? `: ${title}` : ''}</H>
          <div className="hj-detail-meta">
            {active != null && (
              <span className={`hj-detail-status${active ? ' on' : ''}`}><Icon name="power" size={12} />{active ? 'Active' : 'Inactive'}</span>
            )}
            {jobsCount != null && (
              <span className="hj-detail-jobs"><Icon name="user" size={12} />Applied to {jobsCount} job{jobsCount === 1 ? '' : 's'}
                {onViewJobs && <button type="button" className="hj-link-btn plain" onClick={onViewJobs}>+View/select jobs</button>}
              </span>
            )}
            {meta}
          </div>
        </div>
        <div className="hj-detail-right">
          {versions && (
            <select className="hj-version-select" aria-label={versionLabel} value={version} onChange={(e) => onVersion?.(e.target.value)}>
              {versions.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          )}
          {right}
        </div>
      </div>
    </header>
  );
}
