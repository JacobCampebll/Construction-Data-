// Loading spinner and empty states, worded like HeavyJob.
export function Spinner({ label = 'Loading', inline = false }) {
  return (
    <div className={`hj-spinner ${inline ? 'inline' : ''}`} role="status" aria-label={label}>
      {Array.from({ length: 8 }, (_, i) => <span key={i} style={{ '--i': i }} />)}
    </div>
  );
}

export function NothingToDisplay({ children = 'Nothing to display' }) {
  return <div className="hj-empty">{children}</div>;
}

export function NoData({ children = 'No data' }) {
  return <div className="hj-nodata">{children}</div>;
}
