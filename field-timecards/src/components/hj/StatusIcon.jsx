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

// The three workflow steps, lit as the card reaches them.
export function StatusSteps({ status }) {
  if (status === 'draft') return <span className="hj-steps"><StatusIcon status="draft" /></span>;
  if (status === 'rejected') return <span className="hj-steps"><StatusIcon status="rejected" /></span>;
  const f = statusFlags(status);
  const step = (on, name, cls, text) => (
    <span className={`hj-status-icon ${on ? cls : 'st-off'}`} title={text} data-on={on ? '1' : '0'}>
      <Icon name={name} size={13} /><span className="hj-sr">{text}{on ? '' : ' (not yet)'}</span>
    </span>
  );
  return (
    <span className="hj-steps">
      {step(f.submitted, 'plane', 'st-submitted', 'Submitted')}
      {step(f.approved, 'check', 'st-approved', 'Approved')}
      {step(f.sent, 'dollar', 'st-sent', 'Sent to Payroll')}
    </span>
  );
}
