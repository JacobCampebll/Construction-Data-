import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const state = vi.hoisted(() => ({ tables: {}, session: null }));
vi.mock('../../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../../test/fakeDb.js');
  const db = makeFakeDb(state.tables);
  return { db, must: ({ data, error }) => { if (error) throw error; return data; }, friendly: (e) => String(e?.message || e), rpc: async () => null, configured: true };
});
vi.mock('../../../lib/session.jsx', () => ({ useSession: () => state.session, SessionProvider: ({ children }) => children }));
vi.mock('../../../lib/weather.js', async (orig) => ({ ...(await orig()), resetWeatherCache: vi.fn() }));

const kit = await import('./kit.jsx');
const { default: FieldApp } = await import('../FieldApp.jsx');
const queue = await import('../../../lib/fieldQueue.js');
const weather = await import('../../../lib/weather.js');
const { layoutOf } = await import('../../../components/field/FieldShell.jsx');

const hrefs = (els) => els.map((a) => a.getAttribute('href'));
const go = async (path = '/field') => { await kit.renderField(path, FieldApp); await screen.findByText('Work Plan'); };

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); queue.clear();
  kit.resetTables(state, [kit.card()]);
  state.session = kit.session(kit.ME);
  kit.pickJob();
});

describe('Work Plan (A3–A8, A12–A15)', () => {
  it('foreman: header bar, info band, no manager row, 10 field + safety rings and 8 planning tiles', async () => {
    await go();
    expect(screen.getByRole('heading', { name: 'Work Plan' })).toBeTruthy();
    expect(screen.getByText('ALLENCO TRUCKING')).toBeTruthy();
    expect(screen.getByText('100800')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Change Job' })).toBeTruthy();
    expect(screen.getByText('Jason Ward')).toBeTruthy();
    expect(screen.getByText('JW')).toBeTruthy();
    expect(screen.getByRole('button', { name: /today\. Change date$/ })).toBeTruthy();
    expect(document.querySelector('.fa-tile-solid')).toBeNull();
    expect(screen.getByText('MORE FIELD TOOLS')).toBeTruthy();
    const field = within(screen.getByRole('region', { name: 'Field entry' })).getAllByRole('link');
    expect(field.map((a) => a.textContent)).toEqual(['Diary', 'Photos', 'Time Card', 'Meetings', 'Forms', 'Materials & Subs']);
    expect(hrefs(field)).toEqual(['/field/diary', '/field/photos', '/field/time-card', '/field/meetings', '/field/forms', '/field/materials']);
    const safety = within(screen.getByRole('region', { name: 'Safety reporting' })).getAllByRole('link');
    expect(safety.map((a) => a.textContent)).toEqual(['Inspections', 'Near Miss', 'Incidents', 'Observations']);
    expect(hrefs(safety)).toEqual(['/field/inspections', '/field/near-miss', '/field/incidents', '/field/observations']);
    expect(document.querySelectorAll('.fa-tile-ring')).toHaveLength(18);
    const planning = within(screen.getByRole('region', { name: 'Planning' })).getAllByRole('link');
    expect(planning.map((a) => a.textContent)).toEqual(['Repair Requests', 'Truck Orders', 'Job Notes', 'Crew Schedule', 'QC Tests', 'Fleet', 'Bid Items & Specs', 'Field References']);
    expect(hrefs(planning)).toEqual(['/field/repair-requests', '/field/truck-orders', '/field/job-notes', '/field/schedule', '/field/qc', '/field/fleet', '/field/bid-items', '/field/references']);
    // Strict device routing: no Work Plan tile leaves the Field App.
    for (const a of document.querySelectorAll('.fa-workplan a')) expect(a.getAttribute('href')).toMatch(/^\/field(\/|$)/);
  });

  it('office sees the 4 solid manager circles', async () => {
    state.session = kit.session(kit.OFFICE);
    await go();
    const mgr = within(screen.getByRole('region', { name: 'Manager tools' })).getAllByRole('link');
    expect(mgr.map((a) => a.textContent)).toEqual(['Job Analysis', 'Time Card Review', 'Daily Digest', 'Project Controls']);
    expect(hrefs(mgr)).toEqual(['/field/job-analysis', '/field/time-card-review', '/field/daily-digest', '/field/project-controls']);
    expect(document.querySelectorAll('.fa-tile-solid')).toHaveLength(4);
  });

  it('a foreman with the PM capability sees the manager row too', async () => {
    state.tables.app_user_capability = [{ capability: 'pm' }];
    await go();
    await waitFor(() => expect(document.querySelectorAll('.fa-tile-solid')).toHaveLength(4));
  });

  it('List / Grid toggle shows the same tools as rows, and remembers nothing until Settings saves it', async () => {
    state.session = kit.session(kit.OFFICE);
    await go();
    const gridLinks = hrefs([...document.querySelectorAll('.fa-section:not(.fa-section-planning) a')]);
    fireEvent.click(screen.getByRole('button', { name: 'List view' }));
    expect(document.querySelector('.fa-scroll').getAttribute('data-view')).toBe('list');
    const rows = [...document.querySelectorAll('.fa-section:not(.fa-section-planning) a.fa-row')];
    expect(rows).toHaveLength(14);
    expect(hrefs(rows)).toEqual(gridLinks);
    fireEvent.click(screen.getByRole('button', { name: 'Grid view' }));
    expect(document.querySelector('.fa-scroll').getAttribute('data-view')).toBe('grid');
  });

  it('footer: Send All Transactions is off at 0, on with queued items, and sends them', async () => {
    await go();
    const off = screen.getByRole('button', { name: /Send All Transactions\(0\)/ });
    expect(off.disabled).toBe(true);
    expect(screen.getByText('Refreshed just now')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'The Allen Co. Inc' })).toBeTruthy();
    act(() => {
      queue.enqueue({ kind: 'diary', job: '100800', date: kit.today(), payload: { card_id: 'c1', diary: 'a' } });
      queue.enqueue({ kind: 'diary', job: '100800', date: kit.today(), payload: { card_id: 'c1', diary: 'b' } });
    });
    const on = screen.getByRole('button', { name: /Send All Transactions\(2\)/ });
    expect(on.disabled).toBe(false);
    expect(screen.getByTestId('sync-dot')).toBeTruthy();
    fireEvent.click(on);
    await screen.findByText('Sent 2 of 2');
    expect(queue.count()).toBe(0);
    expect(screen.queryByTestId('sync-dot')).toBeNull();
  });

  it('Sync sends what is waiting and refreshes', async () => {
    await go();
    act(() => { queue.enqueue({ kind: 'diary', job: '100800', date: kit.today(), payload: { card_id: 'c1', diary: 'x' } }); });
    expect(screen.getByTestId('sync-dot')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Sync/ }));
    await waitFor(() => expect(queue.count()).toBe(0));
    expect(screen.queryByTestId('sync-dot')).toBeNull();
  });

  it('the job falls back to the newest card when none is saved, and Change Job lists the foreman\'s jobs', async () => {
    localStorage.clear();
    await go();
    await screen.findByText('ALLENCO TRUCKING');
    expect(JSON.parse(localStorage.getItem('taccon.field.job')).job_number).toBe('100800');
    fireEvent.click(screen.getByRole('button', { name: 'Change Job' }));
    const dialog = await screen.findByRole('dialog', { name: 'Select Job' });
    await within(dialog).findByText('Allenco Trucking');
    expect(within(dialog).queryByText('US 60 Resurfacing')).toBeNull();
    fireEvent.click(within(dialog).getByText('Show all jobs'));
    const row = await within(dialog).findByText('US 60 Resurfacing');
    fireEvent.click(row);
    fireEvent.click(within(dialog).getByRole('button', { name: /OK/ }));
    await screen.findByText('US 60 RESURFACING');
    expect(JSON.parse(localStorage.getItem('taccon.field.job')).job_number).toBe('226436');
  });

  it('tapping the date badge changes the day (B5)', async () => {
    await go();
    fireEvent.click(screen.getByRole('button', { name: /Change date$/ }));
    const back3 = kit.addDays(kit.today(), -3);
    fireEvent.click(screen.getByRole('button', { name: back3 }));
    const { badgeParts } = await import('../../../lib/fieldApp.js');
    const want = badgeParts(back3, kit.today());
    expect(screen.getByRole('button', { name: new RegExp(`^${want.month} ${want.day}, ${want.word}`) })).toBeTruthy();
    expect(JSON.parse(sessionStorage.getItem('taccon.field.date')).date).toBe(back3);
    fireEvent.click(screen.getByRole('button', { name: /Change date$/ }));
    expect(screen.getByRole('button', { name: kit.addDays(kit.today(), 1) }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    expect(screen.getByRole('button', { name: /today\. Change date$/ })).toBeTruthy();
  });

  it('Settings: start view; no desktop view switch (A13)', async () => {
    await go();
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const sheet = screen.getByRole('dialog', { name: 'Settings' });
    fireEvent.click(within(sheet).getByRole('tab', { name: 'List' }));
    expect(localStorage.getItem('taccon.field.view')).toBe('list');
    expect(within(sheet).getByRole('tab', { name: 'List' }).getAttribute('aria-selected')).toBe('true');
    expect(within(sheet).queryByRole('button', { name: /desktop/i })).toBeNull();
    expect(sheet.textContent).not.toMatch(/Desktop/);
  });

  it('Refresh Data? offers New Changes Only / Full Refresh / Cancel; Full Refresh clears caches', async () => {
    await kit.renderField('/field/job-notes', FieldApp);
    fireEvent.click(await screen.findByRole('button', { name: 'Refresh' }));
    const sheet = screen.getByRole('dialog', { name: 'Refresh Data?' });
    expect(within(sheet).getAllByRole('button').map((b) => b.textContent).slice(1)).toEqual(['New Changes Only', 'Full Refresh', 'Cancel']);
    fireEvent.click(within(sheet).getByRole('button', { name: 'Full Refresh' }));
    await waitFor(() => expect(weather.resetWeatherCache).toHaveBeenCalled());
    expect(screen.queryByRole('dialog', { name: 'Refresh Data?' })).toBeNull();
  });

  it('Escape closes a sheet', async () => {
    await go();
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull();
  });

  it('the Work Plan has no Desktop Manager links (strict device routing)', async () => {
    state.session = kit.session(kit.OFFICE);
    await go();
    for (const name of ['Live Allen Data', 'Field Links', /Desktop/i, /Manager view/i]) {
      expect(screen.queryByRole('link', { name })).toBeNull();
    }
    // Repair Requests and Truck Orders are back, as native Field App screens.
    expect(screen.getByRole('link', { name: 'Repair Requests' }).getAttribute('href')).toBe('/field/repair-requests');
    expect(screen.getByRole('link', { name: 'Truck Orders' }).getAttribute('href')).toBe('/field/truck-orders');
    for (const a of document.querySelectorAll('a[href]')) expect(a.getAttribute('href')).not.toMatch(/^\/(requests|live|field-links)/);
  });

  it('the safety tools open their Field App screens (Pass C), not the full page', async () => {
    await kit.renderField('/field/meetings', FieldApp);
    expect(await screen.findByRole('heading', { name: 'Meetings' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Open Meetings/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Home/ }).getAttribute('href')).toBe('/field');
  });
});

