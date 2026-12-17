// Fleet / Motive live GPS on /live/motive (desktop): roster only until the server has a Motive key,
// then live locations, last seen and Map links; a calm warning keeps the roster when Motive fails.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const data = {
  'public.tw_vehicles': [
    { id: 'v1', number: '412', make: 'Ford', model: 'F-250', model_year: '2019', division: 'Paving', motive_vehicle_id: 55, active: true },
    { id: 'v2', number: '999', make: 'Mack', model: 'Granite', model_year: '2020', division: 'Trucking', motive_vehicle_id: null, active: true },
    { id: 'v3', number: '1012', make: 'Kenworth', model: 'T880', model_year: '2021', division: 'Trucking', motive_vehicle_id: 70, active: true },
  ],
  equipment: [{ equipment_no: '412', description: 'Service truck', category: 'LT' }, { equipment_no: '999', description: 'Tri-axle dump', category: 'DT' }],
  setting: [],
};
const fake = { db: null };
vi.mock('../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../test/fakeDb.js');
  fake.db = makeFakeDb(data);
  return { db: fake.db, must: ({ data: d, error }) => { if (error) throw error; return d; }, friendly: (e) => String(e?.message || e), configured: true, rpc: async () => null };
});
vi.mock('../../lib/files.js', async (orig) => ({ ...(await orig()), accessToken: async () => 'user-jwt' }));
vi.mock('../../lib/session.jsx', () => ({ useSession: () => ({ weekStart: 1, isOffice: false, isAdmin: false, profile: { email: 'f@x.com', display_name: 'Tom Reed' }, reload() {} }) }));

const { default: LiveData } = await import('../LiveData.jsx');

const LIVE = {
  configured: true,
  fetched_at: '2026-12-16T15:04:00Z',
  locations: [
    { motive_vehicle_id: 55, unit_no: 'RENAMED', lat: 37.98, lon: -84.47, located_at: '2026-12-16T14:05:00Z', location_text: 'Lexington, KY', speed: 0, bearing: 0 },
    { motive_vehicle_id: 123456, unit_no: '999', lat: 38.25, lon: -85.76, located_at: '2026-12-16T13:30:00Z', location_text: null, speed: 40, bearing: 180 },
  ],
};
const reply = (status, body) => vi.fn(async () => ({ ok: status >= 200 && status < 300, status, json: async () => body }));
let fetchMock;
const show = () => render(<MemoryRouter initialEntries={['/live/motive']}><Routes><Route path="/live/:tab?" element={<LiveData />} /></Routes></MemoryRouter>);
const rowOf = (block, unit) => within(block).getAllByRole('row').find((tr) => tr.querySelector('td')?.textContent === unit);

beforeEach(() => { fake.db.calls.length = 0; });
afterEach(() => { vi.unstubAllGlobals(); });
const stub = (f) => { fetchMock = f; vi.stubGlobal('fetch', f); };

describe('/live/motive: no Motive key on the server yet', () => {
  it('keeps "Roster only, not live GPS" with no warning, and the full roster', async () => {
    stub(reply(200, { configured: false, locations: [], fetched_at: null }));
    show();
    const block = await screen.findByRole('region', { name: 'Fleet roster' });
    await within(block).findByText('Service truck');
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.getByRole('note').textContent).toMatch(/Roster only, not live GPS\..*Live locations from Motive are not connected yet/);
    expect(document.querySelector('.live-motive-live, .live-motive-warn')).toBeNull();
    expect(document.body.textContent).not.toMatch(/could not/i);
    expect(within(block).queryByText('Location')).toBeNull();
    expect(within(block).getByText('1012')).toBeTruthy();
    const [url, opts] = fetchMock.mock.calls[0];
    expect(url).toBe('/.netlify/functions/motive-locations');
    expect(opts.headers.Authorization).toBe('Bearer user-jwt');
  });
});

