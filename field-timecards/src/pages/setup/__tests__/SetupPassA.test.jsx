import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

// One mutable fake database; each test sets the tables it needs.
const data = {};
const BASE = () => ({
  employee: [
    { id: 'E1', employee_no: '1001', first_name: 'Tom', last_name: 'Reed', pay_class_id: 'pc1', active: true, source: 'manual' },
    { id: 'E0', employee_no: '00000', first_name: '', last_name: '', active: true, source: 'manual' },
    { id: 'E2', employee_no: '0999', first_name: 'Ann', last_name: 'Bell', pay_class_id: 'pc1', active: true, source: 'manual' },
  ],
  pay_class: [{ id: 'pc1', code: 'OP1', description: 'Operator', active: true }, { id: 'pc2', code: 'LAB', description: 'Laborer', active: true }],
  equipment: [{ id: 'q1', equipment_no: 'EX1', description: 'Excavator', category: 'Excavators', active: true, source: 'manual' }],
  setting: [{ key: 'pay_week_start', value: 1 }],
  v_jobs: [
    { job_number: '100100', job_name: 'Boonesboro Quarry', customer: 'KYTC', pm: 'Pat', superintendent: 'Sam', on_monday_report: true, completion_date: null },
    { job_number: '226436', job_name: 'US 60 Resurfacing', customer: 'Clark Co', on_monday_report: true, completion_date: '2020-01-01' },
  ],
  job_location: [{ id: 'L1', job_number: '100100', kind: 'job', name: 'Quarry', road_name: 'Boonesboro Rd', route_number: 'KY 418', city: 'Winchester', county: 'Clark', latitude: 37.9055, longitude: -84.2712, sort: 0 }],
  rate_set: [{ id: 'rs1', name: 'PRIVATE', active: true }],
  rate_set_job: [],
  tm_rate_sheet: [{ id: 's1', name: 'Standard T&M' }],
  tag: [{ id: 'tw', name: 'WKORDER: 1001', applies_to: 'job', active: true }, { id: 'tx', name: 'Other: x', applies_to: 'job', active: true }],
  job_tag: [{ tag_id: 'tw', job_number: '100100' }],
  cost_code_tag: [],
  cost_code: [{ id: 'c1', job_number: '100100', code: '1010', description: 'Mobilization', unit: 'LS', budget_qty: 1, budget_hours: 40, active: true, source: 'manual', created_at: '2026-02-01T12:00:00Z' }],
  filter_group: [
    { id: 'g1', name: 'County', applies_to: 'job', sort: 10 },
    { id: 'g2', name: 'PM', applies_to: 'job', sort: 20 },
    { id: 'g3', name: 'SUMMARYSORT1', applies_to: 'cost_code', sort: 10 },
  ],
  filter_group_item: [{ id: 'i1', group_id: 'g1', value: '100100', label: 'Madison' }],
});

vi.mock('../../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../../test/fakeDb.js');
  return { db: makeFakeDb(data), must: ({ data: d, error }) => { if (error) throw error; return d; }, friendly: (e) => String(e?.message || e), configured: true };
});
vi.mock('../../../lib/session.jsx', () => ({ useSession: () => ({ weekStart: 1, isOffice: true, isAdmin: true, profile: { email: 'a@x.com' }, reload() {} }) }));
vi.mock('../../../lib/capabilities.js', async (orig) => ({ ...(await orig()), useMyCapabilities: () => ({ loading: false, isOffice: true, isSafety: true, isAdmin: true }) }));

const { db } = await import('../../../lib/supabase.js');
const { default: Setup } = await import('../Setup.jsx');
const { setupPages } = await import('../../../lib/setupList.js');
const { tagsCsv } = await import('../../admin/Tags.jsx');
const { jobMaterialRows, parseTagCsv } = await import('../JobDetail.jsx');

