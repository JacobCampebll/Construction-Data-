import { db } from './supabase.js';

// Call one of the app's Netlify functions with the signed-in user's token.
export async function callFn(name, method, query = '', body) {
  const { data } = await db.auth.getSession();
  const res = await fetch(`/.netlify/functions/${name}${query}`, {
    method,
    headers: { Authorization: `Bearer ${data.session?.access_token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `Service error ${res.status}`);
  return json;
}

export const fileSize = (n) => (n == null ? '' : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`);
