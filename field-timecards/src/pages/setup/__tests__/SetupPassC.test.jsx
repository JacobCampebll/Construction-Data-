import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

// Setup Pass C: Non-Work Hour Codes (G), Export to Accounting (H), Preferences (I).
const data = {};
const session = { isAdmin: true, isOffice: true, settings: {} };
const BASE = () => ({
  hour_code: [
    { id: 'h1', code: 'H', description: 'Holiday', paid: true, sort: 10, active: true, affects_labor_cost: false, affects_total_hours: true, affects_approvals: true, affects_overtime: false, affects_productivity: false, applies_to_equipment: false },
    { id: 'h2', code: 'W', description: 'Weather', paid: false, sort: 20, active: true, affects_labor_cost: false, affects_total_hours: true, affects_approvals: true, affects_overtime: false, affects_productivity: true, applies_to_equipment: true },
    { id: 'h3', code: 'D', description: 'Down', paid: false, sort: 30, active: true, affects_labor_cost: false, affects_total_hours: true, affects_approvals: false, affects_overtime: false, affects_productivity: true, applies_to_equipment: true },
  ],
  setting: [
    { key: 'pay_week_start', value: 1 },
    { key: 'payroll_format', value: { delimiter: ',', header: true, date_format: 'MM/DD/YYYY', extension: '.csv', columns: [{ header: 'Employee', field: 'employee_no' }, { header: 'Hours', field: 'hours' }] } },
  ],
  signoff_question: [
    { id: 'q1', prompt: 'Were you injured today?', sort: 10, active: true },
    { id: 'q2', prompt: 'Did you take your breaks?', sort: 20, active: true },
    { id: 'q3', prompt: 'Old question', sort: 5, active: false },
  ],
  pay_class: [
    { id: 'pc1', code: 'F1', description: 'FOREMAN SALARIED', active: true, source: 'manual' },
    { id: 'pc2', code: 'OP1', description: 'Operator', active: true, source: 'manual' },
  ],
  employee: [{ id: 'E1', employee_no: '1001', first_name: 'Tom', last_name: 'Reed', pay_class_id: 'pc2', active: true, source: 'manual' }],
  rate_set: [
    { id: 'rs1', name: 'PRIVATE', description: 'All non-scale projects', active: true },
    { id: 'rs2', name: 'EQ-A', description: 'Equipment A', active: true },
  ],
  rate_set_rate: [{ rate_set_id: 'rs1', kind: 'pay_class' }, { rate_set_id: 'rs2', kind: 'equipment' }],
  tag: [{ id: 't1', name: 'Night work', active: true, applies_to: 'cost_code' }],
  v_jobs: [
    { job_number: '100100', job_name: 'Boonesboro Quarry', on_monday_report: true },
    { job_number: '226436', job_name: 'US 60 Resurfacing', on_monday_report: true },
  ],
});

vi.mock('../../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../../test/fakeDb.js');
  const db = makeFakeDb(data);
  return {
    db, must: ({ data: d, error }) => { if (error) throw error; return d; }, friendly: (e) => String(e?.message || e), configured: true,
    rpc: async (name) => (name === 'preview_payroll' ? data.$preview || [] : null),
  };
});
vi.mock('../../../lib/session.jsx', () => ({ useSession: () => ({ weekStart: 1, ...session, profile: { email: 'a@x.com', display_name: 'A' }, reload() {} }) }));
vi.mock('../../../lib/capabilities.js', async (orig) => ({ ...(await orig()), useMyCapabilities: () => ({ loading: false, isOffice: true, isSafety: true, isAdmin: true }) }));

const { db } = await import('../../../lib/supabase.js');
const { default: Setup } = await import('../Setup.jsx');
const { setupPages } = await import('../../../lib/setupList.js');
const { isLocked, normalizeLock, LOCK_MESSAGE } = await import('../../../lib/payrollLock.js');
const { evaluateWarnings, normalizeTemplates, templateForJob, dayMatches, seedTemplate } = await import('../../../lib/cardWarnings.js');
const { hourCodeCounts } = await import('../../../lib/reportCalc.js');
const { addFields, checkPayrollFormat, withColumns, PAYROLL_FIELDS } = await import('../../../lib/exportMap.js');
const { normalizeEarnMap, earnCodeFor } = await import('../../../lib/earnCodes.js');
const { signoffSlots } = await import('../Preferences.jsx');
const { equipmentCodes, equipmentCost, hasFlags, flagOf, AFFECTS } = await import('../HourCodes.jsx');
const { default: Payroll } = await import('../../Payroll.jsx');

