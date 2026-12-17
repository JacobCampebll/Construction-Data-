// @vitest-environment node
// netlify/functions/motive-locations.mjs: read-only live fleet locations from Motive.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import handler, { normalizeVehicle, MOTIVE_URL } from '../../../netlify/functions/motive-locations.mjs';

const KEY = 'mk_live_SECRET_123456789';
const ENV = ['SUPABASE_URL', 'VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_PUBLISHABLE_KEY', 'MOTIVE_API_KEY'];
let saved;

const member = (data = true, error = null) => {
  const seen = { args: null, rpc: [] };
  const createClient = (...args) => {
    seen.args = args;
    return { rpc: async (name) => { seen.rpc.push(name); return { data, error }; } };
  };
  return { createClient, seen };
};
const req = (method = 'GET', token = 'user-jwt') => new Request('https://taccon.netlify.app/.netlify/functions/motive-locations', {
  method, headers: token ? { Authorization: `Bearer ${token}` } : {},
});
const page = (vehicles, total) => new Response(JSON.stringify({ vehicles, pagination: { per_page: 100, page_no: 1, total } }), { status: 200 });
const veh = (id, number, loc = {}, extra = {}) => ({ vehicle: { id, number, current_location: loc, ...extra } });
const body = async (res) => JSON.parse(await res.text());

beforeEach(() => {
  saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
  for (const k of ENV) delete process.env[k];
  process.env.SUPABASE_URL = 'https://db.example.supabase.co';
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY = 'pub-key';
});
afterEach(() => {
  for (const k of ENV) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
});

