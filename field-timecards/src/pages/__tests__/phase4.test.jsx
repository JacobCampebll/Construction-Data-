import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { today } from '../../lib/dates.js';

const T = (d) => d; // dates are plain strings
const state = { changeOrders: null };
const data = {
  // Dashboard
  v_schedule_status: [],
  v_crew_job_suggest: [],
  audit_log: [],
  tag: [{ id: 'tg1', name: 'District 7', applies_to: 'job', active: true }],
  job_tag: (ops) => (ops.some((o) => o[0] === 'in' && o[2].includes('tg1')) ? [{ job_number: '226436' }] : []),
  v_production: [
    { job_number: '226436', job_name: 'US 60 Resurfacing', card_id: 'c1', code: '100', description: 'Surface', unit: 'TON', quantity: 50, labor_hours: 10, equipment_hours: 4, work_date: T('2026-12-01') },
    { job_number: '229900', job_name: 'KY 9 Widening', card_id: 'c2', code: '200', description: 'Base', unit: 'TON', quantity: 40, labor_hours: 8, equipment_hours: 2, work_date: T('2026-12-07') },
  ],
  v_card_summary: [
    { id: 'c1', job_number: '226436', job_name: 'US 60 Resurfacing', work_date: '2026-12-08', foreman_name: 'Tom Reed', status: 'submitted', labor_hours: 10, equipment_hours: 4, crew_count: 3, diary: 'Paved lane 1', photo_count: 0, shift: 1 },
    { id: 'c2', job_number: '229900', job_name: 'KY 9 Widening', work_date: '2026-12-07', foreman_name: 'Ann Cole', status: 'submitted', labor_hours: 8, equipment_hours: 2, crew_count: 2, diary: null, photo_count: 0, shift: 1 },
  ],
  v_material_detail: [],
  v_sub_detail: [],
  time_card: [{ diary: 'Old note' }],
  // Change orders
  change_order: () => state.changeOrders,
  v_co_lines: [
    { change_order_id: 'co1', amount: 1000, price_missing: false },
    { change_order_id: 'co2', amount: 2500, price_missing: false },
    { change_order_id: 'co3', amount: 300, price_missing: true },
  ],
  v_jobs: [{ job_number: '226436', job_name: 'US 60 Resurfacing' }],
  // Quantities
  v_cost_code_progress: [
    { job_number: '226436', code: '100', description: 'Surface', unit: 'TON', budget_qty: 200, qty_to_date: 60 },
    { job_number: '226436', code: '200', description: 'Base', unit: 'TON', budget_qty: 100, qty_to_date: 25 },
  ],
  // Export to accounting
  setting: [
    { key: 'payroll_format', value: { delimiter: ',', header: true, date_format: 'MM/DD/YYYY', extension: '.csv', columns: [
      { header: 'Employee', field: 'employee_no' }, { header: 'Class', field: 'pay_class' }, { header: 'GL', field: 'accounting_code' },
      { header: 'Company', value: '1' }, { header: 'Hours', field: 'hours' },
    ] } },
  ],
};

const fake = { db: null };
vi.mock('../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../test/fakeDb.js');
  fake.db = makeFakeDb(data);
  return { db: fake.db, must: ({ data: d, error }) => { if (error) throw error; return d; }, friendly: (e) => String(e?.message || e), configured: true, rpc: async () => null };
});
vi.mock('../../lib/session.jsx', () => ({ useSession: () => ({ weekStart: 1, isOffice: true, isAdmin: true, profile: { email: 'o@x.com', display_name: 'Office' }, reload() {} }) }));
vi.mock('../../lib/foremen.js', () => ({ loadForemen: async () => [{ foreman_key: 'TOM REED', foreman_name: 'Tom Reed' }], whereForeman: (q) => q }));
const files = { photos: [], docs: [] };
vi.mock('../../lib/files.js', () => ({
  callFn: vi.fn(async (name) => (name === 'photos' ? { photos: files.photos } : { docs: files.docs })),
  fileSize: () => '',
}));
const csv = vi.hoisted(() => ({ download: vi.fn() }));
vi.mock('../../lib/csv.js', async (orig) => ({ ...(await orig()), download: csv.download }));

const { default: Dashboard, dashMatch } = await import('../Dashboard.jsx');
const { default: ChangeOrders } = await import('../ChangeOrders.jsx');
const { default: Files, photoDocRows } = await import('../Files.jsx');
const { default: Digest } = await import('../Digest.jsx');
const { default: Quantities } = await import('../Quantities.jsx');
const { default: ExportAccounting } = await import('../setup/ExportAccounting.jsx');

function Where() {
  const l = useLocation();
  return <output data-testid="where">{l.pathname}{l.search}</output>;
}
const show = (path, el, route = path.split('?')[0]) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes><Route path={route} element={el} /></Routes>
    <Where />
  </MemoryRouter>,
);
const where = () => screen.getByTestId('where').textContent;
const runReport = async () => {
  fireEvent.click(screen.getByRole('button', { name: /RUN REPORT/ }));
  return screen.findByTestId('job-view');
};