const open = (path) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/setup" element={<Setup />} />
      <Route path="/setup/:slug" element={<Setup />} />
      <Route path="/setup/jobs/:job" element={<Setup />} />
    </Routes>
  </MemoryRouter>,
);
const heads = (table) => [...table.querySelectorAll('thead tr:last-child th')].map((t) => t.textContent.replace(/[▲▼]/g, '').trim()).filter(Boolean);
const upserts = (key) => db.calls.filter((c) => c.table === 'setting').flatMap((c) => c.ops.filter(([o]) => o === 'upsert').map(([, v]) => v))
  .flatMap((v) => (Array.isArray(v) ? v : [v])).filter((r) => !key || r.key === key);
const callsTo = (table, op) => db.calls.filter((c) => c.table === table && c.ops.some(([o]) => o === op));
const arg = (call, op) => call.ops.find(([o]) => o === op)?.[1];

beforeEach(() => {
  for (const k of Object.keys(data)) delete data[k];
  Object.assign(data, BASE());
  db.calls.length = 0;
  localStorage.clear();
  session.isAdmin = true;
  session.isOffice = true;
  session.settings = {};
});

// ---------------------------------------------------------------------------
describe('G3 · hourCodeCounts', () => {
  it('uses the affects_* flag when the column exists', () => {
    expect(hourCodeCounts({ code: 'H', paid: false, affects_total_hours: true })).toBe(true);
    expect(hourCodeCounts({ code: 'S', paid: true, affects_total_hours: false })).toBe(false);
    expect(hourCodeCounts({ code: 'H', affects_overtime: true }, 'overtime')).toBe(true);
  });
  it("falls back to today's paid logic when the flag is missing", () => {
    expect(hourCodeCounts({ code: 'H', paid: true })).toBe(true);
    expect(hourCodeCounts({ code: 'W', paid: false })).toBe(false);
    expect(hourCodeCounts({ code: 'X', paid: true, affects_total_hours: null })).toBe(true);
    expect(hourCodeCounts(null)).toBe(false);
  });
});

describe('G1 / G2 helpers', () => {
  it('flags default to the migration defaults when the columns are missing', () => {
    const row = { code: 'H', paid: true };
    expect(hasFlags([row])).toBe(false);
    expect(AFFECTS.map((c) => flagOf(row, c))).toEqual([false, true, true, false, false]);
  });
  it('equipment lists flagged codes, or every code when the column is missing', () => {
    expect(equipmentCodes(BASE().hour_code).map((r) => r.code)).toEqual(['W', 'D']);
    expect(equipmentCodes([{ code: 'H' }, { code: 'W' }]).map((r) => r.code)).toEqual(['H', 'W']);
    expect(equipmentCost({}, 'W')).toBe('Total Rate');
    expect(equipmentCost({ W: 'Operating Rate' }, 'W')).toBe('Operating Rate');
    expect(equipmentCost({ W: 'bogus' }, 'W')).toBe('Total Rate');
  });
});

