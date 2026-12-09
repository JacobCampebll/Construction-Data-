import Icon from './Icon.jsx';

// Button hierarchy: solid blue Add, outlined blue Import, blue text links,
// red outlined Reject, blue outlined Revise, bright blue Run/Upload.
export function AddButton({ children = 'Add', ...p }) {
  return <button type="button" className="btn hj-btn primary" {...p}><Icon name="plus" size={12} />{children}</button>;
}

export function ImportButton({ children = 'Import', ...p }) {
  return <button type="button" className="btn hj-btn outline" {...p}><Icon name="cloud" size={13} />{children}</button>;
}

export function LinkButton({ icon, children, ...p }) {
  return <button type="button" className="hj-link-btn" {...p}>{icon && <Icon name={icon} size={13} />}{children}</button>;
}

export function RejectButton({ children = 'Reject', ...p }) {
  return <button type="button" className="btn hj-btn reject" {...p}>{children}</button>;
}

export function ReviseButton({ children = 'Revise', ...p }) {
  return <button type="button" className="btn hj-btn outline" {...p}>{children}</button>;
}

export function RunButton({ icon, children = 'Run Report', ...p }) {
  return <button type="button" className="btn hj-btn run" {...p}>{icon && <Icon name={icon} size={13} />}{children}</button>;
}