describe('Refreshed ticker (A15)', () => {
  afterEach(() => vi.useRealTimers());
  it('moves from just now to 1 min ago', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await kit.renderField('/field', FieldApp);
    expect(screen.getByText('Refreshed just now')).toBeTruthy();
    act(() => { vi.advanceTimersByTime(61000); });
    expect(screen.getByText('Refreshed 1 min ago')).toBeTruthy();
  });

  it('pull down at the top refreshes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await kit.renderField('/field', FieldApp);
    act(() => { vi.advanceTimersByTime(125000); });
    expect(screen.getByText('Refreshed 2 min ago')).toBeTruthy();
    const scroller = document.querySelector('.fa-scroll');
    fireEvent.touchStart(scroller, { touches: [{ clientY: 100 }] });
    fireEvent.touchEnd(scroller, { changedTouches: [{ clientY: 200 }] });
    await waitFor(() => expect(screen.getByText('Refreshed just now')).toBeTruthy());
  });
});

describe('Responsive layout (A11)', () => {
  it('field.css has the portrait, phone and landscape breakpoints', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/components/field/field.css'), 'utf8');
    expect(css).toContain('@media (max-width: 1023px)');
    expect(css).toContain('@media (max-width: 767px)');
    expect(css).toContain('@media (min-width: 1024px) and (orientation: landscape)');
  });
  it('layoutOf reads matchMedia', () => {
    const win = (match) => ({ matchMedia: (q) => ({ matches: match(q) }) });
    expect(layoutOf(win(() => false))).toBe('landscape');
    expect(layoutOf(win((q) => q === '(max-width: 1023px)'))).toBe('portrait');
    expect(layoutOf(win((q) => q.includes('767')))).toBe('phone');
  });
  it('FieldShell sets data-layout', async () => {
    const orig = window.matchMedia;
    window.matchMedia = (q) => ({ matches: q === '(max-width: 1023px)', addListener() {}, removeListener() {} });
    try {
      await go();
      expect(document.querySelector('.fa-app').getAttribute('data-layout')).toBe('portrait');
    } finally { window.matchMedia = orig; }
  });
});
