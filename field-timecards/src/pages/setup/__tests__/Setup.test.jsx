import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

const data = {
  employee: [
    { id: 'E1', employee_no: '1001', first_name: 'Tom', last_name: 'Reed', pay_class_id: 'pc1', email: 't@x.com', phone: '555', is_foreman: true, active: true, source: 'viewpoint', external_id: 'VP-1001' },
  ],
  pay_class: [{ id: 'pc1', code: 'OP1', description: 'Operator', accounting_code: '6100', active: true, source: 'manual' }],
  department: [],
  workers_comp: [{ id: 'w1', code: '5506', description: 'Street paving', rate_per_100: 4.25, active: true, source: 'manual' }],
  vendor: [{ id: 'v1', vendor_no: 'V1', name: 'Hinkle Contracting', active: true, source: 'manual' }],
  material: [
    { id: 'm1', code: 'ASP-1', description: 'Surface asphalt', cost_type: 'Material', unit: 'ton', active: true, source: 'manual' },
    { id: 'm2', code: 'AGG-57', description: '#57 stone', cost_type: 'Material', unit: 'ton', active: false, source: 'manual' },
  ],
  setting: [{ key: 'pay_week_start', value: 1 }, { key: 'require_signoff', value: true }, { key: 'clear_approval_on_edit', value: true }],
  signoff_question: [{ id: 'q1', prompt: 'Were you injured today?', sort: 10, active: true }],
  tag: [
    { id: 't1', name: 'Paving: Night work', applies_to: 'cost_code', active: true },
    { id: 't2', name: 'District 7', applies_to: 'job', active: true },
    { id: 't3', name: 'Paving: Overlay', applies_to: 'any', active: true },
  ],
  hour_code: [
    { id: 'h1', code: 'H', description: 'Holiday', paid: true, sort: 10, active: true, affects_labor_cost: false, affects_total_hours: true, affects_approvals: true, affects_overtime: false, affects_productivity: false, applies_to_equipment: false },
    { id: 'h2', code: 'W', description: 'Weather', paid: false, sort: 20, active: true, affects_labor_cost: false, affects_total_hours: false, affects_approvals: true, affects_overtime: false, affects_productivity: false, applies_to_equipment: true },
  ],
  v_jobs: [{ job_number: '226436', job_name: 'US 60 Resurfacing', customer: 'KYTC', on_monday_report: true, in_ils: true }],
};

vi.mock('../../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../../test/fakeDb.js');
  return { db: makeFakeDb(data), must: ({ data: d, error }) => { if (error) throw error; return d; }, friendly: (e) => String(e?.message || e), configured: true };
});
vi.mock('../../../lib/session.jsx', () => ({ useSession: () => ({ weekStart: 1, isOffice: true, isAdmin: true, reload() {} }) }));

const { db: fakeDbRef } = await import('../../../lib/supabase.js');
const fake = () => fakeDbRef;
const { default: Setup, PREF_TABS } = await import('../Setup.jsx');
const { default: Admin, TABLES, RATE_TABLES, gridColumns, prefDraft, prefChanges, prefIsLive, jobTagsText } = await import('../../Admin.jsx');
const { tagGroup, tagLabel, groupTags, groupLabel } = await import('../../admin/Tags.jsx');

function Where() {
  const l = useLocation();
  return <output data-testid="where">{l.pathname}{l.search}</output>;
}
const open = (path) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/setup" element={<Setup />} />
      <Route path="/setup/:slug" element={<Setup />} />
      <Route path="/admin/*" element={<Admin />} />
    </Routes>
    <Where />
  </MemoryRouter>,
);
const heads = (el) => [...el.querySelectorAll('thead tr:last-of-type th, thead tr th')]
  .filter((t) => !t.closest('.hj-filter-row') && !t.closest('.hj-band-row'))
  .map((t) => t.textContent.replace(/[⇅▲▼]/g, '').trim()).filter(Boolean);