beforeEach(() => { fake.db.calls.length = 0; csv.download.mockClear(); });

// ---------------------------------------------------------------------------
describe('Dashboard strip (B1–B4)', () => {
  it('shows the title, RUN REPORT and the four strip cells', async () => {
    show('/', <Dashboard />);
    expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /RUN REPORT/ })).toBeTruthy();
    const strip = screen.getByRole('group', { name: 'Filters' });
    for (const t of ['JOB TAGS', 'RUN REPORT', 'VIEW', 'SEARCH']) expect(within(strip).getByText(t)).toBeTruthy();
    expect(within(strip).getByText('Click to select')).toBeTruthy();
    expect(within(strip).getByText('On Demand')).toBeTruthy();
    expect(within(strip).getByRole('combobox', { name: 'View' }).value).toBe('total');
    expect(screen.getByRole('link', { name: '+ New card' })).toBeTruthy();
    expect(screen.getByRole('link', { name: "Yesterday's digest" })).toBeTruthy();
    // On Demand: nothing until the report runs.
    expect(screen.getByText('Choose filters and press RUN REPORT')).toBeTruthy();
    expect(screen.queryByTestId('job-view')).toBeNull();
    await within(await runReport()).findByText('KY 9 Widening');
  });

  it('RUN REPORT shows a spinner, then the output and a Last run stamp', async () => {
    show('/', <Dashboard />);
    fireEvent.click(screen.getByRole('button', { name: /RUN REPORT/ }));
    expect(screen.getByRole('button', { name: /Running/ }).disabled).toBe(true);
    expect(screen.getByRole('status', { name: 'Running report' })).toBeTruthy();
    const stamp = await screen.findByText(/^Last run /);
    expect(stamp.textContent).toMatch(/^Last run (Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d+\/\d+ \d+:\d\d (AM|PM) · \d+ jobs?$/);
    expect(screen.getByRole('button', { name: /RUN REPORT/ }).disabled).toBe(false);
  });

  it('secondary panels start collapsed with count badges', async () => {
    show('/', <Dashboard />);
    const head = screen.getByRole('button', { name: /Needs attention/ });
    expect(head.getAttribute('aria-expanded')).toBe('false');
    await waitFor(() => expect(head.textContent).toMatch(/Needs attention2/));
    expect(screen.queryByText('Waiting for approval', { selector: 'h2' })).toBeNull();
    fireEvent.click(head);
    expect(screen.getByText('Waiting for approval', { selector: 'h2' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /General Diary Notes/ }).getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('button', { name: /Recent activity/ }).getAttribute('aria-expanded')).toBe('false');
  });

  it('SEARCH filters the job view and panels when the report runs', async () => {
    show('/', <Dashboard />);
    const jobs = await runReport();
    await within(jobs).findByText('KY 9 Widening');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search' }), { target: { value: '229900' } });
    expect(within(jobs).getByText('US 60 Resurfacing')).toBeTruthy(); // not applied until RUN REPORT
    fireEvent.click(screen.getByRole('button', { name: /RUN REPORT/ }));
    await waitFor(() => expect(within(screen.getByTestId('job-view')).queryByText('US 60 Resurfacing')).toBeNull());
    expect(within(screen.getByTestId('job-view')).getByText('KY 9 Widening')).toBeTruthy();
    expect(screen.getByText(/matching "229900"/)).toBeTruthy();
  });

  it('JOB TAGS picker limits results to tagged jobs', async () => {
    show('/', <Dashboard />);
    await within(await runReport()).findByText('KY 9 Widening');
    fireEvent.click(screen.getByRole('button', { name: /JOB TAGS/ }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'District 7' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(within(screen.getByRole('group', { name: 'Filters' })).getByText('District 7')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /RUN REPORT/ }));
    await waitFor(() => expect(within(screen.getByTestId('job-view')).queryByText('KY 9 Widening')).toBeNull());
    expect(within(screen.getByTestId('job-view')).getByText('US 60 Resurfacing')).toBeTruthy();
    expect(fake.db.calls.some((c) => c.table === 'job_tag' && c.ops.some((o) => o[0] === 'in'))).toBe(true);
  });

  it('matches rows by tag set and search text', () => {
    const row = { job_number: '1', job_name: 'Main St', foreman_name: 'Tom' };
    expect(dashMatch(row, { tagJobs: null, search: '' })).toBe(true);
    expect(dashMatch(row, { tagJobs: new Set(['2']), search: '' })).toBe(false);
    expect(dashMatch(row, { tagJobs: new Set(['1']), search: 'tom' })).toBe(true);
    expect(dashMatch({ scheduled_job_numbers: ['9'], foreman_name: 'Ann' }, { tagJobs: new Set(['9']), search: 'ann' })).toBe(true);
  });
});

