/*
 * Which app this device gets: the Field App (/field/*) on an iPad, tablet or phone, the
 * Desktop Manager (/ and the Manager / Safety pages) everywhere else. There is no switcher.
 *
 * Testing escape hatch (no link to it anywhere): ?view=field or ?view=desktop pins the
 * choice for this browser tab (sessionStorage); ?view=auto clears it.
 *
 * Every input can be passed in (userAgent, platform, maxTouchPoints, matchMedia, search,
 * storage) so the rules can be tested without a browser.
 */
export const VIEW_KEY = 'taccon.view';

const MOBILE_UA = /iPad|iPhone|iPod|Android|Silk|Kindle|PlayBook|Mobile|Tablet/i;

function defaults() {
  const w = typeof window === 'undefined' ? undefined : window;
  const n = typeof navigator === 'undefined' ? undefined : navigator;
  let storage;
  try { storage = w?.sessionStorage; } catch { storage = undefined; }
  return {
    userAgent: n?.userAgent || '',
    platform: n?.platform || '',
    maxTouchPoints: Number(n?.maxTouchPoints) || 0,
    matchMedia: w?.matchMedia ? (q) => w.matchMedia(q) : undefined,
    search: w?.location?.search || '',
    storage,
  };
}

const read = (storage) => { try { return storage?.getItem(VIEW_KEY) ?? null; } catch { return null; } };
const write = (storage, v) => { try { if (v) storage?.setItem(VIEW_KEY, v); else storage?.removeItem(VIEW_KEY); } catch { /* private mode */ } };

// The ?view= override: 'field', 'desktop', 'auto' or null.
export function viewParam(search = '') {
  try {
    const v = new URLSearchParams(search).get('view');
    return v === 'field' || v === 'desktop' || v === 'auto' ? v : null;
  } catch { return null; }
}

const query = (mm, q) => { try { return Boolean(mm?.(q)?.matches); } catch { return false; } };

// Automatic detection only (no override).
export function detectFieldDevice({ userAgent = '', platform = '', maxTouchPoints = 0, matchMedia } = {}) {
  const touch = Number(maxTouchPoints) || 0;
  // iPadOS Safari reports a Mac; only a real iPad has more than one touch point.
  if ((/Macintosh/.test(userAgent) || platform === 'MacIntel') && touch > 1) return true;
  if (MOBILE_UA.test(userAgent)) return true;
  // A touch-first screen: coarse primary pointer, no hover and no fine pointer anywhere
  // (a Windows touchscreen laptop still has a trackpad or mouse, so it stays Desktop).
  if (query(matchMedia, '(pointer: coarse) and (hover: none)') && !query(matchMedia, '(any-pointer: fine)')) return true;
  return false;
}

export function isFieldDevice(env = {}) {
  const e = { ...defaults(), ...env };
  const p = viewParam(e.search);
  if (p === 'field' || p === 'desktop') { write(e.storage, p); return p === 'field'; }
  if (p === 'auto') write(e.storage, null);
  else {
    const saved = read(e.storage);
    if (saved === 'field' || saved === 'desktop') return saved === 'field';
  }
  return detectFieldDevice(e);
}

export const isFieldPath = (pathname = '') => pathname === '/field' || pathname.startsWith('/field/');

/*
 * Where a path must go on this device, or null when it may stay.
 * Field device: everything outside /field goes to the Work Plan (a QR observation link
 * opens the Field App's Observations for the same job). Desktop: /field/* goes to /.
 */
export function deviceRedirect(pathname, search = '', field = false) {
  if (field) {
    if (isFieldPath(pathname)) return null;
    if (/^\/safety\/observe\/?$/.test(pathname)) {
      const job = new URLSearchParams(search).get('job');
      return `/field/observations${job ? `?job=${encodeURIComponent(job)}` : ''}`;
    }
    return '/field';
  }
  return isFieldPath(pathname) ? '/' : null;
}
