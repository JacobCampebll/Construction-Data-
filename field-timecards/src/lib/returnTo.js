// After sign-in, go back to the quick observation form the QR code opened (with its ?job=).
// The sign-in e-mail link and Microsoft sign-in both come back to the site's home page.
const KEY = 'hj:after-signin';
const KEEP = /^\/safety\/observe(\?|$)/;
const store = () => (typeof localStorage === 'undefined' ? null : localStorage);

export function rememberReturn(loc, s = store()) {
  const path = `${loc?.pathname || ''}${loc?.search || ''}`;
  try { if (KEEP.test(path)) s?.setItem(KEY, path); else s?.removeItem(KEY); } catch { /* private mode */ }
}
export function takeReturn(s = store()) {
  try {
    const p = s?.getItem(KEY) || '';
    s?.removeItem(KEY);
    return KEEP.test(p) ? p : '';
  } catch { return ''; }
}