function Where() {
  const l = useLocation();
  return <output data-testid="where">{l.pathname}{l.search}</output>;
}
const open = (path) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/setup" element={<Setup />} />
      <Route path="/setup/:slug" element={<Setup />} />
      <Route path="/setup/jobs/:job" element={<Setup />} />
    </Routes>
    <Where />
  </MemoryRouter>,
);
const heads = (table) => [...table.querySelectorAll('thead tr th')]
  .filter((t) => !t.closest('.hj-filter-row') && !t.closest('.hj-band-row'))
  .map((t) => t.textContent.replace(/[⇅▲▼]/g, '').trim()).filter(Boolean);
const callsTo = (table, op) => db.calls.filter((c) => c.table === table && (!op || c.ops.some(([o]) => o === op)));
const arg = (call, op) => call.ops.find(([o]) => o === op)?.[1];

beforeEach(() => {
  for (const k of Object.keys(data)) delete data[k];
  Object.assign(data, BASE());
  db.calls.length = 0;
  localStorage.clear();
});

describe('Setup shell (A5, A7–A10, A14)', () => {
  it('hides the page h1 visually except on Library Materials', () => {
    open('/setup/employees');
    expect(screen.getByRole('heading', { name: 'Employee List' }).className).toContain('sr-only');
  });

  it('Library Materials keeps its visible title', () => {
    open('/setup/materials');
    expect(screen.getByRole('heading', { name: 'Library Materials' }).className).not.toContain('sr-only');
  });

  it('Employee List: classic grid, gray key columns, sorted by Code, invalid row, inline Pay Class', async () => {
    const { container } = open('/setup/employees');
    await screen.findByText('Reed, Tom');
    expect(container.querySelector('.hj-setup-classic')).toBeTruthy();
    const codeTh = [...container.querySelectorAll('thead th')].find((t) => t.textContent.startsWith('Code'));
    expect(codeTh.getAttribute('aria-sort')).toBe('ascending');
    expect(codeTh.className).toContain('hj-key-col');
    const codes = [...container.querySelectorAll('tbody tr')].map((tr) => tr.querySelector('td.hj-key-col').textContent);
    expect(codes).toEqual(['00000', '0999', '1001']);
    expect(container.querySelector('tbody tr').className).toContain('invalid');
    const sel = screen.getByRole('combobox', { name: 'Pay Class for 1001' });
    expect(sel.value).toBe('pc1');
    fireEvent.change(sel, { target: { value: 'pc2' } });
    await waitFor(() => expect(callsTo('employee', 'update').length).toBe(1));
    const call = callsTo('employee', 'update')[0];
    expect(arg(call, 'update')).toEqual({ pay_class_id: 'pc2' });
    expect(call.ops.find(([o]) => o === 'eq')).toEqual(['eq', 'id', 'E1']);
  });

  it('Equipment Type is an inline select of the equipment types', async () => {
    open('/setup/equipment');
    const sel = await screen.findByRole('combobox', { name: 'Equipment Type for EX1' });
    expect([...sel.options].map((o) => o.textContent)).toEqual(['—', 'Excavators']);
  });

  it('Viewpoint rows keep their inline values locked', async () => {
    data.employee = [{ ...BASE().employee[0], source: 'viewpoint' }];
    open('/setup/employees');
    expect((await screen.findByRole('combobox', { name: 'Pay Class for 1001' })).disabled).toBe(true);
  });

  it('Pay Classes use the newer grid with Show [Active] above it', async () => {
    const { container } = open('/setup/pay-classes');
    await screen.findByText('Operator');
    expect(container.querySelector('.hj-show-row .hj-active-label')).toBeTruthy();
    expect(container.querySelector('.hj-grid-headbar')).toBeTruthy();
  });

  it('Preferences and Hour Codes use folder tabs', () => {
    open('/setup/preferences');
    expect(screen.getByRole('tablist', { name: 'Preferences' }).className).toContain('folder');
  });

  it('/setup lists Setup Filters and puts Allen Admin last, marked Allen-only', () => {
    const { container } = open('/setup');
    expect(screen.getByRole('link', { name: 'Setup Filters' }).getAttribute('href')).toBe('/setup/setup-filters');
    const last = [...container.querySelectorAll('.hj-index-group')].at(-1);
    expect(last.querySelector('h2').textContent).toBe('Allen Admin');
    expect(last.textContent).toContain('Allen-only');
    expect(within(last).getByRole('link', { name: 'Material Costs' })).toBeTruthy();
  });

  it('Material Costs still opens at its old address', () => {
    open('/setup/material-costs');
    expect(screen.getByRole('heading', { name: 'Material Costs' })).toBeTruthy();
  });
});

