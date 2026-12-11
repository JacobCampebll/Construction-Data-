// Payroll lock (Preferences › Payroll and Exports, FB-LOCK): setting payroll_lock =
// { enabled, from, to }. The database enforces it: submit / approve / reject / revise, a new
// card or a card moved onto a locked date raise 'This date is payroll-locked (Preferences)',
// and RLS (can_edit_card) refuses edits to a locked card for everyone but admins, who override.
// In the browser isLocked is only a visual hint; lockBlocks never blocks an admin.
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

// True when the lock should stop this user in the browser: locked, and not an admin (admins
// override the lock in the database, so the app never blocks them).
export const lockBlocks = (lock, workDate, { isAdmin = false } = {}) => !isAdmin && isLocked(lock, workDate);

const LOCK_RE = /payroll-locked/i;
const REFUSED_RE = /row-level security|permission denied|multiple \(or no\) rows|contains 0 rows|PGRST116/i;
const errText = (e) => (e == null ? '' : typeof e === 'string' ? e : [e.message, e.details, e.hint, e.code].filter(Boolean).join(' ') || String(e));

// True when a database error is the server payroll lock.
export const isLockError = (e) => LOCK_RE.test(errText(e));

/*
 * A readable message for a failed card change. The server lock message comes through as is;
 * an RLS refusal or a 0-row update on a date the browser knows is locked reads as the lock.
 * fallback turns any other error into text (usually supabase.js friendly).
 */
export function lockAwareError(e, { locked = false, fallback } = {}) {
  if (isLockError(e)) return LOCK_MESSAGE;
  if (locked && REFUSED_RE.test(errText(e))) return LOCK_MESSAGE;
  return fallback ? fallback(e) : (e?.message || String(e));
}

/*
 * For an update that asked for its rows back (.select()): throws when the database refused or
 * changed nothing (RLS hides the row, so no error comes back, just 0 rows).
 */
export function mustChange({ data, error }, { locked = false, fallback } = {}) {
  if (error) throw new Error(lockAwareError(error, { locked, fallback }));
  const n = Array.isArray(data) ? data.length : data ? 1 : 0;
  if (!n) throw new Error(locked ? LOCK_MESSAGE : 'Nothing was changed. You may not have permission to change this card.');
  return data;
}
