// Payroll lock (Preferences › Payroll and Exports, FB-LOCK): setting payroll_lock =
// { enabled, from, to }. Checked in the browser when a card is created, edited, submitted,
// approved or revised; the database does not enforce it yet [DB-DEFERRED].
export const PAYROLL_LOCK_KEY = 'payroll_lock';
export const LOCK_MESSAGE = 'This date is payroll-locked (Preferences)';
export const EMPTY_LOCK = { enabled: false, from: '', to: '' };

const day = (v) => (v ? String(v).slice(0, 10) : '');

export function normalizeLock(v) {
  if (!v || typeof v !== 'object') return { ...EMPTY_LOCK };
  return { enabled: Boolean(v.enabled), from: day(v.from), to: day(v.to) };
}

// True when the work date falls in the locked range (both ends included). A lock with no
// dates locks nothing; with one date it is open on the other side.
export function isLocked(lock, workDate) {
  const l = normalizeLock(lock);
  const d = day(workDate);
  if (!l.enabled || !d || (!l.from && !l.to)) return false;
  if (l.from && d < l.from) return false;
  if (l.to && d > l.to) return false;
  return true;
}