describe('every Setup page renders, with no AI text (A13, guardrail 4)', () => {
  const AI = [/\bAI\b/, /ask anything/i, /HCSS AI/];
  const paths = () => [...setupPages().map((p) => `/setup/${p.slug}`), '/setup', '/setup/jobs/100100'];
  it.each(paths())('%s', async (path) => {
    const { container } = open(path);
    await screen.findAllByRole('heading');
    await new Promise((r) => setTimeout(r, 250));
    expect(screen.getAllByRole('heading').length).toBeGreaterThan(0);
    for (const re of AI) expect(container.textContent).not.toMatch(re);
    expect(container.querySelector('iframe')).toBeNull();
  });
});

describe('Job List (B1, C4)', () => {
  it('Beta: HeavyJob columns and bands; Classic brings back the MMR columns', async () => {
    const { container } = open('/setup/jobs');
    await screen.findByText('Boonesboro Quarry');
    const table = container.querySelector('.hj-setup-grid table');
    expect(heads(table)).toEqual([
      'Code', 'Created Date', 'Description', 'Address 1', 'Address 2', 'City', 'State', 'Zip',
      'Equipment Rate Set', 'Employee Rate Set', 'Equipment T&M Rate Set', 'Employee T&M Rate Set', 'Accounting Code',
    ]);
    expect([...table.querySelectorAll('.hj-band-row th')].map((t) => t.textContent).filter(Boolean)).toEqual(['Address', 'Rate Set', 'Accounting']);
    expect(screen.getByRole('combobox', { name: 'Filter Employee Rate Set' })).toBeTruthy();
    await waitFor(() => expect(screen.getAllByText('Boonesboro Rd KY 418').length).toBe(1));
    expect(screen.getAllByText('Global rates').length).toBeGreaterThan(0);
    expect(container.querySelector('.hj-grid-headbar').textContent).toContain('Show/Hide Columns');
    fireEvent.click(screen.getByRole('switch', { name: 'Beta view' }));
    expect(heads(container.querySelector('.hj-setup-grid table'))).toEqual(['Job', 'Name', 'Customer', 'Superintendent', 'PM', 'Last Scheduled', 'Completion']);
    expect(localStorage.getItem('taccon.setup.jobList.view')).toBe('classic');
  });

  it('the magnifier opens the job', async () => {
    open('/setup/jobs');
    await screen.findByText('Boonesboro Quarry');
    fireEvent.click(screen.getAllByRole('button', { name: 'Details' })[0]);
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/setup/jobs/100100'));
  });

  it('SETUP FILTERS picks jobs by a filter value', async () => {
    const { container } = open('/setup/jobs');
    await screen.findByText('US 60 Resurfacing');
    const strip = container.querySelector('.hj-setup-strip');
    fireEvent.click(await within(strip).findByRole('button', { name: /SETUP FILTERS/ }));
    fireEvent.click(await screen.findByRole('radio', { name: /Madison/ }));
    await waitFor(() => expect(screen.queryByText('US 60 Resurfacing')).toBeNull());
    expect(screen.getByText('Boonesboro Quarry')).toBeTruthy();
  });

  it('hides SETUP FILTERS when the filter tables are refused', async () => {
    data.filter_group = new Error('permission denied for table filter_group');
    const { container } = open('/setup/jobs');
    await screen.findByText('Boonesboro Quarry');
    await new Promise((r) => setTimeout(r, 50));
    expect([...container.querySelectorAll('.hj-strip-label')].map((l) => l.textContent)).toEqual(['JOB STATUS', 'JOB TAGS']);
  });
});

