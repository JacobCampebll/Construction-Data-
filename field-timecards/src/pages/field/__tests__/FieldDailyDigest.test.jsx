import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';

const state = vi.hoisted(() => ({ tables: {}, session: null }));
vi.mock('../../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../../test/fakeDb.js');
  const db = makeFakeDb(state.tables);
  state.db = db;
  return { db, must: ({ data, error }) => { if (error) throw error; return data; }, friendly: (e) => String(e?.message || e), rpc: async () => null, configured: true };
});
vi.mock('../../../lib/session.jsx', () => ({ useSession: () => state.session, SessionProvider: ({ children }) => children }));
vi.mock('../../../lib/files.js', async (orig) => ({ ...(await orig()), callFn: async () => ({ photos: [], docs: [] }) }));

const kit = await import('./kit.jsx');
const { default: FieldApp } = await import('../FieldApp.jsx');

const d = (n) => kit.addDays(kit.today(), -n);
const S = (id, n, foreman, email, extra = {}) => ({
  id, job_number: '100800', job_name: 'Allenco Trucking', work_date: d(n), shift: 1, foreman_name: foreman, foreman_email: email,
  status: 'submitted', labor_hours: 8, created_at: `2026-01-0${id.slice(1)}T12:00:00Z`, ...extra,
});

function setTables({ email = 'philip@allenco.com' } = {}) {
  kit.resetTables(state, []);
  Object.assign(state.tables, {
    v_card_summary: [
      S('c1', 1, 'Philip Hinkle', 'ph@allen.test', { status: 'approved', diary: 'Working conditions: Dry\n\nHauled base\n\nTags: Paving' }),
      S('c2', 1, 'Zed Ray', 'zed@allen.test'),
      S('c3', 2, 'Philip Hinkle', 'ph@allen.test'),
    ],
    v_production: [{ id: 'p1', card_id: 'c1', cost_code_id: 'cc1', job_number: '100800', code: '800100', description: 'Driving', unit: 'HR', quantity: 40, labor_hours: 50, work_date: d(1) }],
    v_material_detail: [{ id: 'm1', card_id: 'c1', item: 'DGA base', quantity: 120, unit: 'TN', vendor: 'Allen Quarry', work_date: d(1) }],
    v_sub_detail: [],
    app_user: [{ email: 'ph@allen.test', display_name: 'Philip Hinkle', employee_id: 'e1' }],
    employee: [{ id: 'e1', employee_no: '7', first_name: 'Philip', last_name: 'Hinkle', email, phone: '5025551234' }],
    cost_code: [{ id: 'cc1', budget_qty: 100, budget_hours: 100 }],
    job_location: [{ id: 'l1', job_number: '100800', kind: 'job', name: 'Hwy 60 yard', maps_url: 'https://maps.example.org/x' }],
  });
}
const list = () => screen.getByRole('list', { name: 'Filtered entries' });
const entries = () => within(list()).getAllByRole('listitem');
const open = async (path = '/field/daily-digest') => {
  await kit.renderField(path, FieldApp);
  await waitFor(() => expect(entries().length).toBe(3));
  await waitFor(() => expect(screen.getByTestId('digest-detail')).toBeTruthy());
};

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  state.session = kit.session(kit.OFFICE);
  kit.pickJob();
  setTables();
});

