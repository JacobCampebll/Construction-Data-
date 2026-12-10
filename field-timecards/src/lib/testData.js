// "Hide test data": a per-user, client-side filter for the sample rows
// (TEST01 TEST JOB, TEST Foreman-A, …). Nothing is deleted; the rows are only
// left out of lists while the toggle is on.
import { useEffect, useState } from 'react';
import { useSession } from './session.jsx';

const KEY = 'hj:hide-test';
const EVENT = 'hj:hide-test-change';

const startsTest = (v) => typeof v === 'string' && /^test/i.test(v.trim());

// A row is sample data when it says so (source 'test', is_test) or its
// job / employee number starts with TEST.
export function isTestRow(r) {
  if (!r || typeof r !== 'object') return false;
  if (r.source === 'test' || r.is_test === true) return true;
  return startsTest(r.job_number) || startsTest(r.employee_number) || startsTest(r.employee_no) || startsTest(r.number) || startsTest(r.foreman_name);
}

export const withoutTest = (rows, hide) => (hide && Array.isArray(rows) ? rows.filter((r) => !isTestRow(r)) : rows);

// Default: hidden for foremen; shown for office and admins (who maintain the samples).
export const hideTestDefault = (role) => role === 'foreman';

export function readHideTest(role, storage = globalThis.localStorage) {
  try {
    const v = storage?.getItem(KEY);
    if (v === '1') return true;
    if (v === '0') return false;
  } catch { /* private mode */ }
  return hideTestDefault(role);
}

export function writeHideTest(on, storage = globalThis.localStorage) {
  try { storage?.setItem(KEY, on ? '1' : '0'); } catch { /* private mode */ }
}

// [hide, setHide] shared by every list on the page.
export function useHideTestData() {
  const role = useSession()?.profile?.role;
  const [hide, setHide] = useState(() => readHideTest(role));
  useEffect(() => { setHide(readHideTest(role)); }, [role]);
  useEffect(() => {
    const on = () => setHide(readHideTest(role));
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, [role]);
  const set = (v) => {
    writeHideTest(v);
    setHide(v);
    window.dispatchEvent(new Event(EVENT));
  };
  return [hide, set];
}