describe('setup columns (I6, I9, I11, I12, I14, I10)', () => {
  const vis = (cfg) => gridColumns(cfg).filter((c) => !c.hidden).map((c) => c.label);
  const hid = (cfg) => gridColumns(cfg).filter((c) => c.hidden).map((c) => c.label);

  it('Employee List: HeavyJob columns first, the rest under Choose Columns', () => {
    expect(vis(TABLES.employee)).toEqual(['Code', 'Full Name', 'First Name', 'Last Name', 'Pay Class', 'Accounting Code']);
    expect(hid(TABLES.employee)).toEqual(expect.arrayContaining(['Email', 'Phone', 'Foreman', 'Source']));
    const full = gridColumns(TABLES.employee).find((c) => c.key === 'full_name');
    expect(full.get(data.employee[0])).toBe('Reed, Tom');
    // D1: Accounting Code is the Viewpoint id, else the employee number without leading zeros.
    const acct = gridColumns(TABLES.employee).find((c) => c.key === 'accounting_code');
    expect(acct.get(data.employee[0])).toBe('VP-1001');
    expect(acct.get({ employee_no: '07280' })).toBe('7280');
    // D11: Department stays in the chooser.
    expect(hid(TABLES.employee)).toContain('Department');
  });

  it('Pay Classes: Code, Description, then Accounting Code and Union Code under an Accounting band (D8)', () => {
    const cols = gridColumns(TABLES.pay_class, { $s: { pay_class_union: { OP1: 'L-181' } } });
    expect(vis(TABLES.pay_class)).toEqual(['Code', 'Description', 'Accounting Code', 'Union Code']);
    expect(cols.filter((c) => c.band === 'Accounting').map((c) => c.label)).toEqual(['Accounting Code', 'Union Code']);
    expect(cols.find((c) => c.key === 'union_code').get(data.pay_class[0])).toBe('L-181');
    expect(hid(TABLES.pay_class)).toContain('Workers comp class');
  });

  it("Workers' Comp shows a percent and Base Wages", () => {
    const cols = gridColumns(RATE_TABLES.workers_comp);
    expect(vis(RATE_TABLES.workers_comp)).toEqual(['Code', 'Description', 'Method of Calculation', 'Rate']);
    expect(cols.find((c) => c.key === 'rate_per_100').get(data.workers_comp[0])).toBe('4.25 %');
    expect(cols.find((c) => c.key === 'method').get({})).toBe('Base Wages');
  });

  it('Equipment List renames Category to Equipment Type', () => {
    expect(vis(TABLES.equipment)).toEqual(['Code', 'Description', 'Equipment Type', 'Rental', 'Accounting Code']);
    expect(hid(TABLES.equipment)).toEqual(expect.arrayContaining(['Default operator', 'Active', 'Source']));
  });

  it('Vendor List is blank where there is no data, else reads vendor_extras (F1)', () => {
    const cols = gridColumns(TABLES.vendor);
    expect(vis(TABLES.vendor)).toEqual(['Name', 'Description', 'Address', 'Phone']);
    expect(cols.find((c) => c.key === 'address').get(data.vendor[0])).toBe('');
    const withExtras = gridColumns(TABLES.vendor, { $s: { vendor_extras: { V1: { address: '1 Main St', phone: '555-0100' } } } });
    expect(withExtras.find((c) => c.key === 'address').get(data.vendor[0])).toBe('1 Main St');
    expect(withExtras.find((c) => c.key === 'phone').get(data.vendor[0])).toBe('555-0100');
    expect(TABLES.vendor.pageSize).toBe(10);
  });

  it('Cost Adjustments read as Code / Description / Type / Assigned Cost Code', () => {
    const cols = gridColumns(RATE_TABLES.cost_adjustment);
    expect(vis(RATE_TABLES.cost_adjustment)).toEqual(['Code', 'Description', 'Type', 'Assigned Cost Code']);
    expect(cols.find((c) => c.key === 'description').get({ method: 'percent', amount: 7.65, applies_to: 'labor' })).toBe('7.65% of labor cost');
    // D9: Type is Dollar (per hour) or Percent; Applies to moves to the chooser.
    expect(cols.find((c) => c.key === 'type').get({ method: 'per_hour', applies_to: 'equipment' })).toBe('Dollar');
    expect(cols.find((c) => c.key === 'type').get({ method: 'percent', applies_to: 'labor' })).toBe('Percent');
    expect(hid(RATE_TABLES.cost_adjustment)).toContain('Applies to');
    const meta = gridColumns(RATE_TABLES.cost_adjustment, { $s: { cost_adjustment_meta: { SUBSISTENCE: { description: 'Subsistence', cost_code: '9100' } } } });
    expect(meta.find((c) => c.key === 'description').get({ name: 'SUBSISTENCE', method: 'per_hour', amount: 5, applies_to: 'labor' })).toBe('Subsistence');
    expect(meta.find((c) => c.key === 'assigned_cost_code').get({ name: 'SUBSISTENCE' })).toBe('9100');
  });
});

