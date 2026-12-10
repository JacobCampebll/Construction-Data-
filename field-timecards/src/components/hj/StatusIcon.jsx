import Icon from './Icon.jsx';
import { STATUS_LINE, statusFlags } from '../../lib/timecards.js';

const MAIN = {
  draft: ['circle', 'st-draft'],
  submitted: ['plane', 'st-submitted'],
  approved: ['check', 'st-approved'],
  sent_to_payroll: ['dollar', 'st-sent'],
  rejected: ['x', 'st-rejected'],
};

// One icon for a card's current status: empty circle, paper plane, green check, $ or red x.
export default function StatusIcon({ status, size = 14, label = true }) {
  const [name, cls] = MAIN[status] || MAIN.draft;
  return (
    <span className={`hj-status-icon ${cls}`} title={STATUS_LINE[status] || status}>
      <Icon name={name} size={size} title={label ? undefined : STATUS_LINE[status]} />
      {label && <span className="hj-sr">{STATUS_LINE[status] || status}</span>}
    </span>
  );
}

/*
 * Right-hand icons on a Time Cards list row, as in HeavyJob:
 *   draft -> nothing; submitted -> paper plane;
 *   approved / sent -> green check + green ring (the ring fills in once accounting reviewed);
 *   rejected -> red x.
 * Only steps the card has reached are drawn; labels are positive statements.
 */
export function StatusSteps({ status, card }) {
  const c = card || { status };
  const st = c.status;
  if (st === 'submitted') {
    return <span className="hj-steps"><span className="hj-status-icon st-submitted" title="Submitted" aria-label="Submitted" role="img"><Icon name="plane" size={13} /></span></span>;
  }
  if (st === 'rejected') {
    return <span className="hj-steps"><span className="hj-status-icon st-rejected" title="Rejected" aria-label="Rejected" role="img"><Icon name="x" size={13} /></span></span>;
  }
  if (st === 'approved' || st === 'sent_to_payroll') {
    const reviewed = statusFlags(st, c).reviewed;
    return (
      <span className="hj-steps">
        <span className="hj-status-icon st-approved" title="Approved" aria-label="Approved" role="img"><Icon name="checkcircle" size={14} /></span>
        {reviewed
          ? <span className="hj-status-icon st-approved" title="Reviewed" aria-label="Reviewed" role="img"><Icon name="checkcirclefill" size={14} /></span>
          : <span className="hj-status-icon st-approved st-ring" aria-hidden="true"><Icon name="ring" size={14} /></span>}
      </span>
    );
  }
  return null;
}