describe('motive-locations: method and sign-in', () => {
  it('allows GET only', async () => {
    for (const m of ['POST', 'PUT', 'DELETE', 'PATCH']) {
      const res = await handler(req(m), {}, member());
      expect(res.status).toBe(405);
      expect(res.headers.get('cache-control')).toBe('no-store');
    }
  });

  it('rejects a caller with no Bearer token (401) before touching Motive', async () => {
    process.env.MOTIVE_API_KEY = KEY;
    const fetch = vi.fn();
    const res = await handler(req('GET', null), {}, { ...member(), fetch });
    expect(res.status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects an invalid token (403) and a signed-in non-member (403)', async () => {
    process.env.MOTIVE_API_KEY = KEY;
    const fetch = vi.fn();
    const bad = await handler(req(), {}, { ...member(null, { message: 'JWT expired' }), fetch });
    expect(bad.status).toBe(403);
    expect(JSON.stringify(await body(bad))).not.toMatch(/JWT/);
    const not = await handler(req(), {}, { ...member(false), fetch });
    expect(not.status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('checks membership with the caller\'s own token, the same way the other functions do', async () => {
    const m = member();
    await handler(req('GET', 'abc.def'), {}, m);
    expect(m.seen.rpc).toEqual(['is_member']);
    expect(m.seen.args[2].global.headers.Authorization).toBe('Bearer abc.def');
    expect(m.seen.args[2].db.schema).toBe('field');
  });

  it('says it is not set up (503) when the Supabase settings are missing', async () => {
    delete process.env.SUPABASE_URL;
    expect((await handler(req(), {}, member())).status).toBe(503);
  });
});

describe('motive-locations: no Motive key yet', () => {
  for (const v of [undefined, '', '   ']) {
    it(`returns configured: false cleanly when MOTIVE_API_KEY is ${JSON.stringify(v)}`, async () => {
      if (v !== undefined) process.env.MOTIVE_API_KEY = v;
      const fetch = vi.fn();
      const res = await handler(req(), {}, { ...member(), fetch });
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(await body(res)).toEqual({ configured: false, locations: [], fetched_at: null });
      expect(fetch).not.toHaveBeenCalled();
    });
  }
});

describe('motive-locations: live', () => {
  it('reads vehicle_locations with the key in X-Api-Key and normalizes each vehicle', async () => {
    process.env.MOTIVE_API_KEY = KEY;
    const fetch = vi.fn(async () => page([
      veh(55, '412', { lat: 37.98, lon: -84.47, located_at: '2026-12-16T14:05:00Z', description: 'Lexington, KY', speed: 31.5, bearing: 90 },
        { current_driver: { first_name: 'Tom', last_name: 'Reed', email: 'x@y.z' }, vin: 'VIN', make: 'Ford' }),
      veh(56, '999', null),
    ], 2));
    const res = await handler(req(), {}, { ...member(), fetch });
    expect(res.status).toBe(200);
    const b = await body(res);
    expect(b.configured).toBe(true);
    expect(Number.isNaN(Date.parse(b.fetched_at))).toBe(false);
    expect(b.locations).toEqual([
      { motive_vehicle_id: 55, unit_no: '412', lat: 37.98, lon: -84.47, located_at: '2026-12-16T14:05:00.000Z', location_text: 'Lexington, KY', speed: 31.5, bearing: 90, current_driver: 'Tom Reed' },
      { motive_vehicle_id: 56, unit_no: '999', lat: null, lon: null, located_at: null, location_text: null, speed: null, bearing: null },
    ]);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, opts] = fetch.mock.calls[0];
    expect(url).toBe(`${MOTIVE_URL}?per_page=100&page_no=1`);
    expect(url.startsWith('https://api.gomotive.com/v1/vehicle_locations')).toBe(true);
    expect(opts.method).toBe('GET');
    expect(opts.headers).toEqual({ 'X-Api-Key': KEY, Accept: 'application/json' });
    expect(opts.signal).toBeTruthy();
    expect(JSON.stringify(b)).not.toContain(KEY);
  });

  it('pages while Motive says there are more, and stops at 5 pages', async () => {
    process.env.MOTIVE_API_KEY = KEY;
    const many = (p) => Array.from({ length: 100 }, (_, i) => veh(p * 1000 + i, `U${p}-${i}`, { lat: 37, lon: -84 }));
    const three = vi.fn(async (url) => {
      const p = Number(new URL(url).searchParams.get('page_no'));
      return page(p < 3 ? many(p) : [veh(1, 'LAST')], 201);
    });
    const r3 = await body(await handler(req(), {}, { ...member(), fetch: three }));
    expect(three).toHaveBeenCalledTimes(3);
    expect(r3.locations).toHaveLength(201);
    expect(three.mock.calls.map(([u]) => new URL(u).searchParams.get('page_no'))).toEqual(['1', '2', '3']);

    const endless = vi.fn(async (url) => page(many(Number(new URL(url).searchParams.get('page_no'))), 100000));
    const r5 = await body(await handler(req(), {}, { ...member(), fetch: endless }));
    expect(endless).toHaveBeenCalledTimes(5);
    expect(r5.locations).toHaveLength(500);
  });

  it('turns a Motive 500 into a clean 502 with no upstream detail', async () => {
    process.env.MOTIVE_API_KEY = KEY;
    const fetch = vi.fn(async () => new Response(`bad key ${KEY}`, { status: 500 }));
    const res = await handler(req(), {}, { ...member(), fetch });
    expect(res.status).toBe(502);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ configured: true, error: 'Could not reach Motive right now.', locations: [] });
    expect(text).not.toContain(KEY);
    expect(text).not.toMatch(/X-Api-Key/i);
  });

  it('turns a 401 from Motive, a timeout or an unreadable answer into the same 502', async () => {
    process.env.MOTIVE_API_KEY = KEY;
    const cases = [
      async () => new Response('{}', { status: 401 }),
      async () => { const e = new Error(`timeout for ${KEY}`); e.name = 'TimeoutError'; throw e; },
      async () => new Response('<html>', { status: 200 }),
    ];
    for (const fetch of cases) {
      const res = await handler(req(), {}, { ...member(), fetch });
      expect(res.status).toBe(502);
      const text = await res.text();
      expect(text).not.toContain(KEY);
      expect(JSON.parse(text).error).toBe('Could not reach Motive right now.');
    }
  });

  it('a failed second page fails the whole read cleanly', async () => {
    process.env.MOTIVE_API_KEY = KEY;
    let n = 0;
    const fetch = async () => (++n === 1 ? page(Array.from({ length: 100 }, (_, i) => veh(i, String(i))), 150) : new Response('', { status: 503 }));
    expect((await handler(req(), {}, { ...member(), fetch })).status).toBe(502);
  });

  it('never logs the key', async () => {
    process.env.MOTIVE_API_KEY = KEY;
    const spies = ['log', 'info', 'warn', 'error', 'debug'].map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    try {
      await handler(req(), {}, { ...member(), fetch: async () => { throw new Error(KEY); } });
      await handler(req(), {}, { ...member(), fetch: async () => page([veh(1, '1')], 1) });
      for (const s of spies) for (const call of s.mock.calls) expect(JSON.stringify(call)).not.toContain(KEY);
    } finally { spies.forEach((s) => s.mockRestore()); }
  });
});

describe('motive-locations: normalizeVehicle', () => {
  it('drops bad numbers and dates, trims text, omits an empty driver', () => {
    expect(normalizeVehicle({ vehicle: { id: '7', number: ' 0412 ', current_location: { lat: 'x', lon: '', located_at: 'not a date', description: '  ', speed: '12', bearing: null }, current_driver: { first_name: '', last_name: '' } } }))
      .toEqual({ motive_vehicle_id: '7', unit_no: '0412', lat: null, lon: null, located_at: null, location_text: null, speed: 12, bearing: null });
  });
});

describe('motive-locations: source guards', () => {
  const src = readFileSync(resolve(__dirname, '../../../netlify/functions/motive-locations.mjs'), 'utf8');
  it('only reads from Motive and keeps the key server side', () => {
    expect(src).not.toMatch(/console\./);
    expect(src).not.toMatch(/method:\s*'(POST|PUT|PATCH|DELETE)'/);
    expect(src.match(/process\.env\.MOTIVE_API_KEY/g)).toHaveLength(1);
    expect(src).not.toMatch(/\bAI\b|assistant|artificial intelligence/i);
  });
});
