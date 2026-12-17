import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const data = {
  // Shared
  v_jobs: [
    { job_number: '226436', job_name: 'US 60 Resurfacing', pm: 'Jane Smith', superintendent: 'Bob Lee', cid: '241234' },
    { job_number: '229900', job_name: 'KY 9 Widening', pm: 'Carl Diaz', superintendent: 'Bob Lee', cid: null },
  ],
  time_card: [
    { id: 'c1', job_number: '226436', job_name: 'US 60 Resurfacing', work_date: '2026-12-08', foreman_name: 'Tom Reed', status: 'submitted', diary: 'Paved lane 1, rain at 2 pm' },
    { id: 'c2', job_number: '229900', job_name: 'KY 9 Widening', work_date: '2026-12-07', foreman_name: 'Ann Cole', status: 'draft', diary: 'Set forms for box culvert' },
  ],
  // Dashboard / digest
  v_schedule_status: [], v_crew_job_suggest: [], audit_log: [], tag: [], job_tag: [], v_material_detail: [], v_sub_detail: [],
  v_production: [],
  v_card_summary: [
    { id: 'c1', job_number: '226436', job_name: 'US 60 Resurfacing', work_date: '2026-12-08', foreman_name: 'Tom Reed', status: 'submitted', labor_hours: 10, equipment_hours: 4, crew_count: 3, diary: 'Paved lane 1', photo_count: 0, shift: 1 },
  ],
  // Quantities
  v_cost_code_progress: [
    { job_number: '226436', code: '201.10', description: 'Base A', unit: 'TON', budget_qty: 100, qty_to_date: 40, budget_hours: 50, hours_to_date: 20 },
    { job_number: '226436', code: '201.20', description: 'Base B', unit: 'TON', budget_qty: 100, qty_to_date: 60, budget_hours: 50, hours_to_date: 30 },
    { job_number: '226436', code: '305', description: 'Stripe', unit: 'LF', budget_qty: 1000, qty_to_date: 250, budget_hours: 10, hours_to_date: 5 },
  ],
  // Live Allen data
  v_plant_tickets: [
    { ticket_no: 'T1', ticket_date: '2026-12-08', date_out: '2026-12-08T14:00:00Z', phase_code: '2', mix_code: 'B25', mix_description: 'Base 1.0', tons: 22.5, truck: '41', hauler_name: 'Allen', site_name: 'Lexington' },
    { ticket_no: 'T2', ticket_date: '2026-12-07', date_out: '2026-12-07T14:00:00Z', phase_code: '2', mix_code: 'B25', mix_description: 'Base 1.0', tons: 20, truck: '42', hauler_name: 'Allen', site_name: 'Lexington' },
  ],
  'public.ils_app_recent_tickets': [],
  'public.v_volumetric_summary': [
    { id: 9, sampled_at: '2026-12-08T15:00:00Z', jmf_number: 'J-77', mix_type: 'Surface', lot_number: 1, sublot_number: 2, air_voids: 4.1, vma: 15.2, ac_pct: 5.6, location: 'Lexington', is_process_control: false },
  ],
  'public.mix_designs': [{ id: 3, jmf_number: 'J-77', mix_type: 'Surface', design_air_voids: 4, design_vma: 15, optimum_ac_pct: 5.5, effective_date: '2026-03-01', active: true }],
  'public.cores': [{ id: 5, cored_at: '2026-12-08', core_number: 1, lot_number: 1, sublot_number: 2, station: '10+00', thickness_in: 1.5, gmb: 2.35 }],
  'public.po_orders': [],
  'public.qt_purchase_orders': [{ id: 'q1', po_number: 'PO-1001', date_ordered: '2026-12-01', vendor_name: 'Hoosier Pipe', ordered_by: 'Jane Smith', status: 'open' }],
  'public.plant_weather_daily': new Error('permission denied for table plant_weather_daily'),
  'public.rainout': [],
  'public.tw_vehicles': [{ id: 'v1', number: '101', motive_vehicle_id: 55, active: true }, { id: 'v2', number: '102', motive_vehicle_id: null, active: true }],
  setting: [],
};