describe('Transaction Tags groups (I5)', () => {
  it('groups by the name prefix, otherwise by what the tag is used on', () => {
    expect(tagGroup(data.tag[0])).toBe('Paving');
    expect(tagLabel(data.tag[0])).toBe('Night work');
    expect(tagGroup(data.tag[1])).toBe('Job Tags');
    // C6: named groups first, then the ungrouped bars.
    expect(groupTags(data.tag).map(([g, l]) => [g, l.length])).toEqual([['Paving', 2], ['Job Tags', 1]]);
    expect(groupTags([{ id: 'a', name: 'General thing', applies_to: 'any' }, { id: 'b', name: 'Z: z', applies_to: 'job' }, { id: 'c', name: 'Cc', applies_to: 'cost_code' }, { id: 'd', name: 'Jj', applies_to: 'job' }])
      .map(([g]) => g)).toEqual(['Z', 'Job Tags', 'Cost Code Tags', 'Job and Cost Code Tags']);
    expect(groupLabel('Job and Cost Code Tags')).toBe('GENERAL');
    expect(groupLabel('Paving')).toBe('PAVING');
  });

  it('HeavyJob look: intro, Download All, + Add Group first, Edit links, no Delete on bars (C5)', async () => {
    const { container } = open('/setup/tags');
    expect(screen.getByRole('heading', { name: 'Transaction Tags' })).toBeTruthy();
    expect(screen.getByText(/Tag your transactions to easily find what you need later \(in reports, accounting exports, etc\.\)\. To get started, set up your transaction tags below\./)).toBeTruthy();
    expect(screen.getByRole('button', { name: /DOWNLOAD ALL/ })).toBeTruthy();
    const bar = await screen.findByRole('button', { name: /^PAVING/ });
    const bars = container.querySelector('.hj-group-bars');
    expect(bars.firstElementChild.textContent).toBe('Add Group');
    expect([...bars.querySelectorAll('.hj-group-name')].map((n) => n.textContent)).toEqual(['PAVING', 'JOB TAGS']);
    expect(screen.getAllByRole('button', { name: /^Edit / })).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /^Delete / })).toBeNull();
    expect(screen.queryByRole('textbox', { name: /New tag/ })).toBeNull();
    expect(bar.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(bar);
    expect(bar.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Night work')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add Group' }));
    expect(screen.getByRole('textbox', { name: /New tag/ })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Group name' })).toBeTruthy();
  });

  it('Edit opens the group editor with its tags (C5)', async () => {
    open('/setup/tags');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit PAVING' }));
    const dlg = screen.getByRole('dialog', { name: 'Edit PAVING' });
    expect(within(dlg).getByRole('textbox', { name: 'Group name' }).value).toBe('Paving');
    expect(within(dlg).getByRole('button', { name: 'Overlay' })).toBeTruthy();
    fireEvent.click(within(dlg).getByRole('button', { name: 'Night work' }));
    expect(within(dlg).getByRole('heading', { name: 'Paving: Night work' })).toBeTruthy();
  });
});