describe('G1 · Employees matrix without flag columns (FB-HC)', () => {
  it('shows read-only defaults with the note, and Paid still saves', async () => {
    data.hour_code = [{ id: 'h1', code: 'H', description: 'Holiday', paid: true, sort: 10, active: true }];
    open('/setup/hour-codes');
    const table = await screen.findByRole('table', { name: 'Employee hour codes' });
    await within(table).findByText('Holiday');
    expect(screen.getByText('Flags are not stored in this database yet')).toBeTruthy();
    expect(within(table).getAllByLabelText(/: yes$/).map((e) => e.getAttribute('aria-label'))).toEqual(['Total Hours: yes', 'Time Card Approvals: yes']);
    fireEvent.click(within(table).getByRole('button', { name: 'Edit H' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('checkbox', { name: 'Overtime Calculation' }).disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Paid' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(callsTo('hour_code', 'update')).toHaveLength(1));
    const up = arg(callsTo('hour_code', 'update')[0], 'update');
    expect(up.paid).toBe(false);
    expect('affects_overtime' in up).toBe(false);
  });
});

describe('G2 · Equipment tab', () => {
  it('lists only equipment codes, with Equipment Cost defaulting to Total Rate', async () => {
    open('/setup/hour-codes');
    fireEvent.click(screen.getByRole('tab', { name: 'Equipment' }));
    const table = await screen.findByRole('table', { name: 'Equipment hour codes' });
    await within(table).findByText('Weather');
    expect(within(table).queryByText('Holiday')).toBeNull();
    expect(heads(table)).toEqual(['Code', 'Description', 'Equipment Cost', 'Total Hours', 'Productivity Hours', 'Edit']);
    expect(table.querySelector('.hj-band').textContent).toBe('The hour code affects:');
    expect([...table.querySelectorAll('tbody tr')].map((r) => r.cells[0].textContent)).toEqual(['D', 'W']);
    expect(within(table).getAllByText('Total Rate')).toHaveLength(2);
    expect(screen.queryByText(/same non-work hour codes/)).toBeNull();
  });

  it('+ Add Hour Code on Equipment inserts with applies_to_equipment and saves the Equipment Cost', async () => {
    open('/setup/hour-codes');
    fireEvent.click(screen.getByRole('tab', { name: 'Equipment' }));
    await screen.findByText('Weather');
    fireEvent.click(screen.getByRole('button', { name: /Add Hour Code/ }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Code' }), { target: { value: 'R' } });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Description' }), { target: { value: 'Repair' } });
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Equipment Cost' }), { target: { value: 'Ownership Rate' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(callsTo('hour_code', 'insert')).toHaveLength(1));
    // Equipment Cost is the hour_code.equipment_cost column now; the old setting is not written.
    expect(arg(callsTo('hour_code', 'insert')[0], 'insert')).toMatchObject({ code: 'R', description: 'Repair', applies_to_equipment: true, equipment_cost: 'Ownership Rate' });
    expect(upserts('equipment_hour_code_cost')).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
describe('H3 · payroll catalog', () => {
  it('picking Company adds a Fixed Value column that checkPayrollFormat accepts', () => {
    const cols = addFields([{ header: 'Employee', field: 'employee_no' }], ['company'], PAYROLL_FIELDS);
    expect(cols[1]).toEqual({ header: 'Company', value: '' });
    expect(checkPayrollFormat(withColumns({ delimiter: ',' }, cols))).toBe('');
    expect(addFields([], ['pay_rate_level'])[0]).toEqual({ header: 'Pay Rate Level', value: '' });
    // Union code and department now come from the payroll rows (Database Pass), so they map as fields.
    for (const f of ['union_code', 'department']) {
      expect(addFields([], [f])[0]).toEqual({ header: PAYROLL_FIELDS.find((d) => d.field === f).label, field: f });
    }
    expect(PAYROLL_FIELDS.find((d) => d.field === 'union_code').group).toBe('Pay Classes');
    expect(checkPayrollFormat({ columns: [{ header: 'Company', field: 'company' }] })).toMatch(/Unknown field/);
  });
});

describe('H1 / H2 · Export to Accounting header and Accounting Fields', () => {
  it('Template Options is a link button beside the select; Primary template is italic text; tabs have icons', async () => {
    const { container } = open('/setup/export');
    const select = await screen.findByRole('combobox', { name: 'Accounting System Template' });
    const link = screen.getByRole('button', { name: /Template Options/ });
    expect(link.classList.contains('hj-link-btn')).toBe(true);
    expect(link.closest('.ea-template-row')).toBe(select.parentElement);
    const primary = screen.getByText('Primary template');
    expect(primary.classList.contains('ea-primary')).toBe(true);
    expect(primary.querySelector('svg')).toBeNull();
    expect(container.querySelector('.ea-card .hj-btn.outline')).toBeNull(); // no outlined Template Options inside the card
    const tabs = screen.getByRole('tablist', { name: 'Mapping' });
    expect(tabs.classList.contains('folder')).toBe(true);
    expect(within(tabs).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Accounting Fields', 'Hours', 'Cost Export (Allen)']);
    fireEvent.click(link);
    expect(screen.getByRole('menuitem', { name: 'File settings' })).toBeTruthy();
  });

  it('every row has a Description input; typing changes the header and Save keeps the same shape', async () => {
    open('/setup/export');
    const table = await screen.findByRole('table', { name: 'Accounting Fields mapping' });
    expect(within(table).getAllByRole('textbox')).toHaveLength(2);
    expect(within(table).getByText('Employee', { selector: '.ea-text' })).toBeTruthy();
    fireEvent.change(within(table).getByRole('textbox', { name: 'Description for Employee' }), { target: { value: 'EMPNO' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(upserts('payroll_format')).toHaveLength(1));
    expect(upserts('payroll_format')[0].value).toEqual({
      delimiter: ',', header: true, date_format: 'MM/DD/YYYY', extension: '.csv',
      columns: [{ header: 'EMPNO', field: 'employee_no' }, { header: 'Hours', field: 'hours' }],
    });
  });

  it('a Fixed Value row edits its value; Select Fields → Company adds one', async () => {
    open('/setup/export');
    await screen.findByRole('table', { name: 'Accounting Fields mapping' });
    fireEvent.click(screen.getByRole('button', { name: /Select Fields/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /^Company/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    const table = screen.getByRole('table', { name: 'Accounting Fields mapping' });
    expect([...table.querySelectorAll('.ea-group')].map((r) => r.textContent)).toEqual(['Labor', 'Fixed Values']);
    fireEvent.change(within(table).getByRole('textbox', { name: 'Description for Company' }), { target: { value: '01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(upserts('payroll_format')).toHaveLength(1));
    expect(upserts('payroll_format')[0].value.columns.at(-1)).toEqual({ header: 'Company', value: '01' });
  });
});

describe('H4 · Hours tab = earn code matrix', () => {
  it('shows the bands and a Worked Hours row; checking H enables its inputs; Save upserts earn_code_map', async () => {
    open('/setup/export');
    fireEvent.click(await screen.findByRole('tab', { name: 'Hours' }));
    const table = await screen.findByRole('table', { name: 'Hour code earn codes' });
    await within(table).findByText('H - Holiday');
    expect([...table.querySelectorAll('.ea-band th')].map((t) => t.textContent).filter(Boolean)).toEqual(['Hourly Earn Codes', 'Salaried Earn Codes']);
    expect(heads(table)).toEqual(['Export', 'Hour Code', 'Regular', 'Overtime', '2nd OT', 'Regular', 'Overtime', '2nd OT']);
    const worked = within(table).getByRole('checkbox', { name: 'Export Worked Hours' });
    expect(worked.checked).toBe(true);
    expect(worked.disabled).toBe(true);
    const reg = within(table).getByRole('textbox', { name: 'H - Holiday hourly Regular' });
    expect(reg.disabled).toBe(true);
    fireEvent.click(within(table).getByRole('checkbox', { name: 'Export H - Holiday' }));
    expect(reg.disabled).toBe(false);
    fireEvent.change(reg, { target: { value: '23' } });
    fireEvent.change(within(table).getByRole('textbox', { name: 'Worked Hours hourly Regular' }), { target: { value: '1' } });
    expect(screen.getByText('stored only')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(upserts('earn_code_map')).toHaveLength(1));
    const v = upserts('earn_code_map')[0].value;
    expect(v.worked.hourly).toEqual({ reg: '1', ot: '', ot2: '' });
    expect(v.codes.H).toEqual({ export: true, hourly: { reg: '23', ot: '', ot2: '' }, salaried: { reg: '', ot: '', ot2: '' } });
  });

  it('Cost Export (Allen) still saves cost_export_format', async () => {
    open('/setup/export');
    fireEvent.click(await screen.findByRole('tab', { name: 'Cost Export (Allen)' }));
    const table = screen.getByRole('table', { name: 'Cost Export (Allen) mapping' });
    fireEvent.click(within(table).getAllByRole('button', { name: /^Remove/ })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(upserts('cost_export_format')).toHaveLength(1));
    expect(Array.isArray(upserts('cost_export_format')[0].value.columns)).toBe(true);
  });

  it('earn code helpers and the Payroll preview show the mapped earn code', async () => {
    const m = { worked: { hourly: { reg: '1' } }, codes: { H: { export: true, hourly: { reg: '23' } }, V: { export: false, hourly: { reg: '9' } } } };
    expect(normalizeEarnMap(null)).toEqual({ worked: { hourly: { reg: '', ot: '', ot2: '' }, salaried: { reg: '', ot: '', ot2: '' } }, codes: {} });
    expect(earnCodeFor(m, 'H')).toBe('23');
    expect(earnCodeFor(m, 'V')).toBe('');
    expect(earnCodeFor(m, null)).toBe('1');
    session.settings = { earn_code_map: m };
    data.$preview = [{ work_date: '2026-12-01', employee_no: '1001', employee_name: 'Reed, Tom', pay_class: 'OP1', job_number: '226436', cost_code: '', hour_code: 'H', accounting_code: '6100', hours: 8 }];
    render(<MemoryRouter><Payroll /></MemoryRouter>);
    expect(await screen.findByText('→ 23')).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
describe('I4 · payroll lock', () => {
  it('isLocked: inclusive range, disabled lock, missing dates', () => {
    const lock = { enabled: true, from: '2026-12-01', to: '2026-12-07' };
    expect(isLocked(lock, '2026-12-01')).toBe(true);
    expect(isLocked(lock, '2026-12-07')).toBe(true);
    expect(isLocked(lock, '2026-12-04T10:00:00Z')).toBe(true);
    expect(isLocked(lock, '2026-11-30')).toBe(false);
    expect(isLocked(lock, '2026-12-08')).toBe(false);
    expect(isLocked({ ...lock, enabled: false }, '2026-12-03')).toBe(false);
    expect(isLocked({ enabled: true, from: '', to: '' }, '2026-12-03')).toBe(false);
    expect(isLocked({ enabled: true, from: '2026-12-01', to: '' }, '2027-01-01')).toBe(true);
    expect(isLocked(lock, '')).toBe(false);
    expect(isLocked(null, '2026-12-03')).toBe(false);
    expect(normalizeLock({ enabled: 1, from: '2026-12-01T00:00:00Z' })).toEqual({ enabled: true, from: '2026-12-01', to: '' });
    expect(LOCK_MESSAGE).toBe('This date is payroll-locked (Preferences)');
  });

  it('Preferences: checking the box enables the dates and Save upserts payroll_lock', async () => {
    open('/setup/preferences?tab=payroll');
    expect(await screen.findByText('Payroll Lock Settings')).toBeTruthy();
    const box = screen.getByRole('checkbox', { name: /Payroll Lock: Prevent users from creating, revising, or approving time cards between the following dates/ });
    const from = screen.getByLabelText('Payroll lock from');
    const to = screen.getByLabelText('Payroll lock to');
    expect(from.disabled).toBe(true);
    expect(to.disabled).toBe(true);
    expect(screen.queryByRole('combobox', { name: /Pay week/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Export to Accounting/ })).toBeTruthy();
    fireEvent.click(box);
    expect(from.disabled).toBe(false);
    fireEvent.change(from, { target: { value: '2026-12-01' } });
    fireEvent.change(to, { target: { value: '2026-12-07' } });
    fireEvent.click(screen.getByRole('button', { name: /Save/ }));
    await waitFor(() => expect(upserts('payroll_lock')).toHaveLength(1));
    expect(upserts('payroll_lock')[0].value).toEqual({ enabled: true, from: '2026-12-01', to: '2026-12-07' });
  });
});

describe('I1 · Preferences folder tabs', () => {
  it('tablist is a folder with an icon on each tab; labels unchanged', async () => {
    open('/setup/preferences');
    const tabs = screen.getByRole('tablist', { name: 'Preferences' });
    expect(tabs.classList.contains('folder')).toBe(true);
    const all = within(tabs).getAllByRole('tab');
    expect(all.map((t) => t.textContent)).toEqual(['Time Card Options', 'Payroll and Exports', 'Signature Questions', 'Time Card Warnings', 'Setup Defaults']);
    expect(all.every((t) => t.querySelector('svg'))).toBe(true);
  });
});

describe('I5 · Signature Questions', () => {
  it('slots are the first three active questions by sort', () => {
    expect(signoffSlots(BASE().signoff_question).map((q) => q.id)).toEqual(['q1', 'q2']);
  });

  it('three textareas prefilled, Yes/No by default; Save updates only changed prompts and fills an empty slot', async () => {
    open('/setup/preferences?tab=signatures');
    expect(await screen.findByText('Create customized questions for employees to answer when they sign off on the time card.')).toBeTruthy();
    const q1 = await screen.findByRole('textbox', { name: 'Question 1' });
    expect(q1.value).toBe('Were you injured today?');
    expect(screen.getByRole('textbox', { name: 'Question 2' }).value).toBe('Did you take your breaks?');
    expect(screen.getByRole('textbox', { name: 'Question 3' }).value).toBe('');
    for (const n of [1, 2, 3]) expect(screen.getByText(`Question ${n}:`)).toBeTruthy();
    const yes = screen.getAllByRole('radio', { name: 'Yes/No' });
    expect(yes).toHaveLength(3);
    expect(yes.every((r) => r.checked)).toBe(true);
    expect(screen.getByText('More questions (Allen)').closest('details').open).toBe(false);
    fireEvent.change(screen.getByRole('textbox', { name: 'Question 2' }), { target: { value: 'Did you take all breaks?' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Question 3' }), { target: { value: 'Any equipment issues?' } });
    fireEvent.click(screen.getAllByRole('button', { name: /Save/ })[0]);
    await waitFor(() => expect(callsTo('signoff_question', 'insert')).toHaveLength(1));
    const updates = callsTo('signoff_question', 'update');
    expect(updates).toHaveLength(1);
    expect(arg(updates[0], 'update')).toEqual({ prompt: 'Did you take all breaks?' });
    expect(updates[0].ops.find(([o]) => o === 'eq')).toEqual(['eq', 'id', 'q2']);
    expect(arg(callsTo('signoff_question', 'insert')[0], 'insert')).toMatchObject({ prompt: 'Any equipment issues?', active: true, sort: 30 });
    expect(upserts('signoff_answer_types')).toHaveLength(0); // all still Yes/No
  });

  it('a cleared slot goes inactive; Free-form is stored in signoff_question.answer_type', async () => {
    open('/setup/preferences?tab=signatures');
    const q1 = await screen.findByRole('textbox', { name: 'Question 1' });
    fireEvent.change(q1, { target: { value: '' } });
    fireEvent.click(screen.getAllByRole('radio', { name: 'Free-form' })[1]);
    expect(screen.queryByText('stored only')).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: /Save/ })[0]);
    await waitFor(() => expect(callsTo('signoff_question', 'update')).toHaveLength(2));
    expect(arg(callsTo('signoff_question', 'update')[0], 'update')).toEqual({ active: false });
    expect(arg(callsTo('signoff_question', 'update')[1], 'update')).toEqual({ answer_type: 'free' });
    expect(callsTo('signoff_question', 'update')[1].ops.find(([o]) => o === 'eq')).toEqual(['eq', 'id', 'q2']);
    expect(upserts('signoff_answer_types')).toHaveLength(0);
  });
});

describe('I6 · Time Card Warnings', () => {
  const card = { id: 'C1', job_number: '226436', work_date: '2026-12-07', diary: '' }; // a Monday
  const ctx = {
    cols: [
      { id: 'K1', code: '100', quantity: 10, internal_note: 'Night work on lane 2' },
      { id: 'K2', code: '200', quantity: null },
      { id: 'K3', code: 'WX', hour_code_id: 'h1' },
    ],
    emps: [{ id: 'CE1', employee: { first_name: 'Tom', last_name: 'Reed' } }, { id: 'CE2', employee: { first_name: 'Ana', last_name: 'Lopez' } }],
    eqs: [{ id: 'CQ1', equipment_id: 'Q1', equipment: { equipment_no: 'EX-1' } }],
    hours: [
      { card_cost_code_id: 'K1', card_employee_id: 'CE1', hours: 8 },
      { card_cost_code_id: 'K2', card_employee_id: 'CE2', hours: 2 },
      { card_cost_code_id: 'K1', card_equipment_id: 'CQ1', hours: 6 },
    ],
  };
  const tpl = (rules) => ({ id: 't', name: 'T', is_default: true, rules: Object.fromEntries(Object.entries(normalizeTemplates([seedTemplate()])[0].rules).map(([k, v]) => [k, { ...v, level: 'ignore' }]).concat(Object.entries(rules))) });
  const keys = (rules, c = ctx, cd = card) => evaluateWarnings(cd, tpl(rules), c).map((w) => w.key);

  it('Ignore never fires', () => {
    expect(keys({})).toEqual([]);
  });
  it('the seeded template warns for diary and missing quantities', () => {
    const w = evaluateWarnings(card, seedTemplate(), ctx);
    expect(w.map((x) => x.key)).toEqual(['diary', 'missing_qty']);
    expect(w[1].message).toBe('Cost code missing production quantities: 200');
    expect(evaluateWarnings({ ...card, diary: 'Paved' }, seedTemplate(), ctx).map((x) => x.key)).toEqual(['missing_qty']);
  });
  it('day filter: safety meeting and JHA only on the picked days, and only when the record is missing', () => {
    expect(dayMatches(['mon'], '2026-12-07')).toBe(true);
    expect(dayMatches(['tue'], '2026-12-07')).toBe(false);
    expect(keys({ safety_meeting: { level: 'warn', days: ['mon'] } }, { ...ctx, safetyMeeting: false })).toEqual(['safety_meeting']);
    expect(keys({ safety_meeting: { level: 'warn', days: ['tue'] } }, { ...ctx, safetyMeeting: false })).toEqual([]);
    expect(keys({ safety_meeting: { level: 'warn', days: ['all'] } }, { ...ctx, safetyMeeting: true })).toEqual([]);
    expect(keys({ jha: { level: 'warn', days: ['all'] } }, { ...ctx, jha: false })).toEqual(['jha']);
    expect(keys({ jha: { level: 'warn', days: ['all'] } })).toEqual([]); // no context → quiet
  });
  it('scheduled items, inspections, over 100%, notes and tags', () => {
    expect(keys({ scheduled: { level: 'warn', kind: 'inspections' } }, { ...ctx, scheduled: { meetings: 2, inspections: 0 } })).toEqual([]);
    expect(keys({ scheduled: { level: 'warn', kind: 'all' } }, { ...ctx, scheduled: { meetings: 2, inspections: 0 } })).toEqual(['scheduled']);
    expect(keys({ equip_inspection: { level: 'warn' } }, { ...ctx, inspected: new Set() })).toEqual(['equip_inspection']);
    expect(keys({ equip_inspection: { level: 'warn' } }, { ...ctx, inspected: new Set(['Q1']) })).toEqual([]);
    expect(keys({ over_100: { level: 'warn' } }, { ...ctx, progress: { 100: { pct_complete: 104 } } })).toEqual(['over_100']);
    expect(keys({ no_notes: { level: 'warn' } })).toEqual(['no_notes']);
    expect(evaluateWarnings(card, tpl({ no_notes: { level: 'warn' } }), ctx)[0].message).toBe('Cost code has no notes: 200');
    expect(keys({ tags_any: { level: 'warn', tags: ['Night work'] } })).toEqual(['tags_any']);
    expect(keys({ tags_none: { level: 'warn', tags: ['Night work'] } })).toEqual(['tags_none']);
    expect(keys({ tags_none: { level: 'warn', tags: [] } })).toEqual([]);
  });
  it('min-hours threshold', () => {
    expect(keys({ emp_min_hours: { level: 'warn', hours: '8' } })).toEqual(['emp_min_hours']);
    expect(evaluateWarnings(card, tpl({ emp_min_hours: { level: 'warn', hours: '8' } }), ctx)[0].message).toBe('Employee has less than 8 hours recorded: Lopez, Ana');
    expect(keys({ emp_min_hours: { level: 'warn', hours: '2' } })).toEqual([]);
    expect(keys({ emp_min_hours: { level: 'warn', hours: '' } })).toEqual([]);
    expect(keys({ equip_min_hours: { level: 'warn', hours: '8' } })).toEqual(['equip_min_hours']);
  });
  it('templateForJob: the job pick, else the default', () => {
    const list = [{ id: 'a', name: 'A', is_default: true }, { id: 'b', name: 'B' }];
    expect(templateForJob(list, { 226436: { warning_template: 'b' } }, '226436').id).toBe('b');
    expect(templateForJob(list, {}, '226436').id).toBe('a');
    expect(templateForJob(null, null, 'x').name).toBe('Warning Template 001');
  });

  it('Preferences: sections, seeded template, Diary → Ignore and Save upserts the templates JSON', async () => {
    open('/setup/preferences?tab=warnings');
    const sel = await screen.findByRole('combobox', { name: 'Warning template' });
    expect(sel.selectedOptions[0].textContent).toContain('Warning Template 001');
    for (const h of ['Safety Warnings', 'Time Card Warnings', 'Allen Warnings']) expect(screen.getAllByText(h).length).toBeGreaterThan(0);
    expect(screen.getByText('Weekly hours over 40')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Template Options/ }).classList.contains('hj-link-btn')).toBe(true);
    await screen.findByText('Applied to 2 jobs');
    expect(screen.getByRole('combobox', { name: 'Diary not sent level' }).value).toBe('warn');
    expect(screen.getByRole('combobox', { name: 'Missing production quantities level' }).value).toBe('warn');
    expect(screen.getByRole('combobox', { name: 'No notes level' }).value).toBe('ignore');
    expect(screen.getAllByText('0 tags selected')).toHaveLength(2);
    fireEvent.click(within(screen.getByRole('group', { name: 'Safety Meeting days' })).getByRole('button', { name: 'Mon' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Diary not sent level' }), { target: { value: 'ignore' } });
    fireEvent.click(screen.getByRole('button', { name: /Save/ }));
    await waitFor(() => expect(upserts('timecard_warning_templates')).toHaveLength(1));
    const v = upserts('timecard_warning_templates')[0].value;
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ id: 'wt-001', name: 'Warning Template 001', is_default: true });
    expect(v[0].rules.diary).toEqual({ level: 'ignore' });
    expect(v[0].rules.missing_qty).toEqual({ level: 'warn' });
    expect(v[0].rules.safety_meeting).toEqual({ level: 'ignore', days: ['mon'] });
    expect(Object.keys(v[0].rules)).toEqual(['safety_meeting', 'jha', 'scheduled', 'equip_inspection', 'diary', 'missing_qty', 'over_100', 'no_notes', 'tags_none', 'tags_any', 'emp_min_hours', 'equip_min_hours']);
  });
});

describe('I7 · Setup Defaults', () => {
  it('Save upserts the four keys, with Allen defaults kept below', async () => {
    open('/setup/preferences?tab=defaults');
    expect(await screen.findByText('When new employees or jobs are added, set these default values:')).toBeTruthy();
    const pc = screen.getByRole('combobox', { name: 'Pay Class' });
    await within(pc).findByText('F1: FOREMAN SALARIED');
    const labor = screen.getByRole('combobox', { name: 'Labor Rate Set' });
    expect([...labor.options].map((o) => o.textContent)).toEqual(['Global', 'PRIVATE: All non-scale projects']);
    expect([...screen.getByRole('combobox', { name: 'Equipment Rate Set' }).options].map((o) => o.textContent)).toEqual(['Global', 'EQ-A: Equipment A']);
    expect(screen.getByRole('combobox', { name: 'Currency Symbol' }).value).toBe('$');
    expect(screen.getByRole('table', { name: 'Allen defaults' }).textContent).toContain('Monday');
    fireEvent.change(pc, { target: { value: 'pc1' } });
    fireEvent.change(labor, { target: { value: 'rs1' } });
    fireEvent.click(screen.getByRole('button', { name: /Save/ }));
    await waitFor(() => expect(db.calls.some((c) => c.table === 'setting' && c.ops.some(([o]) => o === 'upsert'))).toBe(true));
    const rows = Object.fromEntries(upserts().map((r) => [r.key, r.value]));
    expect(rows).toEqual({ default_pay_class_id: 'pc1', default_labor_rate_set: 'rs1', default_equipment_rate_set: '', currency_symbol: '$' });
  });

  it('Add Employee preselects the default pay class; editing keeps the row value', async () => {
    data.setting = [...data.setting, { key: 'default_pay_class_id', value: 'pc1' }];
    open('/setup/employees');
    await screen.findByText('Reed, Tom');
    fireEvent.click(screen.getByRole('button', { name: /Add Employee/ }));
    const dialog = await screen.findByRole('dialog');
    const sel = within(dialog).getAllByRole('combobox').find((s) => [...s.options].some((o) => o.textContent === 'F1'));
    expect(sel.value).toBe('pc1');
  });
});

// ---------------------------------------------------------------------------
describe('Pass C: every Setup route and every Pass C tab renders with no AI text', () => {
  const clean = (text) => {
    expect(text).not.toMatch(/\bAI\b/);
    expect(text).not.toMatch(/ask anything/i);
    expect(text).not.toMatch(/HCSS AI/);
    expect(text).not.toMatch(/HeavyJob Warnings/);
  };
  it.each(setupPages().map((p) => `/setup/${p.slug}`))('%s', async (path) => {
    const { container, unmount } = open(path);
    await waitFor(() => expect(container.querySelector('h1')).toBeTruthy());
    await new Promise((r) => setTimeout(r, 0));
    clean(container.textContent);
    unmount();
  });
  it.each(['options', 'payroll', 'signatures', 'warnings', 'defaults'])('Preferences tab %s', async (tab) => {
    const { container, unmount } = open(`/setup/preferences?tab=${tab}`);
    await waitFor(() => expect(container.querySelector('.hj-tab-body .panel, .hj-tab-body section')).toBeTruthy());
    await new Promise((r) => setTimeout(r, 0));
    clean(container.textContent);
    unmount();
  });
  it.each(['Accounting Fields', 'Hours', 'Cost Export (Allen)'])('Export to Accounting tab %s', async (name) => {
    const { container, unmount } = open('/setup/export');
    fireEvent.click(await screen.findByRole('tab', { name }));
    await new Promise((r) => setTimeout(r, 0));
    clean(container.textContent);
    unmount();
  });
  it.each(['Employees', 'Equipment'])('Hour code tab %s', async (name) => {
    const { container, unmount } = open('/setup/hour-codes');
    fireEvent.click(screen.getByRole('tab', { name }));
    await screen.findByText('Weather');
    clean(container.textContent);
    unmount();
  });
});
