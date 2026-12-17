// Live Motive GPS on the fleet roster (read only). The browser asks the app's own
// motive-locations function with the signed-in user's token; the Motive key never reaches
// the browser. Used by Live Allen Data (/live/motive) and the Field App (/field/fleet).
import { useCallback, useEffect, useState } from 'react';
import { accessToken } from './files.js';
import { shortStamp } from './dates.js';

export const MOTIVE_FN = '/.netlify/functions/motive-locations';
export const MOTIVE_LIVE_ERROR = 'Live Motive locations could not be loaded right now. The fleet roster below is still current. Try Refresh in a minute.';
export const MOTIVE_UNCHECKED = 'Live locations could not be checked right now.';

/*
 * One read of live locations. Always settles, never throws:
 *   { state: 'unconfigured' }                              no Motive key on the server yet
 *   { state: 'live', locations, fetched_at }               live locations
 *   { state: 'error' }                                     key is set, Motive or the function failed
 *   { state: 'unknown' }                                   could not tell (signed out, offline, old deploy)
 */
export async function loadMotiveLocations({ fetchImpl = globalThis.fetch, getToken = accessToken, timeout = 20000 } = {}) {
  let token;
  try { token = await getToken(); } catch { return { state: 'unknown', locations: [] }; }
  if (!token || typeof fetchImpl !== 'function') return { state: 'unknown', locations: [] };
  const ctl = new AbortController();
  const stop = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetchImpl(MOTIVE_FN, { method: 'GET', headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: ctl.signal });
    const body = await res.json().catch(() => null);
    if (!body || typeof body !== 'object') return { state: 'unknown', locations: [] };
    if (body.configured === false) return { state: 'unconfigured', locations: [] };
    if (body.configured === true && res.ok && Array.isArray(body.locations)) {
      return { state: 'live', locations: body.locations, fetched_at: body.fetched_at || null };
    }
    if (body.configured === true) return { state: 'error', locations: [] };
    return { state: 'unknown', locations: [] };
  } catch {
    return { state: 'unknown', locations: [] };
  } finally {
    clearTimeout(stop);
  }
}

const unitKey = (u) => String(u ?? '').trim().toUpperCase().replace(/^0+(?=\d)/, '');
const idKey = (v) => (v === null || v === undefined || v === '' ? null : String(v));

export const hasCoords = (l) => Number.isFinite(l?.lat) && Number.isFinite(l?.lon)
  && Math.abs(l.lat) <= 90 && Math.abs(l.lon) <= 180 && !(l.lat === 0 && l.lon === 0);

/*
 * Join live locations to roster rows: by Motive vehicle id first, then by unit number.
 * Each row gets live: the location (or null) and located: true when it has coordinates.
 */
export function joinLive(roster = [], locations = []) {
  const byId = new Map();
  const byUnit = new Map();
  for (const l of locations) {
    const id = idKey(l.motive_vehicle_id);
    if (id && !byId.has(id)) byId.set(id, l);
    const u = unitKey(l.unit_no);
    if (u && !byUnit.has(u)) byUnit.set(u, l);
  }
  return roster.map((r) => {
    const id = idKey(r.motive_vehicle_id);
    const live = (id && byId.get(id)) || byUnit.get(unitKey(r.unit)) || null;
    return { ...r, live, located: Boolean(live && hasCoords(live)) };
  });
}

// Google Maps link for a location, or '' when the coordinates are missing or not real.
export function mapUrl(l) {
  if (!hasCoords(l)) return '';
  return `https://www.google.com/maps?q=${Number(l.lat).toFixed(6)},${Number(l.lon).toFixed(6)}`;
}

// What to show for where a unit is: Motive's description, else "lat, lon".
export function locationText(l) {
  if (!l) return '';
  if (l.location_text) return String(l.location_text);
  return hasCoords(l) ? `${Number(l.lat).toFixed(5)}, ${Number(l.lon).toFixed(5)}` : '';
}

export const lastSeen = (l) => (l?.located_at ? shortStamp(l.located_at) : '');

export function liveCounts(rows = []) {
  return { units: rows.length, located: rows.filter((r) => r.located).length };
}

export function liveStatusText(rows, fetchedAt) {
  const c = liveCounts(rows);
  return `Live Motive GPS · ${c.located} of ${c.units} units located${fetchedAt ? ` · Updated ${shortStamp(fetchedAt)}` : ''}`;
}

// React: the latest live read. reload() asks again. Starts as { state: 'loading' }.
export function useMotiveLive(deps = [], load = loadMotiveLocations) {
  const [res, setRes] = useState({ state: 'loading', locations: [] });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    setRes((r) => ({ ...r, state: r.state === 'live' ? 'live' : 'loading', busy: true }));
    load().then((r) => { if (alive) setRes({ ...r, busy: false }); });
    return () => { alive = false; };
  }, [tick, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  const reload = useCallback(() => setTick((x) => x + 1), []);
  return [res, reload];
}
