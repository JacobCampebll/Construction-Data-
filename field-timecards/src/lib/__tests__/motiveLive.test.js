// Live Motive GPS helpers: loading states, joining to the roster, map links, status line.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import {
  loadMotiveLocations, joinLive, mapUrl, locationText, liveStatusText, hasCoords, MOTIVE_FN,
} from '../motiveLive.js';
import { fleetRoster } from '../allenLinks.js';

const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const tok = async () => 'jwt-1';

describe('loadMotiveLocations', () => {
  it('asks the app function with the signed-in token', async () => {
    const fetchImpl = vi.fn(async () => res(200, { configured: false, locations: [], fetched_at: null }));
    expect(await loadMotiveLocations({ fetchImpl, getToken: tok })).toEqual({ state: 'unconfigured', locations: [] });
    const [url, opts] = fetchImpl.mock.calls[0];
    expect(url).toBe(MOTIVE_FN);
    expect(url).toBe('/.netlify/functions/motive-locations');
    expect(opts.method).toBe('GET');
    expect(opts.headers.Authorization).toBe('Bearer jwt-1');
  });
  it('live, error (502 or 200 without a list) and unknown', async () => {
    const live = await loadMotiveLocations({ getToken: tok, fetchImpl: async () => res(200, { configured: true, fetched_at: '2026-12-16T15:00:00Z', locations: [{ unit_no: '1' }] }) });
    expect(live).toEqual({ state: 'live', locations: [{ unit_no: '1' }], fetched_at: '2026-12-16T15:00:00Z' });
    expect((await loadMotiveLocations({ getToken: tok, fetchImpl: async () => res(502, { configured: true, error: 'x', locations: [] }) })).state).toBe('error');
    expect((await loadMotiveLocations({ getToken: tok, fetchImpl: async () => res(401, { error: 'Sign in first.' }) })).state).toBe('unknown');
    expect((await loadMotiveLocations({ getToken: tok, fetchImpl: async () => { throw new TypeError('offline'); } })).state).toBe('unknown');
    expect((await loadMotiveLocations({ getToken: async () => null, fetchImpl: vi.fn() })).state).toBe('unknown');
    expect((await loadMotiveLocations({ getToken: async () => { throw new Error('x'); } })).state).toBe('unknown');
  });
});

describe('joinLive', () => {
  const roster = fleetRoster([
    { id: 'a', number: '412', motive_vehicle_id: 55 },
    { id: 'b', number: '0999', motive_vehicle_id: null },
    { id: 'c', number: '77', motive_vehicle_id: 70 },
    { id: 'd', number: '500', motive_vehicle_id: 80 },
  ], []);
  const locs = [
    { motive_vehicle_id: 55, unit_no: 'OLD-NAME', lat: 37.9, lon: -84.4, location_text: 'Lexington, KY' },
    { motive_vehicle_id: 999001, unit_no: '999', lat: 38.1, lon: -85.7 },
    { motive_vehicle_id: '70', unit_no: '77', lat: null, lon: null, location_text: 'Somewhere' },
    { motive_vehicle_id: 1, unit_no: '412', lat: 1, lon: 1 },
  ];
  const j = Object.fromEntries(joinLive(roster, locs).map((r) => [r.unit, r]));
  it('matches by Motive vehicle id first', () => {
    expect(j['412'].live.location_text).toBe('Lexington, KY');
    expect(j['412'].located).toBe(true);
    expect(j['77'].live.location_text).toBe('Somewhere');
    expect(j['77'].located).toBe(false);
  });
  it('falls back to the unit number (case, spaces and leading zeros ignored)', () => {
    expect(j['0999'].live.lat).toBe(38.1);
    expect(j['0999'].located).toBe(true);
  });
  it('leaves units Motive does not know unlocated', () => {
    expect(j['500'].live).toBeNull();
    expect(j['500'].located).toBe(false);
  });
  it('status line counts located units of the whole roster', () => {
    expect(liveStatusText(joinLive(roster, locs), null)).toBe('Live Motive GPS · 2 of 4 units located');
    expect(liveStatusText(joinLive(roster, locs), '2026-12-16T15:04:00Z')).toMatch(/^Live Motive GPS · 2 of 4 units located · Updated Wed 12\/16 10:04 AM$/);
  });
});

describe('map links and location text', () => {
  it('builds a Google Maps link only for real coordinates', () => {
    expect(mapUrl({ lat: 37.98, lon: -84.47 })).toBe('https://www.google.com/maps?q=37.980000,-84.470000');
    for (const bad of [null, {}, { lat: null, lon: 1 }, { lat: 91, lon: 0 }, { lat: 0, lon: 0 }, { lat: 'x', lon: 'y' }, { lat: NaN, lon: 1 }]) {
      expect(mapUrl(bad)).toBe('');
      expect(hasCoords(bad)).toBe(false);
    }
  });
  it('uses Motive\'s description, else "lat, lon"', () => {
    expect(locationText({ location_text: 'Lexington, KY', lat: 1, lon: 1 })).toBe('Lexington, KY');
    expect(locationText({ lat: 37.981234, lon: -84.4712 })).toBe('37.98123, -84.47120');
    expect(locationText({ lat: null, lon: null })).toBe('');
    expect(locationText(null)).toBe('');
  });
});

describe('live GPS sources: Allen palette only, no assistant features (Section F)', () => {
  const root = resolve(__dirname, '../../..');
  const ALLOWED = new Set(['#166534', '#14532d', '#0f3f22', '#15803d', '#e7f2ea', '#ff9900', '#fff', '#ffffff']);
  const files = ['src/lib/motiveLive.js', 'src/pages/field/FieldFleet.jsx', 'netlify/functions/motive-locations.mjs'];
  it('the new files hard-code no other colors and name no assistant features', () => {
    for (const f of files) {
      const src = readFileSync(resolve(root, f), 'utf8');
      for (const hex of src.match(/#[0-9a-fA-F]{3,6}\b/g) || []) expect(ALLOWED.has(hex.toLowerCase()), `${f} uses ${hex}`).toBe(true);
      for (const re of [/\bAI\b/, /ask anything/i, /assistant/i, /artificial intelligence/i, /smart/i, /✦|✨|🤖/]) expect(re.test(src), `${f} matches ${re}`).toBe(false);
    }
  });
  it('the live GPS styles use the Allen tokens only', () => {
    for (const [f, start] of [['src/pages/tools.css', '/* Fleet / Motive live GPS'], ['src/components/field/field.css', '/* Fleet live GPS (Field App)']]) {
      const css = readFileSync(resolve(root, f), 'utf8');
      const part = css.slice(css.indexOf(start));
      expect(css.indexOf(start)).toBeGreaterThan(-1);
      for (const hex of part.match(/#[0-9a-fA-F]{3,6}\b/g) || []) expect(ALLOWED.has(hex.toLowerCase()), `${f} uses ${hex}`).toBe(true);
    }
  });
});