describe('Setup routes', () => {
  it('lists every page on /setup', () => {
    open('/setup');
    expect(screen.getByRole('link', { name: 'Library Materials' }).getAttribute('href')).toBe('/setup/materials');
    expect(screen.getByRole('link', { name: 'List Sync' }).getAttribute('href')).toBe('/setup/list-sync');
  });

  it('sends old /admin?tab= links to the new route', async () => {
    open('/admin?tab=employee');
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/setup/employees'));
  });

  it('has no horizontal tab bar on a Setup page', async () => {
    const { container } = open('/setup/employees');
    expect(screen.getByRole('heading', { name: 'Employee List' })).toBeTruthy();
    expect(container.querySelector('.setup-tabs')).toBeNull();
    await screen.findByText('Reed, Tom');
    expect(screen.getByRole('button', { name: /Choose Columns/ })).toBeTruthy();
    const grid = container.querySelector('.hj-setup-grid table');
    expect(heads(grid)).toEqual(['Code', 'Full Name', 'First Name', 'Last Name', 'Pay Class', 'Accounting Code']);
  });

  it('Job List has the JOB STATUS and JOB TAGS strip and no Add Job', async () => {
    const { container } = open('/setup/jobs');
    const strip = container.querySelector('.hj-setup-strip');
    await waitFor(() => expect([...strip.querySelectorAll('.hj-strip-label')].map((l) => l.textContent)).toEqual(['JOB STATUS', 'JOB TAGS', 'SETUP FILTERS']));
    expect(within(strip).getByRole('combobox', { name: 'Job status' }).value).toBe('active');
    expect(within(strip).getByText('Click to select')).toBeTruthy();
    expect(screen.getByRole('searchbox', { name: 'Search jobs' })).toBeTruthy();
    fireEvent.click(within(strip).getByRole('button', { name: /JOB TAGS/ }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'District 7' }));
    expect(within(strip).getByRole('button', { name: /JOB TAGS/ }).textContent).toContain('District 7');
    expect(screen.queryByRole('button', { name: /Add Job/ })).toBeNull();
    await screen.findByText('US 60 Resurfacing');
  });

  it('Library Materials: big title, Add / Export, search, checkboxes', async () => {
    const { container } = open('/setup/materials');
    expect(screen.getByRole('heading', { name: 'Library Materials' }).className).toContain('hj-page-title');
    expect(screen.getByRole('button', { name: /ADD MATERIAL/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /EXPORT TO EXCEL/ }).className).toContain('hj-text-btn');
    expect(screen.queryByRole('button', { name: /^Import Materials/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'More material actions' })).toBeTruthy();
    expect([...container.querySelectorAll('.hj-setup-strip .hj-strip-label')].map((l) => l.textContent)).toEqual(['SEARCH', 'FILTERS']);
    expect(screen.getByRole('textbox', { name: 'Search materials' }).placeholder).toBe('Search potential library materials...');
    await screen.findByText('Surface asphalt');
    expect(screen.queryByText('#57 stone')).toBeNull();
    expect(heads(container.querySelector('.hj-setup-grid table'))).toEqual(['CODE', 'DESCRIPTION', 'COST TYPE', 'HEAVYBID CODE']);
    // Sorted by code: AGG-57 (hidden, inactive) then ASP-1.
    fireEvent.click(screen.getByLabelText('Select ASP-1'));
    expect(screen.getByText('1 selected')).toBeTruthy();
    const filters = screen.getByRole('button', { name: /FILTERS/ });
    expect(filters.textContent).toContain('No filters applied');
    fireEvent.click(filters);
    fireEvent.change(screen.getByRole('combobox', { name: 'Material filters' }), { target: { value: 'all' } });
    expect(filters.textContent).toContain('All');
    expect(filters.textContent).not.toContain('No filters applied');
    expect(screen.getByText('#57 stone')).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search materials' }), { target: { value: '57' } });
    expect(screen.queryByText('Surface asphalt')).toBeNull();
  });

  it('Non-Work Hour Codes: Employees tab is the "The hour code affects:" matrix (G1)', async () => {
    const { container } = open('/setup/hour-codes');
    const tabs = screen.getByRole('tablist', { name: 'Hour code type' });
    expect(within(tabs).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Employees', 'Equipment']);
    const table = await screen.findByRole('table', { name: 'Employee hour codes' });
    await within(table).findByText('Holiday');
    expect(table.querySelector('.hj-band').textContent).toBe('The hour code affects:');
    expect(heads(table)).toEqual(['Code', 'Description', 'Labor Cost', 'Total Hours', 'Time Card Approvals', 'Overtime Calculation', 'Productivity Hours', 'Edit']);
    expect(within(table).getAllByLabelText('Total Hours: yes')).toHaveLength(1); // H counts, W does not
    expect(screen.getByRole('button', { name: /Add Hour Code/ })).toBeTruthy();
    expect(container.querySelector('.hj-dt-info').textContent).toBe('Showing 1 to 2 of 2 entries');
    expect(screen.queryByText(/same non-work hour codes/)).toBeNull();
    fireEvent.click(within(table).getByRole('button', { name: 'Edit H' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Overtime Calculation' }));
    expect(within(dialog).getByText('Allen')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(fake().calls.some((c) => c.table === 'hour_code' && c.ops.some((o) => o[0] === 'update'))).toBe(true));
    const up = fake().calls.find((c) => c.table === 'hour_code' && c.ops.some((o) => o[0] === 'update')).ops.find((o) => o[0] === 'update')[1];
    expect(up).toMatchObject({ code: 'H', affects_overtime: true, affects_total_hours: true, paid: true });
  });

  it('Rates pages sit on their own routes: Employee Rates lists labor rate sets (D2)', async () => {
    const { container } = open('/setup/employee-rates');
    expect(screen.getByRole('heading', { name: 'Employee Rates' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Add Labor Rate Set/ })).toBeTruthy();
    await screen.findByText('All jobs without a rate set');
    expect(heads(container.querySelector('.hj-setup-grid table'))).toEqual(['Code', 'Description', 'Jobs']);
    expect(container.querySelector('.hj-setup-grid tbody tr td').textContent).toBe('GLOBAL');
  });
});

describe('Preferences (I18)', () => {
  it('has five tabs, with sign-off questions under Signature Questions', async () => {
    open('/setup/preferences');
    const tabs = screen.getByRole('tablist', { name: 'Preferences' });
    expect(within(tabs).getAllByRole('tab').map((t) => t.textContent)).toEqual(PREF_TABS.map(([, l]) => l));
    expect(PREF_TABS.map(([, l]) => l)).toEqual(['Time Card Options', 'Payroll and Exports', 'Signature Questions', 'Time Card Warnings', 'Setup Defaults']);
    expect(await screen.findByText(/Require every sign-off answer/)).toBeTruthy();
    fireEvent.click(within(tabs).getByRole('tab', { name: 'Signature Questions' }));
    expect(await screen.findByDisplayValue('Were you injured today?')).toBeTruthy();
    fireEvent.click(within(tabs).getByRole('tab', { name: 'Payroll and Exports' }));
    expect(await screen.findByText('Payroll Lock Settings')).toBeTruthy();
    expect(screen.queryByText(/Pay week starts on/)).toBeNull(); // the pay week stays on Time Card Options only
    fireEvent.click(within(tabs).getByRole('tab', { name: 'Time Card Warnings' }));
    expect(await screen.findByText('Weekly hours over 40')).toBeTruthy();
    fireEvent.click(within(tabs).getByRole('tab', { name: 'Setup Defaults' }));
    expect(await screen.findByText('Monday')).toBeTruthy();
  });

  it('Time Card Options is the two-column HeavyJob card with one Save (P1-14)', async () => {
    const { container } = open('/setup/preferences');
    await screen.findByText(/Require every sign-off answer/);
    expect([...container.querySelectorAll('.pref-col h3')].map((h) => h.textContent)).toEqual(['Approvals', 'Time Card Adjustments', 'Preferences']);
    expect(screen.getByRole('radio', { name: 'Clear Approvals' }).checked).toBe(true);
    expect(screen.getByRole('combobox', { name: /First Day of Pay Week/ }).value).toBe('1');
    const save = screen.getByRole('button', { name: /Save/ });
    expect(save.disabled).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'Keep Approvals' }));
    expect(save.disabled).toBe(false);
    // I2: HeavyJob's wording; Allen's require_signoff under a small Allen sub-header.
    expect(screen.getByText('If hours are changed on an approved, reviewed, or accepted Time Card:')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: /^Accept revisions of time cards from the field after being sent to payroll/ })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: /^Time cards are only marked as unapproved if employee total hours change/ })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: /^Restrict the last user who changed an employee's total hours from approving the time card/ })).toBeTruthy();
    expect(container.querySelector('.pref-sub').textContent).toBe('Allen');
    expect(container.querySelector('.pref-sub').nextElementSibling.textContent).toMatch(/Require every sign-off answer/);
    expect(container.querySelector('.pref-col h3.pref-rule').textContent).toBe('Preferences');
  });

  it('prefDraft fills defaults and prefChanges returns only edits', () => {
    const d = prefDraft({ clear_approval_on_edit: true, pay_week_start: 1 });
    expect(d.approvals_approve).toBe(true);
    // I3: Allen's defaults when no setting row exists.
    expect(d.approvals_review).toBe(true);
    expect(d.approvals_accept).toBe(false);
    expect(d.accept_field_revisions_approved).toBe(true);
    expect(d.accept_field_revisions_after_payroll).toBe(true);
    expect(d.unapprove_only_on_total_change).toBe(false);
    expect(d.pay_week_start).toBe(1);
    expect(prefDraft({}).pay_week_start).toBe(1);
    expect(prefDraft({ approvals_review: false }).approvals_review).toBe(false);
    expect(d.require_signoff).toBe(true);
    expect(prefChanges({}, { ...prefDraft({}), approvals_review: false, pay_week_start: 0 })).toEqual({ approvals_review: false, pay_week_start: 0 });
    expect(prefChanges({}, prefDraft({}))).toEqual({});
    expect(prefIsLive('clear_approval_on_edit')).toBe(true);
    expect(prefIsLive('approvals_review')).toBe(false);
  });

  it('opens a tab from the URL', async () => {
    open('/setup/preferences?tab=signatures');
    expect(await screen.findByDisplayValue('Were you injured today?')).toBeTruthy();
  });
});

describe('jobTagsText', () => {
  const tags = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }];
  it('reads Click to select until tags are picked', () => {
    expect(jobTagsText(tags, [])).toBe('Click to select');
    expect(jobTagsText(tags, ['b'])).toBe('B');
    expect(jobTagsText(tags, ['a', 'b', 'c'])).toBe('A, B +1');
  });
});