const fake = { db: null };
vi.mock('../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../test/fakeDb.js');
  fake.db = makeFakeDb(data);
  return { db: fake.db, must: ({ data: d, error }) => { if (error) throw error; return d; }, friendly: (e) => String(e?.message || e), configured: true, rpc: async () => null };
});
vi.mock('../../lib/session.jsx', () => ({ useSession: () => ({ weekStart: 1, isOffice: true, isAdmin: true, profile: { email: 'o@x.com', display_name: 'Office' }, reload() {} }) }));
vi.mock('../../lib/foremen.js', () => ({ loadForemen: async () => [], whereForeman: (q) => q }));
vi.mock('../../lib/dates.js', async (orig) => ({ ...(await orig()), today: () => '2026-12-08' }));

const { default: LiveData } = await import('../LiveData.jsx');
const { default: DiaryNotes } = await import('../DiaryNotes.jsx');
const { default: Dashboard } = await import('../Dashboard.jsx');
const { default: Digest } = await import('../Digest.jsx');
const { default: Quantities } = await import('../Quantities.jsx');
const { IntegrationsHub, FieldLinks } = await import('../Integrations.jsx');

const show = (path, el, route = path.split('?')[0]) => render(
  <MemoryRouter initialEntries={[path]}><Routes><Route path={route} element={el} /></Routes></MemoryRouter>,
);
const callsTo = (t) => fake.db.calls.filter((c) => c.table === t);

beforeEach(() => { fake.db.calls.length = 0; data.setting = []; });

describe('Live Allen data (read only)', () => {
  it('Live ILS sums tons to date by phase and mix for the picked job', async () => {
    show('/live/ils?job=226436', <LiveData />, '/live/:tab');
    const block = await screen.findByRole('region', { name: 'Tons to date · 226436' });
    await within(block).findAllByText('42.5');
    expect(within(block).getAllByText('Tons to date').length).toBeGreaterThan(0);
    expect(within(block).getAllByText('B25').length).toBeGreaterThan(0);
    const q = callsTo('v_plant_tickets')[0];
    expect(q.ops).toContainEqual(['eq', 'job_number', '226436']);
    expect(q.ops.some((o) => o[0] === 'update' || o[0] === 'insert' || o[0] === 'delete')).toBe(false);
  });

  it('shows an access note, not data, when the live ILS feed returns nothing for this sign-in', async () => {
    show('/live/ils', <LiveData />, '/live/:tab');
    const block = await screen.findByRole('region', { name: /ILS tickets, today and yesterday/ });
    expect(await within(block).findByRole('note')).toBeTruthy();
    expect(within(block).getByRole('note').textContent).toMatch(/signed in with your Allen Microsoft account/);
    expect(screen.getByText(/Pick a job to see its tons to date/)).toBeTruthy();
  });

  it('Live QC Data shows tests by mix, the mix design and cores for the job', async () => {
    show('/live/qc?job=226436', <LiveData />, '/live/:tab');
    const tests = await screen.findByRole('region', { name: 'QC tests · 226436' });
    await within(tests).findAllByText('J-77');
    expect(callsTo('public.v_volumetric_summary')[0].ops).toContainEqual(['eq', 'allen_job_number', '226436']);
    expect(await screen.findByRole('region', { name: 'Mix designs (JMF)' })).toBeTruthy();
    const cores = await screen.findByRole('region', { name: 'Cores' });
    await within(cores).findByText('10+00');
  });

  it('Purchase Orders says po_orders is not readable and lists quote-tool POs', async () => {
    show('/live/po', <LiveData />, '/live/:tab');
    const po = await screen.findByRole('region', { name: 'Purchase orders' });
    expect((await within(po).findByRole('note')).textContent).toMatch(/no read policy/);
    const qt = await screen.findByRole('region', { name: 'Quote-tool purchase orders' });
    await within(qt).findByText('Hoosier Pipe');
  });

  it('Plant Weather reports a refused table as no access', async () => {
    show('/live/weather', <LiveData />, '/live/:tab');
    const wx = await screen.findByRole('region', { name: 'Plant weather (daily)' });
    expect((await within(wx).findByRole('note')).textContent).toMatch(/Not readable by TACCon users/);
  });
});

