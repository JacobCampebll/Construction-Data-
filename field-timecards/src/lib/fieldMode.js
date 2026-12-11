// Field App mode: whether a foreman's iPad opens straight to the Work Plan (FB-MODE).
// Per device, in localStorage; office and admin users are never redirected.
export const FIELD_MODE_KEY = 'taccon.field.mode';

export function readFieldMode(storage = globalThis.localStorage) {
  try {
    const v = storage?.getItem(FIELD_MODE_KEY);
    return v === 'field' || v === 'desktop' ? v : null;
  } catch { return null; }
}

export function writeFieldMode(mode, storage = globalThis.localStorage) {
  try {
    if (mode === 'field' || mode === 'desktop') storage?.setItem(FIELD_MODE_KEY, mode);
    else storage?.removeItem(FIELD_MODE_KEY);
  } catch { /* private mode */ }
}

// A touch tablet (or phone): coarse pointer, no wider than an iPad Pro in landscape.
export function isTouchTablet(win = globalThis.window) {
  try {
    return Boolean(win?.matchMedia?.('(pointer: coarse)')?.matches) && Number(win.innerWidth) <= 1366;
  } catch { return false; }
}

// What '/' does for this user: 'redirect' to /field, show the one-time 'banner', or nothing (null).
export function shouldOfferField({ role, mode, touch = false } = {}) {
  if (role !== 'foreman') return null;
  if (mode === 'field') return 'redirect';
  if (mode === null && touch) return 'banner';
  return null;
}
