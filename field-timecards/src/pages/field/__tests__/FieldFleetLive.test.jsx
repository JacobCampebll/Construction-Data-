// /field/fleet (iPad): live Motive GPS once the server has a Motive key, "Roster only" until then,
// and a calm warning (roster still usable) when Motive does not answer.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';

const state = vi.hoisted(() => ({ tables: {}, session: null, db: null }));
vi.mock('../../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../../test/fakeDb.js');
  state.db = makeFakeDb(state.tables);
  return { db: state.db, must: ({ data, error }) => { if (error) throw error; return data; }, friendly: (e) => String(e?.message || e), rpc: async () => null, configured: true };
});
vi.mock('../../../lib/session.jsx', () => ({ useSession: () => state.session, SessionProvider: ({ children }) => children }));
vi.mock('../../../lib/files.js', async (orig) => ({ ...(await orig()), accessToken: async () => 'user-jwt' }));

const kit = await import('./kit.jsx');
const { default: FieldApp } = await import('../FieldApp.jsx');

const VEH = [
  { id: 'v1', number: '412', make: 'Ford', model: 'F-250', model_year: '2019', division: 'Paving', motive_vehicle_id: 55, active: true },
  { id: 'v2', number: '999', make: 'Mack', model: 'Granite', model_year: '2020', division: 'Trucking', motive_vehicle_id: null, active: true },
  { id: 'v3', number: '1012', make: 'Kenworth', model: 'T880', model_year: '2021', division: 'Trucking', motive_vehicle_id: 70, active: true },
];
const LIVE = {
  configured: true,
  fetched_at: '2026-12-16T15:04:00Z',
  locations: [
    { motive_vehicle_id: 55, unit_no: 'RENAMED', lat: 37.98, lon: -84.47, located_at: '2026-12-16T14:05:00Z', location_text: 'Lexington, KY', speed: 0, bearing: 0 },
    { motive_vehicle_id: 123456, unit_no: '999', lat: 38.25, lon: -85.76, located_at: '2026-12-16T13:30:00Z', location_text: 'I-64 near Louisville', speed: 40, bearing: 180 },
  ],
};
const reply = (status, body) => vi.fn(async () => ({ ok: status >= 200 && status < 300, status, json: async () => body }));
let fetchMock;
const stub = (f) => { fetchMock = f; vi.stubGlobal('fetch', f); };
const settle = async () => { await waitFor(() => expect(document.querySelector('.fa-page')).toBeTruthy()); await waitFor(() => expect(document.body.textContent).not.toMatch(/Loading…/)); };
const item = (unit) => within(screen.getByRole('list', { name: 'Fleet units' })).getAllByRole('listitem').find((li) => li.querySelector('b')?.textContent === unit);

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  state.db.calls.length = 0;
  kit.resetTables(state, [kit.card()]);
  Object.assign(state.tables, { 'public.tw_vehicles': VEH, equipment: [{ equipment_no: '412', description: 'Service truck', category: 'LT' }, { equipment_no: '999', description: 'Tri-axle dump', category: 'DT' }] });
  state.session = kit.session(kit.ME);
  kit.pickJob();
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('/field/fleet: no Motive key yet', () => {
  it('keeps "Roster only, not live GPS" cleanly and lists every unit', async () => {
    stub(reply(200, { configured: false, locations: [], fetched_at: null }));
    await kit.renderField('/field/fleet', FieldApp);
    await settle();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.getByRole('note').textContent).toMatch(/Roster only, not live GPS\..*not connected yet/);
    expect(document.querySelector('.fa-live-ok, .fa-live-warn')).toBeNull();
    expect(within(screen.getByRole('list', { name: 'Fleet units' })).getAllByRole('listitem')).toHaveLength(3);
    expect(screen.queryByRole('link', { name: /^Map/ })).toBeNull();
    expect(fetchMock.mock.calls[0][0]).toBe('/.netlify/functions/motive-locations');
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer user-jwt');
  });
});

describe('/field/fleet: live Motive GPS', () => {
  it('rows show unit, TACCon description, location, last seen and a Map link', async () => {
    stub(reply(200, LIVE));
    await kit.renderField('/field/fleet', FieldApp);
    await settle();
    const status = await screen.findByText(/^Live Motive GPS/);
    expect(status.textContent).toBe('Live Motive GPS · 2 of 3 units located · Updated Wed 12/16 10:04 AM');
    expect(status.getAttribute('role')).toBe('status');
    expect(screen.queryByText(/Roster only, not live GPS/)).toBeNull();

    const r412 = item('412'); // matched by Motive vehicle id
    expect(r412.textContent).toMatch(/Service truck/);
    expect(r412.textContent).toMatch(/Lexington, KY/);
    expect(r412.textContent).toMatch(/Last seen Wed 12\/16 9:05 AM/);
    const map = within(r412).getByRole('link', { name: 'Map for unit 412' });
    expect(map.getAttribute('href')).toBe('https://www.google.com/maps?q=37.980000,-84.470000');
    expect(map.getAttribute('target')).toBe('_blank');
    expect(map.getAttribute('rel')).toBe('noopener noreferrer');
    expect(map.className).toMatch(/fa-btn/); // 44 px tap target

    const r999 = item('999'); // matched by unit number
    expect(r999.textContent).toMatch(/Tri-axle dump/);
    expect(r999.textContent).toMatch(/I-64 near Louisville/);
    expect(within(r999).getByRole('link', { name: 'Map for unit 999' })).toBeTruthy();

    const r1012 = item('1012');
    expect(r1012.textContent).toMatch(/Not located/);
    expect(within(r1012).queryByRole('link')).toBeNull();
  });

  it('Located only and Refresh GPS', async () => {
    stub(reply(200, LIVE));
    await kit.renderField('/field/fleet', FieldApp);
    await settle();
    await screen.findByText(/^Live Motive GPS/);
    fireEvent.click(screen.getByRole('button', { name: 'Located only' }));
    expect(within(screen.getByRole('list', { name: 'Fleet units' })).getAllByRole('listitem')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'All units' }));
    expect(within(screen.getByRole('list', { name: 'Fleet units' })).getAllByRole('listitem')).toHaveLength(3);
    const n = fetchMock.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Refresh GPS' }));
    await waitFor(() => expect(fetchMock.mock.calls.length).toBe(n + 1));
  });
});

describe('/field/fleet: Motive did not answer', () => {
  it('a calm warning, the roster still listed and searchable', async () => {
    stub(reply(502, { configured: true, error: 'Could not reach Motive right now.', locations: [] }));
    await kit.renderField('/field/fleet', FieldApp);
    await settle();
    const warn = await screen.findByText(/could not be loaded right now/);
    expect(warn.className).toMatch(/fa-live-warn/);
    expect(screen.queryByText(/Roster only, not live GPS/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Refresh GPS' })).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Fleet units' })).getAllByRole('listitem')).toHaveLength(3);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search units' }), { target: { value: 'mack' } });
    expect(within(screen.getByRole('list', { name: 'Fleet units' })).getAllByRole('listitem')).toHaveLength(1);
    for (const c of state.db.calls) expect(c.ops.some((o) => ['update', 'insert', 'upsert', 'delete'].includes(o[0])), c.table).toBe(false);
  });
});
