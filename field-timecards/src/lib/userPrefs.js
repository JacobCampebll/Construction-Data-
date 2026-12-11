// Per-user screen choices that follow the user across devices: field.user_pref (email, key,
// value jsonb; RLS = own rows). This browser keeps a copy under the same key, so the app works
// offline or signed out, and a value the database has not answered for yet still shows.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { db } from './supabase.js';

export const PREF_TABLE = 'user_pref';
// Prefs stored in this browser as a plain string rather than JSON.
const RAW = new Set(['hj:last-job']);
const local = () => (typeof localStorage === 'undefined' ? null : localStorage);

// The signed-in email, as field.current_email() sees it (lower case), or ''.
export async function prefEmail(client = db) {
  try {
    const { data } = await client.auth.getSession();
    return String(data?.session?.user?.email || '').toLowerCase();
  } catch { return ''; }
}

const encode = (key, v) => (RAW.has(key) && typeof v === 'string' ? v : JSON.stringify(v));
function decode(key, raw) {
  if (raw == null) return undefined;
  if (RAW.has(key)) return raw;
  try { return JSON.parse(raw); } catch { return undefined; }
}

export function getPref(key, fallback, storage = local()) {
  try { const v = decode(key, storage?.getItem(key)); return v === undefined ? fallback : v; } catch { return fallback; }
}

const subs = new Set();
let version = 0;
const notify = () => { version += 1; subs.forEach((f) => f()); };

// Write to the database for the signed-in user. Resolves true when saved.
export async function pushPref(key, value, client = db) {
  if (!client || !key) return false;
  const email = await prefEmail(client);
  if (!email) return false;
  try {
    const { error } = await client.from(PREF_TABLE).upsert({ email, key, value }, { onConflict: 'email,key' });
    return !error;
  } catch { return false; }
}

// This browser first (so the screen changes at once), then the database.
export function setPref(key, value, { storage = local(), client = db } = {}) {
  try { storage?.setItem(key, encode(key, value)); } catch { /* private mode */ }
  notify();
  return pushPref(key, value, client);
}

let pulled = null;
/*
 * Read the user's prefs from the database once per page load and copy them into this browser.
 * Resolves { key: value } ({} when signed out, offline or refused). opts.force reads again.
 */
export function pullPrefs({ client = db, storage = local(), force = false } = {}) {
  if (pulled && !force) return pulled;
  pulled = (async () => {
    if (!client) return {};
    const email = await prefEmail(client);
    if (!email) return {};
    try {
      const { data, error } = await client.from(PREF_TABLE).select('key,value').eq('email', email);
      if (error) return {};
      const out = {};
      for (const r of data || []) {
        if (!r?.key || r.value === undefined || r.value === null) continue;
        out[r.key] = r.value;
        try { storage?.setItem(r.key, encode(r.key, r.value)); } catch { /* private mode */ }
      }
      if (Object.keys(out).length) notify();
      return out;
    } catch { return {}; }
  })();
  return pulled;
}
export const resetPrefs = () => { pulled = null; };

const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };
// Re-renders when prefs are set here or arrive from the database.
export const usePrefVersion = () => useSyncExternalStore(subscribe, () => version, () => 0);

// [value, set] for one pref; reads this browser, then the database copy once it arrives.
export function usePref(key, fallback) {
  usePrefVersion();
  const [, kick] = useState(0);
  useEffect(() => { pullPrefs().then((v) => { if (key in v) kick((n) => n + 1); }); }, [key]);
  return [getPref(key, fallback), (v) => setPref(key, v)];
}