describe('/live/motive: live Motive GPS', () => {
  it('shows the live status line, Location with Map links and Last Seen, matched by id then unit', async () => {
    stub(reply(200, LIVE));
    show();
    const status = await screen.findByText(/^Live Motive GPS/);
    expect(status.getAttribute('role')).toBe('status');
    expect(status.textContent).toBe('Live Motive GPS · 2 of 3 units located · Updated Wed 12/16 10:04 AM');
    expect(screen.queryByText(/Roster only, not live GPS/)).toBeNull();
    const block = screen.getByRole('region', { name: 'Fleet roster' });
    expect(within(block).getByRole('columnheader', { name: /Location/ })).toBeTruthy();
    expect(within(block).getByRole('columnheader', { name: /Last Seen/ })).toBeTruthy();

    // 412 matched by motive_vehicle_id (Motive's unit name differs)
    const r412 = rowOf(block, '412');
    expect(r412.textContent).toMatch(/Lexington, KY/);
    expect(r412.textContent).toMatch(/Wed 12\/16 9:05 AM/);
    const m412 = within(r412).getByRole('link', { name: 'Map for unit 412' });
    expect(m412.getAttribute('href')).toBe('https://www.google.com/maps?q=37.980000,-84.470000');
    expect(m412.getAttribute('target')).toBe('_blank');
    expect(m412.getAttribute('rel')).toBe('noopener noreferrer');

    // 999 has no Motive id in the roster: matched by unit number, shown as lat, lon
    const r999 = rowOf(block, '999');
    expect(r999.textContent).toMatch(/38\.25000, -85\.76000/);
    expect(within(r999).getByRole('link', { name: /^Map/ }).getAttribute('href')).toBe('https://www.google.com/maps?q=38.250000,-85.760000');

    // 1012 is not in Motive's answer
    const r1012 = rowOf(block, '1012');
    expect(r1012.textContent).toMatch(/Not located/);
    expect(within(r1012).queryByRole('link')).toBeNull();
    expect(within(block).getByText('Located now')).toBeTruthy();
  });

  it('Located only hides units without a location; All units brings them back', async () => {
    stub(reply(200, LIVE));
    show();
    await screen.findByText(/^Live Motive GPS/);
    const block = screen.getByRole('region', { name: 'Fleet roster' });
    fireEvent.click(within(block).getByRole('button', { name: 'Located only' }));
    expect(rowOf(block, '1012')).toBeUndefined();
    expect(rowOf(block, '412')).toBeTruthy();
    fireEvent.click(within(block).getByRole('button', { name: 'All units' }));
    expect(rowOf(block, '1012')).toBeTruthy();
  });

  it('Refresh asks again', async () => {
    stub(reply(200, LIVE));
    show();
    await screen.findByText(/^Live Motive GPS/);
    const n = fetchMock.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(fetchMock.mock.calls.length).toBe(n + 1));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Refresh' }).disabled).toBe(false));
  });
});

describe('/live/motive: Motive did not answer', () => {
  it('shows a calm warning and keeps the roster usable', async () => {
    stub(reply(502, { configured: true, error: 'Could not reach Motive right now.', locations: [] }));
    show();
    const warn = await screen.findByText(/could not be loaded right now/);
    expect(warn.textContent).toMatch(/could not be loaded right now.*roster below is still current/);
    expect(warn.className).not.toMatch(/blocked|bad/);
    expect(screen.queryByText(/Roster only, not live GPS/)).toBeNull();
    const block = screen.getByRole('region', { name: 'Fleet roster' });
    await within(block).findByText('Service truck');
    expect(rowOf(block, '1012')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeTruthy();
    fireEvent.change(within(block).getByRole('searchbox'), { target: { value: 'mack' } });
    expect(rowOf(block, '999')).toBeTruthy();
    expect(rowOf(block, '412')).toBeUndefined();
  });

  it('a network failure keeps "Roster only" and says live locations could not be checked', async () => {
    stub(vi.fn(async () => { throw new TypeError('offline'); }));
    show();
    await screen.findByText('Live locations could not be checked right now.');
    expect(screen.getByRole('note').textContent).toMatch(/Roster only, not live GPS/);
  });
});

describe('/live/motive: read only', () => {
  it('writes nothing to the database', async () => {
    stub(reply(200, LIVE));
    show();
    await screen.findByText(/^Live Motive GPS/);
    for (const c of fake.db.calls) expect(c.ops.some((o) => ['update', 'insert', 'upsert', 'delete'].includes(o[0])), c.table).toBe(false);
    expect(document.body.textContent).not.toMatch(/\bAI\b|assistant|artificial intelligence/i);
  });
});