// ---------------------------------------------------------------------------
describe('Change Orders (D1–D4)', () => {
  const cos = [
    { id: 'co1', job_number: '226436', co_number: '1', title: 'Extra curb', description: 'Main St curb', status: 'open', customer_ref: '', created_at: '2026-12-01T10:00:00Z' },
    { id: 'co2', job_number: '226436', co_number: '2', title: 'Added overlay', description: '', status: 'closed', customer_ref: 'CO-7', created_at: '2026-11-20T10:00:00Z' },
    { id: 'co3', job_number: '226436', co_number: '3', title: 'Dropped item', description: '', status: 'void', customer_ref: '', created_at: '2026-11-25T10:00:00Z' },
  ];

  it('Potential tab lists open and void change orders with the legend totals', async () => {
    state.changeOrders = cos;
    show('/change-orders', <ChangeOrders />);
    expect(screen.getByRole('tab', { name: 'Potential Changes' }).getAttribute('aria-selected')).toBe('true');
    expect(await screen.findByRole('link', { name: 'Extra curb' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Dropped item' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Added overlay' })).toBeNull();
    const legend = screen.getByLabelText('Change order totals');
    const item = (k) => legend.querySelector(`[data-bucket="${k}"]`);
    // Label over amount, as in HeavyJob.
    expect(item('rejected').querySelector('b').textContent).toBe('$300.00');
    expect(item('internal').querySelector('b').textContent).toBe('$0.00');
    expect(item('pending').querySelector('b').textContent).toBe('$1,000.00');
    expect(item('approved').querySelector('b').textContent).toBe('$2,500.00');
    expect(legend.querySelector('.co-original').textContent).toBe('Original value, all jobs$3,800.00');
  });

  it('uses HeavyJob column order with Job and Identification bands', async () => {
    state.changeOrders = cos;
    const { container } = show('/change-orders', <ChangeOrders />);
    await screen.findByRole('link', { name: 'Extra curb' });
    const bands = [...container.querySelectorAll('.hj-band-row th')].map((t) => t.textContent.trim()).filter(Boolean);
    expect(bands).toEqual(['Job', 'Identification']);
    // P1-07: four-cell strip; COLUMNS says how many are showing.
    const strip = container.querySelector('.co-strip');
    expect([...strip.querySelectorAll('.hj-strip-label')].map((l) => l.textContent)).toEqual(['JOB(S)', 'SEARCH', 'MORE FILTERS', 'COLUMNS']);
    expect(strip.textContent).toContain('No other filters applied');
    expect(strip.textContent).toContain('Showing 10 out of 11');
    const heads = [...container.querySelectorAll('thead tr:not(.hj-band-row):not(.hj-filter-row) th')].map((t) => t.textContent.replace(/[⇅▲▼]/g, '').trim());
    expect(heads.filter(Boolean).slice(0, 9)).toEqual(['Preview', 'PCO #', 'Subject', 'Description', 'Status', 'Change Order', 'Code', 'Description', 'Date']);
    expect(screen.getByRole('checkbox', { name: 'Select change order 1' })).toBeTruthy();
  });

  it('SEARCH, MORE FILTERS and the Preview eye (P1-07)', async () => {
    state.changeOrders = cos;
    const { container } = show('/change-orders', <ChangeOrders />);
    await screen.findByRole('link', { name: 'Extra curb' });
    fireEvent.change(screen.getByLabelText('Search change orders'), { target: { value: 'main st' } });
    expect(screen.queryByRole('link', { name: 'Dropped item' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Search change orders'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /MORE FILTERS/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Rejected' }));
    expect(container.querySelector('.co-strip').textContent).toContain('MORE FILTERSRejected');
    expect(screen.queryByRole('link', { name: 'Extra curb' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Preview change order 3' }));
    expect(screen.getByRole('link', { name: 'Open change order' }).getAttribute('href')).toBe('/change-orders/co3');
  });

  it('Executed tab shows closed change orders and DOWNLOAD ALL writes a CSV', async () => {
    state.changeOrders = cos;
    show('/change-orders?tab=executed', <ChangeOrders />);
    expect(await screen.findByRole('link', { name: 'Added overlay' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Extra curb' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /DOWNLOAD ALL/ }));
    expect(csv.download).toHaveBeenCalledTimes(1);
    const [name, body] = csv.download.mock.calls[0];
    expect(name).toBe('change_orders_executed.csv');
    expect(body).toContain('Added overlay');
    expect(body).not.toContain('Extra curb');
  });

  it('shows the hatched Nothing to display strip when a tab is empty', async () => {
    state.changeOrders = [cos[0]];
    const { container } = show('/change-orders?tab=executed', <ChangeOrders />);
    await waitFor(() => expect(container.querySelector('.hj-hatched')).toBeTruthy());
    expect(container.querySelector('.hj-hatched').textContent).toBe('Nothing to display');
  });
});

// ---------------------------------------------------------------------------
describe('Photos & Docs (E1–E5)', () => {
  const photos = [
    { id: 'p1', card_id: 'c1', job_number: '226436', job_name: 'US 60 Resurfacing', work_date: '2026-12-08', foreman_name: 'Tom Reed', caption: 'Lane 1', url: 'https://x/1.jpg', created_at: '2026-12-08T15:00:00Z' },
    { id: 'p2', card_id: 'c1', job_number: '226436', job_name: 'US 60 Resurfacing', work_date: '2026-12-08', foreman_name: 'Tom Reed', caption: '', url: 'https://x/2.jpg', created_at: '2026-12-08T15:00:00Z' },
    { id: 'p3', card_id: 'c2', job_number: '229900', job_name: 'KY 9 Widening', work_date: '2026-12-07', foreman_name: 'Ann Cole', caption: 'Base', url: 'https://x/3.jpg', created_at: '2026-12-07T15:00:00Z' },
  ];
  const docs = [
    { id: 'd1', job_number: '226436', job_name: 'US 60 Resurfacing', name: 'Plans.pdf', content_type: 'application/pdf', created_at: `${today()}T12:00:00Z`, url: 'https://x/plans.pdf', uploaded_by: 'office@x.com' },
    { id: 'd2', job_number: '226436', name: 'Notes.docx', content_type: 'application/msword', created_at: `${today()}T12:00:00Z`, url: 'https://x/n.docx' },
  ];

  it('groups photos by card and keeps only PDF documents', () => {
    const rows = photoDocRows(photos, docs, { from: '2000-01-01', to: '2999-01-01' });
    expect(rows.map((r) => r.kind)).toEqual(['pdf', 'photos', 'photos']);
    expect(rows.find((r) => r.card_id === 'c1').photos).toHaveLength(2);
    expect(photoDocRows(photos, docs, { types: ['photos'], foreman: 'ann' }).map((r) => r.card_id)).toEqual(['c2']);
  });

  it('shows UPLOAD FILES and the grid with thumbnails, newest first', async () => {
    files.photos = photos; files.docs = docs;
    const { container } = show('/files', <Files />);
    expect(screen.getByRole('button', { name: /UPLOAD FILES/ })).toBeTruthy();
    await screen.findByText('Plans.pdf');
    const heads = [...container.querySelectorAll('thead tr:not(.hj-filter-row) th')].map((t) => t.textContent.replace(/[⇅▲▼]/g, '').trim()).filter(Boolean);
    expect(heads).toEqual(['Date', 'Job Code', 'Job Description', 'Foreman', 'Photos', 'Notes']);
    expect(container.querySelectorAll('.pd-thumbs img')).toHaveLength(3);
    expect(screen.queryByText('Notes.docx')).toBeNull();
    const firstRow = container.querySelector('tbody tr');
    expect(firstRow.textContent).toContain('Plans.pdf');
  });

  it('FILE TYPE checkboxes in the filter panel narrow the grid; empty says what to do', async () => {
    files.photos = photos; files.docs = docs;
    const { container } = show('/files', <Files />);
    await screen.findByText('Plans.pdf');
    // P1-11: no summary line; the orange handle opens the panel.
    expect(screen.queryByRole('button', { name: /Change filters/ })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Photos & Docs' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open filters' }));
    const panel = container.querySelector('.hj-filter-panel');
    expect(within(panel).getByText('Tags')).toBeTruthy();
    expect(within(panel).getByText('Last 30 Days', { selector: 'option' }).selected).toBe(true);
    expect(within(panel).getByText('All active jobs')).toBeTruthy();
    expect(within(panel).getByText('Foremen')).toBeTruthy();
    fireEvent.click(within(panel).getByRole('checkbox', { name: 'PDF', hidden: true }));
    fireEvent.click(within(panel).getByRole('button', { name: /Apply/, hidden: true }));
    await waitFor(() => expect(screen.queryByText('Plans.pdf')).toBeNull());
    expect(container.querySelectorAll('.pd-thumbs img')).toHaveLength(3);

    files.photos = []; files.docs = [];
    fireEvent.click(screen.getByRole('button', { name: 'Open filters' }));
    fireEvent.click(within(panel).getByRole('checkbox', { name: 'Photos', hidden: true }));
    fireEvent.click(within(panel).getByRole('checkbox', { name: 'PDF', hidden: true }));
    fireEvent.click(within(panel).getByRole('button', { name: /Apply/, hidden: true }));
    expect(await screen.findByText('No photos or PDFs in this range. Change filters.')).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
describe('Daily Digest (HeavyJob layout)', () => {
  afterEach(() => { localStorage.clear(); sessionStorage.clear(); });
  const prodOn = (rows, fn) => async () => {
    const saved = data.v_production;
    data.v_production = rows;
    try { await fn(); } finally { data.v_production = saved; }
  };

  it('band has exactly Job / Foreman / Date and the orange gear tab, no buttons (A2)', async () => {
    show('/digest?d=2026-12-08&job=226436', <Digest />, '/digest');
    expect(screen.getByRole('heading', { name: 'Daily Digest' })).toBeTruthy();
    const band = screen.getByRole('group', { name: 'Digest filters' });
    expect(within(band).getAllByRole('button').map((b) => b.getAttribute('aria-label')))
      .toEqual(['Change job', 'Change foreman', 'Change start date', 'Cost Code Options']);
    expect(within(band).getByText('Dec 8, 2026')).toBeTruthy();
    expect(within(band).getByText('All Foremen')).toBeTruthy();
    await within(band).findByText('226436: US 60 Resurfacing');
    for (const b of ['PDF', 'Print', 'Email summary']) expect(within(band).queryByRole('button', { name: b })).toBeNull();
  });

  it('always lands on a job and remembers it (A3)', async () => {
    show('/digest?d=2026-12-08', <Digest />, '/digest');
    await waitFor(() => expect(where()).toContain('job=226436'));
    await waitFor(() => expect(localStorage.getItem('hj:last-job')).toBe('226436'));
  });

  it('opens on two day blocks with month / day / weekday and adds two per LOAD MORE (A12, B1)', async () => {
    const { container } = show('/digest?d=2026-12-08&job=226436', <Digest />, '/digest');
    await screen.findByText('Paved lane 1');
    const blocks = [...container.querySelectorAll('.dg-date')];
    expect(blocks).toHaveLength(2);
    expect(blocks[0].textContent).toBe('December8TUESDAY');
    expect(blocks[1].textContent).toBe('December7MONDAY');
    expect([...container.querySelectorAll('.dg-weather')[0].querySelectorAll('.dg-w-hour')].map((h) => h.textContent))
      .toEqual(['6 PM', '10 PM', '2 AM', '6 AM', '10 AM', '2 PM', '6 PM', '10 PM', '2 AM', '6 AM']);
    fireEvent.click(screen.getByRole('button', { name: /LOAD MORE ENTRIES/ }));
    await waitFor(() => expect(container.querySelectorAll('.dg-date')).toHaveLength(4));
    expect(within(container.querySelectorAll('.dg-day')[2]).getByText('No entries found.')).toBeTruthy();
  });

  it('weather strip shows Open-Meteo hourly icons and °F for the job\'s saved location (B3)', async () => {
    const { resetWeatherCache } = await import('../../lib/weather.js');
    resetWeatherCache();
    data.job_location = [{ job_number: '226436', kind: 'job', name: 'Site', latitude: 38.0406, longitude: -84.5037 }];
    const hours = (d) => Array.from({ length: 24 }, (_, h) => `${d}T${String(h).padStart(2, '0')}:00`);
    const f = vi.fn(async (url) => {
      const q = new URL(url).searchParams;
      const days = ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09'].filter((d) => d >= q.get('start_date') && d <= q.get('end_date'));
      const time = days.flatMap(hours);
      return { ok: true, status: 200, json: async () => ({ hourly: { time, temperature_2m: time.map(() => 31.4), weather_code: time.map(() => 0), precipitation: time.map(() => 0), wind_speed_10m: time.map(() => 1.2), is_day: time.map((t) => (Number(t.slice(11, 13)) >= 7 && Number(t.slice(11, 13)) < 18 ? 1 : 0)) } }) };
    });
    vi.stubGlobal('fetch', f);
    try {
      const { container } = show('/digest?d=2026-12-08&job=226436', <Digest />, '/digest');
      await waitFor(() => expect(container.querySelector('.dg-weather .dg-w-temp').textContent).toBe('31°'));
      const first = container.querySelector('.dg-weather');
      expect(first.getAttribute('aria-label')).toBe('Hourly weather');
      expect(first.querySelectorAll('.wx-sun').length).toBeGreaterThan(0);
      expect(first.querySelectorAll('.wx-moon').length).toBeGreaterThan(0);
      expect(screen.getAllByRole('link', { name: 'Weather data by Open-Meteo.com' }).length).toBeGreaterThan(0);
      expect(f).toHaveBeenCalledTimes(1);
      expect(f.mock.calls[0][0]).toContain('api.open-meteo.com/v1/forecast?latitude=38.0406&longitude=-84.5037');
      expect(f.mock.calls[0][0]).toContain('start_date=2026-12-06&end_date=2026-12-09');
    } finally { delete data.job_location; vi.unstubAllGlobals(); resetWeatherCache(); }
  });

  it('weather strip keeps the gray ? and calls nothing when the job has no saved coordinates (B3)', async () => {
    data.job_location = [{ job_number: '226436', kind: 'job', name: 'Site', latitude: null, longitude: null }];
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    try {
      const { container } = show('/digest?d=2026-12-08&job=226436', <Digest />, '/digest');
      await screen.findByText('Paved lane 1');
      await new Promise((r) => setTimeout(r, 20));
      expect(f).not.toHaveBeenCalled();
      expect(container.querySelectorAll('.dg-weather .wx-cloudq')).toHaveLength(20);
      expect(container.querySelector('.dg-w-credit')).toBeNull();
    } finally { delete data.job_location; vi.unstubAllGlobals(); }
  });

  it('shows one ribbon per foreman with diary, time card bar and View Daily Report (C1, C2, C8)', async () => {
    const { container } = show('/digest?d=2026-12-08&job=226436', <Digest />, '/digest');
    await screen.findByText('Paved lane 1');
    const day = within(container.querySelector('.dg-day'));
    expect(container.querySelector('.dg-ribbon').textContent).toBe('Tom Reed');
    expect(day.getByText('Time Card: Shift 1')).toBeTruthy();
    expect(day.getByText('Submitted')).toBeTruthy();
    expect(day.getByRole('link', { name: 'View' }).getAttribute('href')).toBe('/card/c1');
    expect(day.getByRole('link', { name: 'View Daily Report' }).getAttribute('href'))
      .toBe('/reports/daily-report?job=226436&from=2026-12-08&to=2026-12-08&foreman=Tom+Reed');
    expect(day.getByText('No Safety data available')).toBeTruthy();
    // No crew / sign-off meta line in the digest (C19).
    expect(container.querySelector('.dg-meta')).toBeNull();
  });

  it('cost code section shows the metrics box and notes (C9)', prodOn([
    { id: 'cc1', job_number: '226436', card_id: 'c1', code: '511300.01.410', description: 'CLEARING & GRUBBING', unit: 'ACR', quantity: 2, labor_hours: 10, equipment_hours: 19, work_date: '2026-12-08', internal_note: 'Cleared an stacked brush', inspector_note: 'Looks good' },
  ], async () => {
    const { container } = show('/digest?d=2026-12-08&job=226436', <Digest />, '/digest');
    await screen.findByText('Cost Code 511300.01.410: CLEARING & GRUBBING');
    const box = container.querySelector('.dg-metrics');
    expect([...box.querySelectorAll('small')].map((s) => s.textContent)).toEqual(['total cost', 'production quantity', 'labor hours', 'equipment hours']);
    expect(box.textContent).toContain('2.00 ACR');
    expect(box.textContent).toContain('10.0 hrs');
    expect(screen.getByText('Cleared an stacked brush')).toBeTruthy();
    expect(screen.getByText('INSPECTOR NOTE:')).toBeTruthy();
  }));

  it('Cost Code Options toggles a metric at once and keeps it (C11)', prodOn([
    { id: 'cc1', job_number: '226436', card_id: 'c1', code: '100', description: 'Surface', unit: 'TON', quantity: 5, labor_hours: 4, equipment_hours: 1, work_date: '2026-12-08' },
  ], async () => {
    const { container } = show('/digest?d=2026-12-08&job=226436', <Digest />, '/digest');
    await screen.findByText('Cost Code 100: Surface');
    fireEvent.click(screen.getByRole('button', { name: 'Cost Code Options' }));
    const panel = screen.getByRole('complementary', { name: 'Cost Code Options' });
    expect(within(panel).getByRole('button', { name: 'Supplies' }).disabled).toBe(true);
    fireEvent.click(within(panel).getByRole('button', { name: 'Labor Cost' }));
    expect(container.querySelector('.dg-m-labor_cost')).toBeTruthy();
    expect(JSON.parse(localStorage.getItem('hj:digest-cc-options'))).toContain('labor_cost');
  }));

  it('Previous / Next Job sit in the footer and hide at the ends (A11)', async () => {
    show('/digest?d=2026-12-08&job=229900', <Digest />, '/digest');
    await screen.findByText('Ann Cole');
    await waitFor(() => expect(screen.getByRole('button', { name: '← Previous Job' })).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Next Job →' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '← Previous Job' }));
    expect(where()).toContain('job=226436');
  });

  it('More ▾ holds Digest PDF, Print and Email summary (A13)', async () => {
    show('/digest?d=2026-12-08&job=226436', <Digest />, '/digest');
    await screen.findByText('Paved lane 1');
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    for (const m of ['Digest PDF', 'Print', 'Email summary']) expect(screen.getByRole('menuitem', { name: m })).toBeTruthy();
  });

  it('Select Job modal pages, sorts and picks with OK (A4)', async () => {
    show('/digest?d=2026-12-08&job=229900', <Digest />, '/digest');
    fireEvent.click(screen.getByRole('button', { name: 'Change job' }));
    const dlg = await screen.findByRole('dialog', { name: 'Select Job' });
    await within(dlg).findByText('US 60 Resurfacing');
    expect(within(dlg).getByText('Showing 1 to 1 of 1 entries')).toBeTruthy();
    expect(within(dlg).getByRole('button', { name: /OK/ }).disabled).toBe(true);
    fireEvent.click(within(dlg).getByText('US 60 Resurfacing'));
    fireEvent.click(within(dlg).getByRole('button', { name: /OK/ }));
    expect(where()).toContain('job=226436');
    expect(screen.queryByRole('dialog', { name: 'Select Job' })).toBeNull();
  });

  it('Foreman menu → Select Foreman filters Active vs All and sets ?foreman (A6, A7)', async () => {
    data.employee = [
      { id: 'e1', employee_no: '42980', first_name: 'Tom', last_name: 'Reed', active: true, is_foreman: true },
      { id: 'e2', employee_no: '6333', first_name: 'Old', last_name: 'Hand', active: false, is_foreman: true },
    ];
    try {
      show('/digest?d=2026-12-08&job=226436', <Digest />, '/digest');
      fireEvent.click(screen.getByRole('button', { name: 'Change foreman' }));
      expect(screen.getByRole('menuitem', { name: 'All Foremen' })).toBeTruthy();
      fireEvent.click(screen.getByRole('menuitem', { name: 'Select Foreman' }));
      const dlg = await screen.findByRole('dialog', { name: 'Select Foreman' });
      await within(dlg).findByText('Showing 1 to 1 of 1 entries');
      fireEvent.click(within(dlg).getByRole('radio', { name: 'All Foreman' }));
      expect(within(dlg).getByText('Showing 1 to 2 of 2 entries')).toBeTruthy();
      fireEvent.change(within(dlg).getByRole('searchbox', { name: 'Search' }), { target: { value: '429' } });
      fireEvent.doubleClick(within(dlg).getByText('Reed'));
      expect(where()).toContain('foreman=Tom+Reed');
    } finally { delete data.employee; }
  });

  it('start date calendar picks a day (A8)', async () => {
    show('/digest?d=2026-12-08&job=226436', <Digest />, '/digest');
    fireEvent.click(screen.getByRole('button', { name: 'Change start date' }));
    expect(screen.getByRole('button', { name: '2026-12-08' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: '2026-12-07' }));
    expect(where()).toContain('d=2026-12-07');
  });

  it('+ ADD DIARY on a card with a diary opens Edit Diary prefilled and saves the formatted text (D1-D7)', async () => {
    show('/digest?d=2026-12-08&job=226436&foreman=Tom%20Reed', <Digest />, '/digest');
    await screen.findByText('Paved lane 1');
    fireEvent.click(screen.getByRole('button', { name: /ADD DIARY/ }));
    const dlg = await screen.findByRole('dialog', { name: 'Edit Diary' });
    await waitFor(() => expect(within(dlg).getByRole('textbox', { name: 'Notes' }).value).toBe('Old note'));
    expect(within(dlg).getByText('8/7500 characters')).toBeTruthy();
    expect(within(dlg).getByText('No tags selected')).toBeTruthy();
    fireEvent.change(within(dlg).getByRole('textbox', { name: 'Working conditions' }), { target: { value: 'Sunny, 40F' } });
    expect(within(dlg).getByText('10/200 characters')).toBeTruthy();
    fireEvent.click(within(dlg).getByRole('button', { name: 'SUBMIT' }));
    await waitFor(() => expect(fake.db.calls.some((c) => c.table === 'time_card' && c.ops.some((o) => o[0] === 'update'))).toBe(true));
    const up = fake.db.calls.find((c) => c.table === 'time_card' && c.ops.some((o) => o[0] === 'update'));
    expect(up.ops.find((o) => o[0] === 'update')[1]).toEqual({ diary: 'Working conditions: Sunny, 40F\n\nOld note' });
  });

  it('Add Diary with no card for the foreman links to Start a card and keeps SUBMIT off (D3)', async () => {
    show('/digest?d=2026-12-08&job=226436&foreman=Nobody%20Here', <Digest />, '/digest');
    fireEvent.click(screen.getByRole('button', { name: /ADD DIARY/ }));
    const dlg = await screen.findByRole('dialog', { name: 'Add Diary' });
    await within(dlg).findByText(/No time card for this foreman, job and date yet/);
    expect(within(dlg).getByRole('link', { name: 'Start a card' }).getAttribute('href')).toContain('/new?job=226436');
    fireEvent.change(within(dlg).getByRole('textbox', { name: 'Notes' }), { target: { value: 'x' } });
    expect(within(dlg).getByRole('button', { name: 'SUBMIT' }).disabled).toBe(true);
  });
});

// ---------------------------------------------------------------------------
describe('Quantities (G1–G4)', () => {
  const prod = [
    { code: '100', description: 'Surface', unit: 'TON', work_date: '2026-12-04', quantity: 20 },
    { code: '100', description: 'Surface', unit: 'TON', work_date: '2026-12-07', quantity: 40 },
    { code: '200', description: 'Base', unit: 'TON', work_date: '2026-12-08', quantity: 25 },
  ];
  beforeEach(() => { data.v_production_saved ||= data.v_production; data.v_production = prod; });

  it('starts on Progress and Planning with the job filter bar', () => {
    show('/quantities', <Quantities />);
    expect(screen.getByRole('tab', { name: 'Progress and Planning' })).toBeTruthy();
    expect(screen.getByPlaceholderText('Select job')).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Cost codes' }).textContent).toContain('All Cost Codes');
    expect(screen.getByRole('button', { name: 'Apply Filter' }).disabled).toBe(true);
    expect(screen.getByText(/Select a job and Apply Filter/)).toBeTruthy();
  });

  it('starts on the last job opened and applies it (P0-09)', async () => {
    localStorage.setItem('hj:last-job', '226436');
    try {
      show('/quantities', <Quantities />);
      await waitFor(() => expect(where()).toContain('job=226436'));
      expect(screen.queryByText(/Select a job and Apply Filter/)).toBeNull();
    } finally { localStorage.removeItem('hj:last-job'); }
  });

  it('draws one line per budgeted cost code with weekend shading and series toggles', async () => {
    const { container } = show('/quantities?job=226436&from=2026-12-04&to=2026-12-08', <Quantities />);
    await waitFor(() => expect(container.querySelectorAll('polyline.qt-line')).toHaveLength(2));
    expect(screen.getByRole('combobox', { name: 'Show' }).value).toBe('percent');
    expect(screen.getByRole('checkbox', { name: 'Cumulative' }).checked).toBe(true);
    expect([...container.querySelectorAll('[data-weekend]')].map((r) => r.getAttribute('data-weekend'))).toEqual(['2026-12-05', '2026-12-06']);
    expect(screen.getByRole('button', { name: 'Earlier dates' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Deselect All' }));
    expect(container.querySelectorAll('polyline.qt-line')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Select All' }));
    expect(container.querySelectorAll('polyline.qt-line')).toHaveLength(2);
    // I3: each series label is one nowrap line; Select All / Deselect All share one row.
    const series = screen.getByLabelText('Series');
    expect(series.querySelectorAll('.qt-series-label').length).toBe(2);
    expect(series.querySelector('.qt-select-links').children).toHaveLength(2);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search series' }), { target: { value: 'base' } });
    expect(within(screen.getByLabelText('Series')).queryByText('100')).toBeNull();
  });

  it('Details tab shows the cost code grid with computed columns', async () => {
    const { container } = show('/quantities?job=226436', <Quantities />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Details' }));
    await screen.findByText('Surface');
    const heads = [...container.querySelectorAll('thead tr:not(.hj-filter-row) th')].map((t) => t.textContent.replace(/[⇅▲▼]/g, '').trim()).filter(Boolean);
    expect(heads).toEqual(['Cost Code', 'Description', 'Unit', 'Budgeted Quantity', 'To-Date Quantity', 'Remaining Quantity', '% Complete']);
    const first = container.querySelector('tbody tr').textContent;
    expect(first).toContain('100');
    expect(first).toContain('140');
    expect(first).toContain('30%');
    expect(screen.getByRole('button', { name: /Export to Excel/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Show\/Hide Columns/ })).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
describe('Export to Accounting mapping (I17)', () => {
  it('shows the template bar, tabs and grouped mapping table', async () => {
    show('/setup/export', <ExportAccounting />);
    expect((await screen.findByRole('combobox', { name: 'Accounting System Template' })).textContent).toContain('Viewpoint CS Accounting Template');
    expect(screen.getByText('Primary template')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Template Options/ })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Accounting Fields' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: 'Hours' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Select Fields/ })).toBeTruthy();
    const table = screen.getByRole('table', { name: 'Accounting Fields mapping' });
    const groups = [...table.querySelectorAll('.ea-group')].map((r) => r.textContent);
    expect(groups).toEqual(['Pay Classes', 'Labor', 'Fixed Values']);
    expect(within(table).getByText('Accounting Field')).toBeTruthy();
    expect(within(table).getByText('Description (required)')).toBeTruthy();
    expect(screen.getByText('Developer')).toBeTruthy(); // admins only
    expect(within(table).queryByText(/\(employee_no\)/)).toBeNull();
  });

  it('removing and adding fields saves the same payroll_format shape', async () => {
    show('/setup/export', <ExportAccounting />);
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Class' }));
    fireEvent.click(screen.getByRole('button', { name: /Select Fields/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Earn Code/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(fake.db.calls.some((c) => c.table === 'setting' && c.ops.some((o) => o[0] === 'upsert'))).toBe(true));
    const up = fake.db.calls.find((c) => c.table === 'setting' && c.ops.some((o) => o[0] === 'upsert')).ops.find((o) => o[0] === 'upsert')[1];
    expect(up.key).toBe('payroll_format');
    expect(up.value).toEqual({
      delimiter: ',', header: true, date_format: 'MM/DD/YYYY', extension: '.csv',
      columns: [
        { header: 'Employee', field: 'employee_no' }, { header: 'GL', field: 'accounting_code' },
        { header: 'Company', value: '1' }, { header: 'Hours', field: 'hours' }, { header: 'Earn Code', field: 'hour_code' },
      ],
    });
  });

  it('Hours tab maps the cost export layout, starting from the standard layout', async () => {
    show('/setup/export', <ExportAccounting />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Hours' }));
    const table = screen.getByRole('table', { name: 'Hours mapping' });
    const groups = [...table.querySelectorAll('.ea-group')].map((r) => r.textContent);
    expect(groups).toEqual(['Job', 'Cost Codes', 'Hours', 'Costs']);
    expect(within(table).getAllByText('Labor Hours').length).toBeGreaterThan(0);
  });

  it('fields read as plain text; # / Order columns and arrows only show under Edit order', async () => {
    show('/setup/export', <ExportAccounting />);
    const table = await screen.findByRole('table', { name: 'Accounting Fields mapping' });
    expect(within(table).queryByText('#')).toBeNull();
    expect(within(table).queryByText('Order')).toBeNull();
    expect(within(table).queryAllByRole('textbox')).toHaveLength(0);
    expect(within(table).queryByRole('button', { name: /earlier/ })).toBeNull();
    expect(within(table).getByRole('button', { name: 'Remove Class' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Edit order/ }));
    expect(within(table).getByText('#')).toBeTruthy();
    expect(within(table).getByText('Order')).toBeTruthy();
    expect(within(table).getAllByRole('button', { name: /earlier/ }).length).toBeGreaterThan(0);
    expect(within(table).getAllByRole('textbox').length).toBeGreaterThan(0);
  });
});