describe('Job detail (B2–B7)', () => {
  it('title, eight tabs in order, Open in Maps link, no embedded map', async () => {
    const { container } = open('/setup/jobs/100100');
    expect(await screen.findByRole('heading', { name: '100100: Boonesboro Quarry' })).toBeTruthy();
    const tabs = screen.getByRole('tablist', { name: 'Job' });
    expect(tabs.className).toContain('folder');
    expect(within(tabs).getAllByRole('tab').map((t) => t.textContent)).toEqual([
      'Main', 'Cost Codes', 'Materials and Subs', 'Transaction Tags', 'Notes & Safety', 'Locations', 'Budgeted Crew', 'KYTC Bid Items & Specs',
    ]);
    const link = await screen.findByRole('link', { name: /Open in Maps/ });
    expect(link.getAttribute('href')).toBe('https://www.google.com/maps?q=37.9055,-84.2712');
    expect(container.textContent).toContain('Lat: 37.9055 | Long: -84.2712');
    expect(container.textContent).toContain('Boonesboro Rd KY 418, Winchester, Clark County');
    expect(screen.getByText('Active')).toBeTruthy();
    expect(container.querySelector('iframe')).toBeNull();
  });

  it('Main: Labor saves a rate_set_job row from today; Premium Factor saves job_setup', async () => {
    open('/setup/jobs/100100');
    const labor = await screen.findByRole('combobox', { name: 'Labor rate set' });
    expect([...labor.options].map((o) => o.textContent)).toEqual(['Global rates', 'PRIVATE']);
    expect(screen.getByRole('combobox', { name: 'T&M Markup Template' }).options[0].textContent).toBe('Select an option…');
    expect(screen.getByRole('textbox', { name: 'Premium Factor' }).value).toBe('1');
    expect(screen.getByRole('button', { name: 'Save' }).disabled).toBe(true);
    fireEvent.change(labor, { target: { value: 'rs1' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Premium Factor' }), { target: { value: '1.15' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(callsTo('rate_set_job', 'upsert').length).toBe(1));
    const row = arg(callsTo('rate_set_job', 'upsert')[0], 'upsert');
    expect(row).toMatchObject({ job_number: '100100', rate_set_id: 'rs1' });
    expect(row.effective_from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // Database Pass: one field.job_setup row per job (not the shared setting).
    await waitFor(() => expect(callsTo('job_setup', 'upsert').length).toBe(1));
    const saved = arg(callsTo('job_setup', 'upsert')[0], 'upsert');
    expect(saved).toEqual([expect.objectContaining({ job_number: '100100', premium_factor: 1.15, updated_by: 'a@x.com' })]);
    expect(callsTo('setting', 'upsert')).toHaveLength(0);
  });

  it('Main: a refused job_setup write is kept on this computer', async () => {
    data.job_setup = (ops) => (ops.some(([o]) => o === 'upsert') ? new Error('new row violates row-level security policy for table "job_setup"') : []);
    open('/setup/jobs/100100');
    fireEvent.change(await screen.findByRole('textbox', { name: 'Estimate Code' }), { target: { value: 'EST-9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved on this computer only')).toBeTruthy();
    expect(JSON.parse(localStorage.getItem('taccon.setup.job.100100')).heavybid_code).toBe('EST-9');
  });

  it('Main: job tag chips write job_tag', async () => {
    open('/setup/jobs/100100');
    const chip = await screen.findByRole('button', { name: 'Other: x' });
    expect(screen.getByRole('button', { name: 'WKORDER: 1001' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(chip);
    await waitFor(() => expect(callsTo('job_tag', 'upsert').length).toBe(1));
    expect(arg(callsTo('job_tag', 'upsert')[0], 'upsert')).toEqual({ job_number: '100100', tag_id: 'tx' });
  });

  it('Cost Codes: reads this job, HeavyJob columns, Add prefills the job', async () => {
    const { container } = open('/setup/jobs/100100?tab=cost-codes');
    await screen.findByText('Mobilization');
    expect(db.calls.some((c) => c.table === 'cost_code' && c.ops.some(([o, k, v]) => o === 'eq' && k === 'job_number' && v === '100100') && c.ops.some(([o, k]) => o === 'select' && k === '*'))).toBe(true);
    expect(heads(container.querySelector('.hj-setup-grid table'))).toEqual([
      'Code', 'Description', 'Quantity', 'Unit', 'Mobile', 'Status', 'Start Date', 'End Date', 'Duration', 'Labor Hours', 'Labor Cost', 'Equipment Hours',
    ]);
    expect(screen.getByText('1.000')).toBeTruthy();
    expect(screen.getByText('Show')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Import Cost Codes/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Add Cost Code/ }));
    const dlg = screen.getByRole('dialog');
    expect(within(dlg).getByRole('textbox', { name: /^Job/ }).value).toBe('100100');
  });

  it('Materials and Subs: No data, then a used material with its cost type', async () => {
    data.v_material_detail = [];
    data.v_sub_detail = [];
    const first = open('/setup/jobs/100100?tab=materials');
    expect(await screen.findByText('No data')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Purchase Orders/ }).getAttribute('href')).toBe('/live/po?job=100100');
    expect(screen.getByRole('button', { name: /Import Materials/ })).toBeTruthy();
    first.unmount();
    expect(jobMaterialRows(
      [{ material_code: 'ASP-1', item: 'Surface', unit: 'ton' }], [{ subcontractor: 'Striping Co', description: 'Lines' }],
      [{ id: 'm1', code: 'ASP-1', description: 'Surface asphalt', cost_type: 'Material', unit: 'ton' }],
      [{ material_id: 'm1', unit_cost: 50, effective_from: '2026-01-01' }, { material_id: 'm1', unit_cost: 55, effective_from: '2026-06-01' }],
    )).toEqual([
      expect.objectContaining({ code: 'ASP-1', description: 'Surface asphalt', cost_type: 'Material', unit_cost: 55 }),
      expect.objectContaining({ code: 'Striping Co', cost_type: 'Subcontract' }),
    ]);
    data.v_material_detail = [{ material_code: 'ASP-1', item: 'Surface', cost_type: 'Material', unit: 'ton' }];
    data.material = [{ id: 'm1', code: 'ASP-1', description: 'Surface asphalt', cost_type: 'Material', unit: 'ton' }];
    open('/setup/jobs/100100?tab=materials');
    expect(await screen.findByText('ASP-1')).toBeTruthy();
    expect(screen.getByText('Material')).toBeTruthy();
  });

  it('Transaction Tags: this job\'s groups; Download All has only its tags', async () => {
    const { container } = open('/setup/jobs/100100?tab=tags');
    expect(await screen.findByRole('button', { name: /^WKORDER/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^OTHER/ })).toBeNull();
    expect(container.textContent).toContain('If you need tags specific to this job, set them up below.');
    expect(screen.getByRole('link', { name: 'Transaction Tags' }).getAttribute('href')).toBe('/setup/tags');
    expect(screen.getByRole('button', { name: /IMPORT TAGS/ })).toBeTruthy();
    data.job_tag = [{ tag_id: 'tw', job_number: '100100' }, { tag_id: 'tx', job_number: '200200' }];
    const rows = await tagsCsv(data.tag, '100100');
    expect(rows.map((r) => r.name)).toEqual(['WKORDER: 1001']);
    expect(rows[0].jobs).toBe('100100');
    expect(parseTagCsv('group,tag\nWKORDER,1002\n,Loose\n')).toEqual([{ group: 'WKORDER', tag: '1002' }, { group: '', tag: 'Loose' }]);
  });

  it('✎ Edit saves the job location', async () => {
    open('/setup/jobs/100100');
    await screen.findByRole('link', { name: /Open in Maps/ });
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const dlg = screen.getByRole('dialog', { name: 'Edit 100100 location' });
    fireEvent.change(within(dlg).getByRole('textbox', { name: 'City' }), { target: { value: 'Winchester KY' } });
    fireEvent.click(within(dlg).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(callsTo('job_location', 'update').length).toBe(1));
    const call = callsTo('job_location', 'update')[0];
    expect(arg(call, 'update')).toMatchObject({ job_number: '100100', kind: 'job', city: 'Winchester KY', latitude: 37.9055 });
    expect(call.ops.find(([o]) => o === 'eq')).toEqual(['eq', 'id', 'L1']);
  });
});

describe('Setup Filters (C1–C3)', () => {
  it('Jobs, Cost Code and Pay Item tabs list their groups with Edit and Delete', async () => {
    open('/setup/setup-filters');
    const tabs = screen.getByRole('tablist', { name: 'Setup filter type' });
    expect(within(tabs).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Jobs', 'Cost Code', 'Pay Item']);
    expect(await screen.findByRole('button', { name: /^County/ })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Edit / }).map((b) => b.getAttribute('aria-label'))).toEqual(['Edit County', 'Edit PM']);
    expect(screen.getAllByRole('button', { name: /^Delete / })).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: /^County/ }));
    expect(screen.getByRole('rowheader', { name: 'Madison' })).toBeTruthy();
    expect(screen.getByText('100100')).toBeTruthy();
    fireEvent.click(within(tabs).getByRole('tab', { name: 'Cost Code' }));
    expect(await screen.findByRole('button', { name: /^SUMMARYSORT1/ })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Edit / })).toHaveLength(1);
    fireEvent.click(within(tabs).getByRole('tab', { name: 'Pay Item' }));
    expect(await screen.findByRole('button', { name: 'Add Group' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Edit / })).toBeNull();
  });

  it('+ Add Group inserts a group for the open tab', async () => {
    open('/setup/setup-filters?tab=cost_code');
    fireEvent.click(await screen.findByRole('button', { name: 'Add Group' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Group name' }), { target: { value: 'Phase' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(callsTo('filter_group', 'insert').length).toBe(1));
    expect(arg(callsTo('filter_group', 'insert')[0], 'insert')).toMatchObject({ name: 'Phase', applies_to: 'cost_code' });
  });

  it('Delete asks first, then deletes the group', async () => {
    const ok = vi.spyOn(window, 'confirm').mockReturnValue(true);
    open('/setup/setup-filters');
    fireEvent.click(await screen.findByRole('button', { name: 'Delete PM' }));
    await waitFor(() => expect(callsTo('filter_group', 'delete').length).toBe(1));
    expect(callsTo('filter_group', 'delete')[0].ops.find(([o]) => o === 'eq')).toEqual(['eq', 'id', 'g2']);
    ok.mockRestore();
  });

  it('Edit saves the name and the job values', async () => {
    open('/setup/setup-filters');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit County' }));
    const dlg = screen.getByRole('dialog', { name: 'Edit County' });
    expect(within(dlg).getByRole('textbox', { name: 'Value 1' }).value).toBe('Madison');
    fireEvent.change(within(dlg).getByRole('textbox', { name: 'Value 1' }), { target: { value: 'Clark' } });
    fireEvent.click(within(dlg).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(callsTo('filter_group_item', 'upsert').length).toBe(1));
    expect(arg(callsTo('filter_group_item', 'upsert')[0], 'upsert')).toEqual([{ group_id: 'g1', value: '100100', label: 'Clark', sort: 0 }]);
  });

  it('creates PM and Superintendent groups from the Monday Morning Report on click (C3)', async () => {
    data.filter_group = [{ id: 'g1', name: 'County', applies_to: 'job', sort: 10 }];
    open('/setup/setup-filters');
    fireEvent.click(await screen.findByRole('button', { name: /Create PM and Superintendent groups/ }));
    await waitFor(() => expect(callsTo('filter_group', 'insert').length).toBe(1));
    expect(arg(callsTo('filter_group', 'insert')[0], 'insert').map((g) => g.name)).toEqual(['PM', 'Superintendent']);
  });

  it('says so when the filter tables are refused', async () => {
    data.filter_group = new Error('relation does not exist');
    open('/setup/setup-filters');
    expect(await screen.findByText('Setup filters are not available in this database.')).toBeTruthy();
  });

  it('Pay Item groups save to a setting', async () => {
    open('/setup/setup-filters?tab=pay_item');
    fireEvent.click(await screen.findByRole('button', { name: 'Add Group' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Group name' }), { target: { value: 'Bid Items' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(callsTo('setting', 'upsert').length).toBe(1));
    expect(arg(callsTo('setting', 'upsert')[0], 'upsert')).toEqual([{ key: 'pay_item_filter_groups', value: [{ name: 'Bid Items', values: [] }] }]);
  });
});
