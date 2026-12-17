// Live fleet locations from Motive, read only. The browser sends the user's own Supabase
// session token; the caller must be a signed-in TACCon member (field.is_member) before
// anything is asked of Motive. The Motive key stays on the server: it is only ever sent to
// api.gomotive.com and never appears in a response, an error message or a log line.
//
// GET -> { configured: false, locations: [], fetched_at: null }        (no key set yet)
//     -> { configured: true, fetched_at, locations: [...] }             (live)
//     -> 502 { configured: true, error, locations: [] }                 (Motive did not answer)
import { createClient } from '@supabase/supabase-js';

export const MOTIVE_URL = 'https://api.gomotive.com/v1/vehicle_locations';
export const PER_PAGE = 100;
export const MAX_PAGES = 5;
const TIMEOUT_MS = 10000;
const UPSTREAM_ERROR = 'Could not reach Motive right now.';

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});

const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const str = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v).trim());
const iso = (v) => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

// One Motive vehicle_locations entry -> the shape TACCon uses. Anything else Motive sends is dropped.
export function normalizeVehicle(entry) {
  const v = entry?.vehicle || entry || {};
  const loc = v.current_location || {};
  const out = {
    motive_vehicle_id: v.id ?? null,
    unit_no: str(v.number) || '',
    lat: num(loc.lat),
    lon: num(loc.lon),
    located_at: iso(loc.located_at),
    location_text: str(loc.description),
    speed: num(loc.speed),
    bearing: num(loc.bearing),
  };
  const d = v.current_driver;
  const name = d ? str([d.first_name, d.last_name].filter(Boolean).join(' ')) : null;
  if (name) out.current_driver = name;
  return out;
}

// Read every page Motive has (up to MAX_PAGES). Throws a plain error with no upstream detail.
export async function fetchMotiveLocations(key, fetchImpl = fetch) {
  const locations = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    let res;
    try {
      res = await fetchImpl(`${MOTIVE_URL}?per_page=${PER_PAGE}&page_no=${page}`, {
        method: 'GET',
        headers: { 'X-Api-Key': key, Accept: 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new Error(UPSTREAM_ERROR);
    }
    if (!res || !res.ok) throw new Error(UPSTREAM_ERROR);
    const body = await res.json().catch(() => null);
    if (!body || typeof body !== 'object') throw new Error(UPSTREAM_ERROR);
    const rows = Array.isArray(body.vehicles) ? body.vehicles : [];
    for (const r of rows) {
      const n = normalizeVehicle(r);
      if (n.motive_vehicle_id != null || n.unit_no) locations.push(n);
    }
    const total = Number(body.pagination?.total) || 0;
    if (!rows.length || total <= page * PER_PAGE) break;
  }
  return locations;
}

export default async (req, _context, deps = {}) => {
  if (req.method !== 'GET') return json(405, { error: 'GET only' });

  const URL_ = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const PUBLIC_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!URL_ || !PUBLIC_KEY) return json(503, { error: 'Fleet locations are not set up yet (missing server settings).' });

  const auth = req.headers.get('authorization') || '';
  if (!/^Bearer\s+\S+/.test(auth)) return json(401, { error: 'Sign in first.' });

  const db = (deps.createClient || createClient)(URL_, PUBLIC_KEY, {
    db: { schema: 'field' },
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  let member = false;
  try {
    const { data, error } = await db.rpc('is_member');
    if (error) return json(403, { error: 'Your sign-in could not be checked. Sign in again.' });
    member = data === true;
  } catch {
    return json(403, { error: 'Your sign-in could not be checked. Sign in again.' });
  }
  if (!member) return json(403, { error: 'Only TACCon members can see fleet locations.' });

  const key = String(process.env.MOTIVE_API_KEY || '').trim();
  if (!key) return json(200, { configured: false, locations: [], fetched_at: null });

  try {
    const locations = await fetchMotiveLocations(key, deps.fetch || fetch);
    return json(200, { configured: true, fetched_at: new Date().toISOString(), locations });
  } catch {
    return json(502, { configured: true, error: UPSTREAM_ERROR, locations: [] });
  }
};
