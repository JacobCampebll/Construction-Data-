import { db } from './supabase.js';

// Keep the latest access token so file calls do not wait on a session lookup
// that can stall while the sign-in library is refreshing in another tab.
let token = null;
if (db) db.auth.onAuthStateChange((_e, s) => { token = s?.access_token || null; });

const within = (ms, p, msg) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(msg)), ms))]);

async function accessToken() {
  if (token) return token;
  const { data } = await within(8000, db.auth.getSession(), 'Your sign-in could not be checked. Reload the page and try again.');
  token = data.session?.access_token || null;
  return token;
}

// Call one of the app's Netlify functions with the signed-in user's token.
// Always settles: a slow or silent service becomes an error after `timeout` ms.
export async function callFn(name, method, query = '', body, { timeout = 30000 } = {}) {
  const t = await accessToken();
  if (!t) throw new Error('Sign in first.');
  const ctl = new AbortController();
  const stop = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(`/.netlify/functions/${name}${query}`, {
      method,
      headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctl.signal,
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) throw new Error(json?.error || `Service error ${res.status}`);
    if (!json || typeof json !== 'object') throw new Error('The file service sent an unreadable answer. Try again.');
    return json;
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('The file service did not answer in time. Try again.');
    throw e;
  } finally {
    clearTimeout(stop);
  }
}

export const fileSize = (n) => (n == null ? '' : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`);