describe('Daily Digest (C9–C12)', () => {
  it('Entries: Job, Foreman, Date Range (Last 30 Days); one row per day and foreman, newest first, amber stripe', async () => {
    await open();
    const aside = screen.getByRole('complementary', { name: 'Entries' });
    for (const n of ['Job: 100800', 'Foreman: All', 'Date Range: Last 30 Days']) expect(within(aside).getByRole('button', { name: n })).toBeTruthy();
    expect(entries().map((e) => e.textContent)).toEqual([
      expect.stringContaining('PHILIP HINKLE'), expect.stringContaining('ZED RAY'), expect.stringContaining('PHILIP HINKLE'),
    ]);
    expect(entries()[2].textContent).toContain('ALLENCO TRUCKING');
    expect(list().className).toContain('fa-stripe');
    expect(entries()[0].getAttribute('aria-current')).toBe('true');
  });

  it('detail: badge, location card with Open in Maps, contact, time card status, and the four sections', async () => {
    await open();
    const detail = screen.getByTestId('digest-detail');
    expect(within(detail).getByRole('button', { name: /Change date/ })).toBeTruthy();
    expect(within(detail).getByText('Hwy 60 yard')).toBeTruthy();
    expect(within(detail).getByRole('link', { name: /Open in Maps/ }).getAttribute('href')).toBe('https://maps.example.org/x');
    await waitFor(() => expect(within(detail).getByRole('link', { name: /philip@allenco.com/ })).toBeTruthy());
    expect(within(detail).getByRole('link', { name: /\(502\) 555-1234/ }).getAttribute('href')).toBe('tel:5025551234');
    expect(within(detail).getByRole('link', { name: /View time card: Shift 1/ }).getAttribute('href')).toBe('/field/time-card-review?card=c1');
    expect(within(detail).getByText('Approved').closest('span').className).toContain('on');
    expect(within(detail).getByText('Reviewed').closest('span').className).not.toContain('on');
    const heads = [...detail.querySelectorAll('.fa-dd-sec h3')].map((h) => h.textContent);
    expect(heads).toEqual(['DIARY', 'PHOTOS & DOCUMENTS', 'COST CODES (1)', 'MATERIALS & SUBS']);
    expect(within(detail).getByText('Hauled base')).toBeTruthy();
    expect(within(detail).getByText('No photos for this date and foreman')).toBeTruthy();
    expect(within(detail).getByText('800100: DRIVING')).toBeTruthy();
    expect(within(detail).getByText('0.80')).toBeTruthy();
    expect(within(detail).getByText(/DGA base/)).toBeTruthy();
    expect(await within(detail).findByText('Set job location for weather')).toBeTruthy();
    expect(within(detail).queryByText('Forecast cannot be loaded')).toBeNull();
  });

  it('empty states for an entry with no diary, photos, codes or materials; no location data', async () => {
    state.tables.job_location = [];
    await open();
    fireEvent.click(entries()[1]);
    const detail = screen.getByTestId('digest-detail');
    expect(within(detail).getByText('No diary entry for this date and foreman')).toBeTruthy();
    expect(within(detail).getByText('No photos for this date and foreman')).toBeTruthy();
    expect(detail.querySelectorAll('.fa-dd-sec h3')[2].textContent).toBe('COST CODES (0)');
    expect(within(detail).getByText('No Location Data')).toBeTruthy();
    expect(within(detail).queryByRole('link', { name: /Open in Maps/ })).toBeNull();
  });

  it('a placeholder email is not a link', async () => {
    setTables({ email: 'philip@allen.test' });
    await open();
    await waitFor(() => expect(within(screen.getByTestId('digest-detail')).getByRole('link', { name: /555-1234/ })).toBeTruthy());
    expect(within(screen.getByTestId('digest-detail')).queryByRole('link', { name: /allen\.test/ })).toBeNull();
  });

  it('Next / Previous Entry step the entries and the list follows; Previous hidden at 1', async () => {
    await open();
    expect(screen.getByText('Viewing 1 of 3')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Previous Entry/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Next Entry/ }));
    expect(screen.getByText('Viewing 2 of 3')).toBeTruthy();
    expect(entries()[1].getAttribute('aria-current')).toBe('true');
    expect(screen.getByRole('button', { name: /Previous Entry/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Next Entry/ }));
    expect(screen.queryByRole('button', { name: /Next Entry/ })).toBeNull();
  });

  it('a sideways swipe over 60 px steps too', async () => {
    await open();
    const detail = screen.getByTestId('digest-detail');
    fireEvent.touchStart(detail, { touches: [{ clientX: 300 }] });
    fireEvent.touchEnd(detail, { changedTouches: [{ clientX: 200 }] });
    expect(screen.getByText('Viewing 2 of 3')).toBeTruthy();
    fireEvent.touchStart(screen.getByTestId('digest-detail'), { touches: [{ clientX: 200 }] });
    fireEvent.touchEnd(screen.getByTestId('digest-detail'), { changedTouches: [{ clientX: 230 }] });
    expect(screen.getByText('Viewing 2 of 3')).toBeTruthy();
    fireEvent.touchStart(screen.getByTestId('digest-detail'), { touches: [{ clientX: 100 }] });
    fireEvent.touchEnd(screen.getByTestId('digest-detail'), { changedTouches: [{ clientX: 200 }] });
    expect(screen.getByText('Viewing 1 of 3')).toBeTruthy();
  });

  it('the office edits the diary from the digest; foremen are told the digest is for the office', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Edit diary' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    document.body.innerHTML = '';
    state.session = kit.session(kit.ME);
    await kit.renderField('/field/daily-digest', FieldApp);
    expect(await screen.findByText('The Daily Digest is for the office.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit diary' })).toBeNull();
  });

  it('opened from Time Card Review: the job, day and foreman come from the link', async () => {
    await kit.renderField(`/field/daily-digest?job=100800&date=${d(1)}&foreman=Zed+Ray`, FieldApp);
    await waitFor(() => expect(state.db.calls.some((c) => c.table === 'v_card_summary')).toBe(true));
    const q = state.db.calls.filter((c) => c.table === 'v_card_summary').at(-1).ops;
    expect(q).toContainEqual(['gte', 'work_date', d(1)]);
    expect(q).toContainEqual(['lte', 'work_date', d(1)]);
    expect(q).toContainEqual(['ilike', 'foreman_name', 'Zed Ray']);
  });
});