describe('Live Allen data shows no database names (P0-06)', () => {
  const RAW = /public\.|ils_app|qt_|\bv_[a-z_]+/;
  for (const tab of ['ils', 'qc', 'schedule', 'po', 'weather', 'motive']) {
    it(`${tab} tab`, async () => {
      const { container } = show(`/live/${tab}?job=226436`, <LiveData />, '/live/:tab');
      await waitFor(() => expect(container.querySelector('.hj-spinner')).toBeNull());
      expect(container.textContent).not.toMatch(RAW);
      const tabs = screen.getAllByRole('tab');
      expect(tabs.map((t) => t.textContent)).toEqual(['Live ILS', 'Live QC Data', 'Crew Schedule', 'Purchase Orders', 'Plant Weather', 'Fleet / Motive']);
      expect(tabs.filter((t) => t.getAttribute('aria-selected') === 'true')).toHaveLength(1);
    });
  }
});

describe('General Diary Notes', () => {
  it('opens the Dashboard with the newest diary notes', async () => {
    show('/', <Dashboard />);
    const panel = await screen.findByRole('region', { name: 'General diary notes' });
    expect(within(panel).getByRole('link', { name: 'All diary notes' })).toBeTruthy(); // visible while collapsed
    const head = within(panel).getByRole('button', { name: /General Diary Notes/ });
    expect(head.getAttribute('aria-expanded')).toBe('false');
    await waitFor(() => expect(head.textContent).toMatch(/General Diary Notes \(\d+\)/));
    fireEvent.click(head);
    await within(panel).findByText('Paved lane 1, rain at 2 pm');
    expect(within(panel).getByText('Set forms for box culvert')).toBeTruthy();
    expect(within(panel).getByRole('link', { name: 'All diary notes' }).getAttribute('href')).toBe('/diary-notes');
    expect(callsTo('time_card')[0].ops).toContainEqual(['not', 'diary', 'is', null]);
  });

  it('report page filters by words and exports', async () => {
    const { container } = show('/diary-notes?q=culvert', <DiaryNotes />);
    await screen.findByText('Set forms for box culvert');
    expect(screen.queryByText('Paved lane 1, rain at 2 pm')).toBeNull();
    expect(screen.getByText(/1 card diary/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Export to Excel/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(container.textContent).toContain('Paved lane 1, rain at 2 pm'));
  });
});

describe('Daily Digest PM / Superintendent feeds', () => {
  it('limits the feed to the PM\'s jobs from the job list', async () => {
    show('/digest?d=2026-12-08&role=pm&person=Jane%20Smith', <Digest />, '/digest');
    const feed = await screen.findByRole('region', { name: 'Person feed' });
    await within(feed).findByText(/1 job: 226436/);
    expect(within(feed).getByText('PM feed · Jane Smith')).toBeTruthy();
    await waitFor(() => expect(callsTo('v_card_summary').some((c) => c.ops.some((o) => o[0] === 'in' && o[1] === 'job_number' && o[2].join() === '226436'))).toBe(true));
    expect(screen.getByRole('button', { name: 'Change PM or superintendent' })).toBeTruthy();
  });

  it('offers PMs and superintendents with their job counts', async () => {
    show('/digest?d=2026-12-08&job=226436', <Digest />, '/digest');
    fireEvent.click(screen.getByRole('button', { name: 'Change foreman' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'PM / Superintendent feed…' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Superintendent' }).textContent).toContain('Bob Lee (2)'));
    expect(screen.getByRole('combobox', { name: 'PM' }).textContent).toContain('Jane Smith (1)');
  });
});

describe('Quantities phase grouping', () => {
  it('groups the Details grid by cost code prefix', async () => {
    const { container } = show('/quantities?job=226436', <Quantities />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Details' }));
    await screen.findByText('Base A');
    fireEvent.change(screen.getByRole('combobox', { name: 'Group phases by' }), { target: { value: 'prefix' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Prefix' }), { target: { value: 'segment' } });
    await waitFor(() => expect(container.querySelector('.qt-groups')).toBeTruthy());
    const rows = [...container.querySelectorAll('.qt-groups tbody tr')].map((r) => r.textContent);
    expect(rows[0]).toContain('201…');
    expect(rows[0]).toContain('201.10, 201.20');
    expect(rows[0]).toContain('50%');
    expect(rows[1]).toContain('305…');
  });
});

describe('Integrations and Field Links', () => {
  it('lists each outside system with status; endpoint and credentials under Technical details', async () => {
    show('/setup/integrations', <IntegrationsHub />);
    const jcjm = screen.getByRole('article', { name: 'Viewpoint Vista: Job master (JCJM)' });
    expect(within(jcjm).getByText('Not connected')).toBeTruthy();
    expect(within(jcjm).getByText('Technical details (for IT)')).toBeTruthy(); // admin
    expect(within(jcjm).getByText(/JCJM \(job master\)/)).toBeTruthy();
    expect(screen.getByRole('article', { name: 'Microsoft Dynamics 365: Opportunities' }).textContent).toContain('api/data/v9.2/opportunities');
    const motive = screen.getByRole('article', { name: 'Motive (live feed)' });
    await within(motive).findByText(/2 fleet vehicles, 1 with a Motive vehicle ID/);
    const phases = screen.getByRole('article', { name: /Job cost phases/ });
    expect(within(phases).getByRole('link', { name: 'Import in Setup' }).getAttribute('href')).toBe('/setup/cost-codes');
  });

  it('checks a CSV against the template and stores nothing', async () => {
    show('/setup/integrations', <IntegrationsHub />);
    const card = screen.getByRole('article', { name: 'Microsoft Dynamics 365: Opportunities' });
    const file = new File(['opportunity,job_number,owner\nUS 60,226436,KYTC\n'], 'opps.csv', { type: 'text/csv' });
    fireEvent.change(within(card).getByLabelText(/Check a CSV/), { target: { files: [file] } });
    const res = await within(card).findByRole('status');
    expect(res.textContent).toMatch(/looks right: 1 row/);
    expect(res.textContent).toMatch(/Nothing is stored/);
    expect(fake.db.calls.some((c) => c.ops.some((o) => ['insert', 'upsert', 'update'].includes(o[0])))).toBe(false);
  });

  it('Field Links opens configured addresses and fills in the unit number', async () => {
    data.setting = [{ key: 'field_links', value: { equipment_moves: 'https://moves.example/u/{unit}', motive: 'javascript:alert(1)' } }];
    show('/field-links', <FieldLinks />);
    const moves = await screen.findByRole('region', { name: 'Quick Find Equipment Moves' });
    fireEvent.change(await within(moves).findByRole('textbox', { name: 'Unit number' }), { target: { value: '512' } });
    expect(within(moves).getByRole('link', { name: /Open Quick Find/ }).getAttribute('href')).toBe('https://moves.example/u/512');
    expect(within(screen.getByRole('region', { name: 'Motive' })).getByText('No address yet')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Plans & Specs' })).getByRole('link', { name: /Photos & Docs/ }).getAttribute('href')).toBe('/files?t=docs');
    expect(within(screen.getByRole('region', { name: 'Pre-Trip Inspections' })).getByRole('link', { name: /Open Pre-Trip/ }).getAttribute('href')).toBe('https://pretripqr.netlify.app/');
  });
});
