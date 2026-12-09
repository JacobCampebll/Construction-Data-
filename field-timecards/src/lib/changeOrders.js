// Change order status buckets for the Potential / Executed tabs and the legend.
// Stored statuses are open, closed and void (plus any older values); nothing new is stored.

export const CO_STATUS = { open: 'Open', closed: 'Closed', void: 'Void' };

// Legend order and colours, as in HeavyJob.
export const CO_LEGEND = [
  { key: 'rejected', label: 'Rejected', color: '#d9534f' },
  { key: 'internal', label: 'Internal', color: '#8e6bbf' },
  { key: 'pending', label: 'Pending', color: '#f0ad4e' },
  { key: 'approved', label: 'Approved', color: '#3c9a4c' },
];

const BUCKET = {
  open: 'pending', pending: 'pending', draft: 'pending',
  closed: 'approved', approved: 'approved', executed: 'approved',
  void: 'rejected', rejected: 'rejected',
  internal: 'internal',
};

// Legend bucket for a stored status.
export const coBucket = (status) => BUCKET[String(status || '').toLowerCase()] || 'pending';

// Executed = approved / closed. Everything else is a potential change.
export const coTab = (status) => (coBucket(status) === 'approved' ? 'executed' : 'potential');

// $ totals per legend bucket and the original value (every change order, every job).
export function coStatusTotals(rows = []) {
  const out = { rejected: 0, internal: 0, pending: 0, approved: 0, original: 0, count: { rejected: 0, internal: 0, pending: 0, approved: 0 } };
  for (const r of rows) {
    const b = coBucket(r.status);
    const amt = Number(r.amount || 0);
    out[b] += amt;
    out.count[b] += 1;
    out.original += amt;
  }
  for (const k of ['rejected', 'internal', 'pending', 'approved', 'original']) out[k] = Math.round(out[k] * 100) / 100;
  return out;
}
