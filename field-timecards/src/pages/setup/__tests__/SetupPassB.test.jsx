import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

// One mutable fake database and session; each test sets what it needs.
const data = {};
const session = { isAdmin: true, isOffice: true };
const BASE = () => ({
  employee: [
    { id: 'E1', employee_no: '07280', first_name: 'Daniel', last_name: 'Conner', pay_class_id: 'pc1', active: true, source: 'manual' },
  ],
  pay_class: [
    { id: 'pc1', code: 'OP1', description: 'Operator', accounting_code: '6100', active: true, source: 'manual' },
    { id: 'pc2', code: 'LAB', description: 'Laborer', accounting_code: '6200', active: true, source: 'manual' },
  ],
  pay_class_rate: [
    { id: 'r1', pay_class_id: 'pc1', effective_from: '2025-05-14', hourly_rate: 30 },
    { id: 'r2', pay_class_id: 'pc2', effective_from: '2025-05-14', hourly_rate: 22 },
  ],
  equipment: [
    { id: 'q1', equipment_no: 'EX1', description: 'Excavator', category: 'Excavators', active: true, source: 'manual' },
    { id: 'q2', equipment_no: 'TR1', description: 'Truck', category: 'Trucks', active: true, source: 'manual', external_id: 'A-77' },
  ],
  equipment_rate: [{ id: 'er1', equipment_id: 'q1', hourly_rate: 95, created_at: '2026-01-01T00:00:00Z' }],
  setting: [{ key: 'pay_week_start', value: 1 }],
  v_jobs: [
    { job_number: '100100', job_name: 'Boonesboro Quarry', on_monday_report: true },
    { job_number: '226436', job_name: 'US 60 Resurfacing', on_monday_report: true },
  ],
  rate_set: [{ id: 'rs1', name: 'PRIVATE', description: 'All non-scale projects', active: true }],
  rate_set_rate: [{ id: 'x1', rate_set_id: 'rs1', kind: 'pay_class', pay_class_id: 'pc1', effective_from: '2025-05-14', rate: 28, ot_rate: 42, fringe: 3 }],
  rate_set_job: [{ job_number: '100100', rate_set_id: 'rs1', effective_from: '2000-01-01' }],
  cost_adjustment: [{ id: 'ca1', name: 'SUBSISTENCE', applies_to: 'labor', method: 'per_hour', amount: 5, sort: 1, active: true }],
  employee_rate: [],
  workers_comp: [
    { id: 'w1', code: '5506', description: 'Street paving', rate_per_100: 3.12, active: true, source: 'manual', effective_date: '2025-05-14' },
  ],
  vendor: [
    { id: 'v1', vendor_no: 'V1', name: 'Hinkle Contracting', active: true, source: 'manual' },
    { id: 'v2', vendor_no: 'V2', name: 'Old Quarry Supply', active: false, source: 'manual' },
  ],
  material: [{ id: 'm1', code: 'ASP-1', description: 'Surface asphalt', cost_type: 'Material', active: true, source: 'heavybid', external_id: 'HB-9' }],
  tm_rate_sheet: [{ id: 's1', name: 'Standard T&M', note: 'Default sheet', labor_markup_pct: 15, is_default: true, active: true }],
  tm_labor_rate: [{ id: 'tl1', sheet_id: 's1', pay_class_id: 'pc1', hourly_rate: 65 }],
  tm_equipment_rate: [],
  tm_employee_rate: [{ id: 'te1', sheet_id: 's1', employee_id: 'E1', hourly_rate: 70 }],
  change_order: [{ job_number: '226436', tm_sheet_id: 's1' }],
});

vi.mock('../../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../../test/fakeDb.js');
  return { db: makeFakeDb(data), must: ({ data: d, error }) => { if (error) throw error; return d; }, friendly: (e) => String(e?.message || e), configured: true };
});
vi.mock('../../../lib/session.jsx', () => ({ useSession: () => ({ weekStart: 1, ...session, profile: { email: 'a@x.com' }, reload() {} }) }));
vi.mock('../../../lib/capabilities.js', async (orig) => ({ ...(await orig()), useMyCapabilities: () => ({ loading: false, isOffice: true, isSafety: true, isAdmin: true }) }));

const { db } = await import('../../../lib/supabase.js');
const { default: Setup } = await import('../Setup.jsx');
const { setupPages } = await import('../../../lib/setupList.js');
const { materialHeavyBid, materialFilterText } = await import('../Setup.jsx');
const { latestEffective } = await import('../WorkersComp.jsx');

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
      <Route path="/setup/:slug/set/:code" element={<Setup />} />
    </Routes>
    <Where />
  </MemoryRouter>,
);
const heads = (table) => [...table.querySelectorAll('thead tr th')]
  .filter((t) => !t.closest('.hj-filter-row') && !t.closest('.hj-band-row'))
  .map((t) => t.textContent.replace(/[⇅▲▼]/g, '').trim()).filter(Boolean);
const callsTo = (table, op) => db.calls.filter((c) => c.table === table && (!op || c.ops.some(([o]) => o === op)));
const arg = (call, op) => call.ops.find(([o]) => o === op)?.[1];
const where = () => screen.getByTestId('where').textContent;

beforeEach(() => {
  for (const k of Object.keys(data)) delete data[k];
  Object.assign(data, BASE());
  db.calls.length = 0;
  localStorage.clear();
  session.isAdmin = true;
  session.isOffice = true;
});

describe('D1 · Employee List', () => {
  it('Full Name reads LAST, FIRST and Accounting Code drops leading zeros', async () => {
    const { container } = open('/setup/employees');
    expect(await screen.findByText('Conner, Daniel')).toBeTruthy();
    expect(screen.getByText('7280')).toBeTruthy();
    expect(container.querySelector('.hj-setup-classic')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Add Employee/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Import Employees/ })).toBeTruthy();
  });
});

describe('D2–D5 · Labor rate sets', () => {
  it('lists GLOBAL first, then the sets, with job counts; Details opens the set (D2)', async () => {
    const { container } = open('/setup/employee-rates');
    await screen.findByText('All jobs without a rate set');
    const body = [...container.querySelectorAll('.hj-setup-grid tbody tr')].map((tr) => [...tr.querySelectorAll('td')].slice(0, 3).map((td) => td.textContent));
    expect(body).toEqual([['GLOBAL', 'All jobs without a rate set', '1'], ['PRIVATE', 'All non-scale projects', '1']]);
    expect(screen.getByText(/Showing 1 to 2 of 2 entries/)).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Show active or inactive' })).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: /Details/ })[1]);
    expect(where()).toBe('/setup/employee-rates/set/PRIVATE');
  });

  it('Add Labor Rate Set inserts a rate_set from Code and Description', async () => {
    open('/setup/employee-rates');
    fireEvent.click(screen.getByRole('button', { name: /Add Labor Rate Set/ }));
    const dlg = screen.getByRole('dialog', { name: 'Add Labor Rate Set' });
    fireEvent.change(within(dlg).getByRole('textbox', { name: 'Code' }), { target: { value: 'KY-SCALE' } });
    fireEvent.change(within(dlg).getByRole('textbox', { name: 'Description' }), { target: { value: 'Prevailing wage' } });
    fireEvent.click(within(dlg).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(callsTo('rate_set', 'insert')).toHaveLength(1));
    expect(arg(callsTo('rate_set', 'insert')[0], 'insert')).toEqual({ name: 'KY-SCALE', description: 'Prevailing wage', active: true });
  });

  it('detail: header, version select, folder tabs, shifts 1-3, Add Shift 4 (D3)', async () => {
    const { container } = open('/setup/employee-rates/set/PRIVATE');
    expect(await screen.findByRole('heading', { name: 'PRIVATE: All non-scale projects' })).toBeTruthy();
    expect(screen.getByText('Active')).toBeTruthy();
    expect(screen.getByText(/Applied to 1 job/)).toBeTruthy();
    expect(screen.getByRole('button', { name: '+View/select jobs' })).toBeTruthy();
    const ver = screen.getByRole('combobox', { name: 'VIEWING CURRENT RATES' });
    expect([...ver.options].map((o) => o.textContent)).toEqual(['05/14/2025 - Current']);
    expect(within(screen.getByRole('tablist', { name: 'Rate set sections' })).getAllByRole('tab').map((t) => t.textContent))
      .toEqual(['Pay Classes', 'Cost Adjustments', 'Minimum Base Rates', 'Accounting Values']);
    expect(screen.getByRole('button', { name: /Add Pay Class/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Export All Shifts/ })).toBeTruthy();
    expect([...container.querySelectorAll('.hj-group-name')].map((n) => n.textContent)).toEqual(['Shift 1', 'Shift 2', 'Shift 3']);
    // Database Pass: rate_set_rate.shift (1-4), so Shift 4 can be added.
    expect(screen.getByRole('button', { name: 'Add Shift 4' }).disabled).toBe(false);
    expect(heads(container.querySelector('.hj-rate-grid table'))).toEqual(['Pay Class', 'Description', 'Rate', 'OT Rate', '2nd OT Rate', 'Fringe']);
    fireEvent.click(screen.getByRole('button', { name: /Shift 2/ }));
    expect(screen.getByText('Blank rates use the Shift 1 rate.')).toBeTruthy();
    expect(screen.getByRole('spinbutton', { name: 'Rate for OP1 (Shift 2)' }).placeholder).toBe('28.00');
    fireEvent.click(screen.getByRole('button', { name: 'Add Shift 4' }));
    expect([...container.querySelectorAll('.hj-group-name')].map((n) => n.textContent)).toEqual(['Shift 1', 'Shift 2', 'Shift 3', 'Shift 4']);
    expect(screen.queryByRole('button', { name: 'Add Shift 4' })).toBeNull();
    // D5: overrides only on the global set.
    expect(screen.queryByText('Employee overrides (Allen)')).toBeNull();
  });

  it('Save stays disabled until a rate changes and a date is set, then inserts dated rows (D3)', async () => {
    open('/setup/employee-rates/set/PRIVATE');
    const rate = await screen.findByRole('spinbutton', { name: 'Rate for OP1' });
    expect(rate.value).toBe('28.00');
    const save = screen.getByRole('button', { name: /Save/ });
    expect(save.disabled).toBe(true);
    fireEvent.change(rate, { target: { value: '31.5' } });
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Apply rate changes starting from'), { target: { value: '2026-12-14' } });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(callsTo('rate_set_rate', 'insert')).toHaveLength(1));
    expect(arg(callsTo('rate_set_rate', 'insert')[0], 'insert')).toEqual([
      { rate_set_id: 'rs1', kind: 'pay_class', pay_class_id: 'pc1', equipment_id: null, shift: 1, effective_from: '2026-12-14', rate: 31.5, ot_rate: 42, ot2_rate: null, fringe: 3 },
    ]);
    expect(callsTo('rate_set_rate', 'update')).toHaveLength(0);
  });

  it('Copy inserts "<name> COPY" with all rates (D3)', async () => {
    open('/setup/employee-rates/set/PRIVATE');
    fireEvent.click(await screen.findByRole('button', { name: /Copy/ }));
    await waitFor(() => expect(callsTo('rate_set', 'insert')).toHaveLength(1));
    expect(arg(callsTo('rate_set', 'insert')[0], 'insert')).toMatchObject({ name: 'PRIVATE COPY' });
    await waitFor(() => expect(callsTo('rate_set_rate', 'insert')).toHaveLength(1));
    expect(arg(callsTo('rate_set_rate', 'insert')[0], 'insert')).toEqual([expect.objectContaining({ kind: 'pay_class', pay_class_id: 'pc1', rate: 28 })]);
  });

  it('+View/select jobs lists the set\'s jobs (D3)', async () => {
    open('/setup/employee-rates/set/PRIVATE');
    fireEvent.click(await screen.findByRole('button', { name: '+View/select jobs' }));
    const dlg = screen.getByRole('dialog', { name: 'Jobs on PRIVATE' });
    expect(within(dlg).getByText('100100')).toBeTruthy();
    fireEvent.click(within(dlg).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(callsTo('rate_set_job', 'delete')).toHaveLength(1));
  });

  it('global set: pay_class_rate, Rate only, Employee overrides bar (D3, D5)', async () => {
    const { container } = open('/setup/employee-rates/set/GLOBAL');
    expect(await screen.findByRole('heading', { name: 'GLOBAL: All jobs without a rate set' })).toBeTruthy();
    expect(heads(container.querySelector('.hj-rate-grid table'))).toEqual(['Pay Class', 'Description', 'Rate']);
    expect(screen.queryByRole('button', { name: '+View/select jobs' })).toBeNull();
    const bar = screen.getByRole('button', { name: /Employee overrides \(Allen\)/ });
    expect(bar.getAttribute('aria-expanded')).toBe('false');
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Rate for LAB' }), { target: { value: '23' } });
    fireEvent.change(screen.getByLabelText('Apply rate changes starting from'), { target: { value: '2026-12-14' } });
    fireEvent.click(screen.getByRole('button', { name: /Save/ }));
    await waitFor(() => expect(callsTo('pay_class_rate', 'upsert')).toHaveLength(1));
    expect(arg(callsTo('pay_class_rate', 'upsert')[0], 'upsert')).toEqual([{ pay_class_id: 'pc2', effective_from: '2026-12-14', hourly_rate: 23, source: 'manual' }]);
  });

  it('Minimum Base Rates marks a set rate below the base wage; Cost Adjustments are read-only (D3)', async () => {
    const { container } = open('/setup/employee-rates/set/PRIVATE');
    fireEvent.click(await screen.findByRole('tab', { name: 'Minimum Base Rates' }));
    expect(container.querySelector('.hj-below-base').textContent).toContain('28.00');
    fireEvent.click(screen.getByRole('tab', { name: 'Cost Adjustments' }));
    expect(await screen.findByText('SUBSISTENCE')).toBeTruthy();
    expect(screen.getByText(/apply to every rate set/)).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Accounting Values' }));
    expect(screen.getByText('6100')).toBeTruthy();
  });

  it('Allen Admin › Rate Sets stays and links to the HeavyJob pages (D4)', async () => {
    open('/setup/rate-sets');
    expect(screen.getByRole('button', { name: 'Add rate set' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Setup › Equipment › Rates' }).getAttribute('href')).toBe('/setup/equipment-rates');
  });
});

describe('D6, D7, E4 · T&M rate sets', () => {
  it('Employee T&M Rates: headers, Use Filter toggles the filter row, Details opens the sheet', async () => {
    const { container } = open('/setup/employee-tm-rates');
    expect(screen.getByRole('button', { name: /Add T&M Rate Set/ })).toBeTruthy();
    await screen.findByText('Standard T&M');
    expect(heads(container.querySelector('.hj-setup-grid table'))).toEqual(['Code', 'Description', 'Jobs']);
    expect(container.querySelector('.hj-filter-row')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Use Filter/ }));
    expect(container.querySelector('.hj-filter-row')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Details/ }));
    expect(where()).toBe('/setup/employee-tm-rates/set/Standard%20T%26M');
  });

  it('Equipment T&M Rates has the same list (E4)', async () => {
    const { container } = open('/setup/equipment-tm-rates');
    await screen.findByText('Standard T&M');
    expect(heads(container.querySelector('.hj-setup-grid table'))).toEqual(['Code', 'Description', 'Jobs']);
    expect(screen.getByRole('button', { name: /Use Filter/ })).toBeTruthy();
  });

  it('detail: office may change Employees (officeEdit), Pay Classes stay read-only (D7)', async () => {
    session.isAdmin = false;
    open('/setup/employee-tm-rates/set/Standard%20T%26M');
    expect(await screen.findByRole('heading', { name: 'Standard T&M: Default sheet' })).toBeTruthy();
    expect(within(screen.getByRole('tablist')).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Pay Classes', 'Employees (Allen)', 'Markups']);
    expect(screen.queryByRole('spinbutton', { name: 'T&M rate for OP1' })).toBeNull();
    expect(screen.getByText('65.00')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Employees (Allen)' }));
    const rate = screen.getByRole('spinbutton', { name: 'T&M rate for 07280' });
    fireEvent.change(rate, { target: { value: '72' } });
    fireEvent.click(screen.getByRole('button', { name: /Save/ }));
    await waitFor(() => expect(callsTo('tm_employee_rate', 'upsert')).toHaveLength(1));
    expect(arg(callsTo('tm_employee_rate', 'upsert')[0], 'upsert')).toEqual([{ sheet_id: 's1', employee_id: 'E1', hourly_rate: 72 }]);
  });

  it('equipment variant shows the Equipment tab; admin saves upserts', async () => {
    open('/setup/equipment-tm-rates/set/Standard%20T%26M');
    expect(within(await screen.findByRole('tablist')).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Equipment', 'Markups']);
    fireEvent.change(screen.getByRole('spinbutton', { name: 'T&M rate for EX1' }), { target: { value: '120' } });
    fireEvent.click(screen.getByRole('button', { name: /Save/ }));
    await waitFor(() => expect(callsTo('tm_equipment_rate', 'upsert')).toHaveLength(1));
    expect(arg(callsTo('tm_equipment_rate', 'upsert')[0], 'upsert')).toEqual([{ sheet_id: 's1', equipment_id: 'q1', hourly_rate: 120 }]);
  });
});

describe('D8, D9 · Pay Classes and Cost Adjustments', () => {
  it('Pay Classes: grid variant, Accounting band, Union Code saved to pay_class.union_code', async () => {
    data.setting.push({ key: 'pay_class_union', value: { OP1: 'L-181' } });
    const { container } = open('/setup/pay-classes');
    expect(await screen.findByText('L-181')).toBeTruthy();
    expect(container.querySelector('.hj-setup-grid')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Import Pay Classes/ })).toBeTruthy();
    expect(heads(container.querySelector('.hj-setup-grid table'))).toEqual(['Code', 'Description', 'Accounting Code', 'Union Code']);
    expect(container.querySelector('.hj-band-row').textContent).toContain('Accounting');
    // Sorted by Code: LAB first.
    fireEvent.click(screen.getAllByRole('button', { name: /Details/ })[0]);
    const dlg = await screen.findByRole('dialog');
    fireEvent.change(within(dlg).getByRole('textbox', { name: 'Union code' }), { target: { value: 'L-369' } });
    fireEvent.click(within(dlg).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(callsTo('pay_class', 'update')).toHaveLength(1));
    expect(arg(callsTo('pay_class', 'update')[0], 'update')).toMatchObject({ code: 'LAB', union_code: 'L-369' });
    expect(callsTo('setting', 'upsert')).toHaveLength(0);
  });

  it('Cost Adjustments: Type Dollar, description sentence until cost_adjustment_meta has one', async () => {
    open('/setup/cost-adjustments');
    expect(await screen.findByText('Dollar')).toBeTruthy();
    expect(screen.getByText('$5.00 per labor hour')).toBeTruthy();
  });
});

describe("D10 · Workers' Comp", () => {
  it('Edit → change rate → Save writes rate_per_100 and effective_date', async () => {
    const { container } = open('/setup/workers-comp');
    expect(await screen.findByText('3.12 %')).toBeTruthy();
    expect(heads(container.querySelector('.hj-setup-grid table'))).toEqual(['Code', 'Description', 'Method of Calculation', 'Rate']);
    expect(screen.getByRole('button', { name: /Add Workers' Comp/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Import Workers' Comp/ })).toBeTruthy();
    const date = screen.getByLabelText('These rates are effective');
    expect(date.value).toBe('2025-05-14');
    const save = screen.getByRole('button', { name: /Save/ });
    expect(save.disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Edit/ }));
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Rate for 5506' }), { target: { value: '3.4' } });
    fireEvent.change(date, { target: { value: '2026-01-01' } });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(callsTo('workers_comp', 'update')).toHaveLength(1));
    expect(arg(callsTo('workers_comp', 'update')[0], 'update')).toEqual({ rate_per_100: 3.4, effective_date: '2026-01-01' });
  });

  it('without the effective_date column the date is hidden and only rates are saved (FB-WC)', async () => {
    const rows = data.workers_comp.map(({ effective_date, ...r }) => r);
    data.workers_comp = (ops) => (ops.some(([o, a]) => o === 'select' && /effective_date/.test(a)) ? new Error('column workers_comp.effective_date does not exist') : rows);
    open('/setup/workers-comp');
    expect(await screen.findByText('3.12 %')).toBeTruthy();
    expect(screen.queryByLabelText('These rates are effective')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Edit/ }));
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Rate for 5506' }), { target: { value: '3.5' } });
    fireEvent.click(screen.getByRole('button', { name: /Save/ }));
    await waitFor(() => expect(callsTo('workers_comp', 'update')).toHaveLength(1));
    expect(arg(callsTo('workers_comp', 'update')[0], 'update')).toEqual({ rate_per_100: 3.5 });
  });

  it('latestEffective uses active rows only', () => {
    expect(latestEffective([{ active: true, effective_date: '2025-01-01' }, { active: false, effective_date: '2026-01-01' }, { active: true }])).toBe('2025-01-01');
  });
});

describe('E1–E3, E5 · Equipment', () => {
  it('Equipment List: Rental box saves equipment.is_rental (E1)', async () => {
    const { container } = open('/setup/equipment');
    await screen.findByText('Excavator');
    expect(heads(container.querySelector('.hj-setup-grid table'))).toEqual(['Code', 'Description', 'Equipment Type', 'Rental', 'Accounting Code']);
    expect(screen.getByText('A-77')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Rental for EX1' }));
    await waitFor(() => expect(callsTo('equipment', 'update')).toHaveLength(1));
    const up = callsTo('equipment', 'update')[0];
    expect(arg(up, 'update')).toEqual({ is_rental: true });
    expect(up.ops.find(([o]) => o === 'eq')).toEqual(['eq', 'id', 'q1']);
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Rental for EX1' }).checked).toBe(true));
    expect(callsTo('setting', 'upsert')).toHaveLength(0);
  });

  it('Rental: a refused equipment update leaves the box unchecked and says why', async () => {
    const rows = data.equipment;
    data.equipment = (ops) => (ops.some(([o]) => o === 'update') ? new Error('new row violates row-level security policy') : rows);
    open('/setup/equipment');
    await screen.findByText('Excavator');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Rental for EX1' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Rental for EX1' }).checked).toBe(false);
    expect(localStorage.getItem('taccon.setup.equipment_rental')).toBeNull();
  });

  it('Equipment Rates: EQUIP first, Status column, 🔍 opens the set (E2)', async () => {
    data.rate_set_rate.push({ id: 'x2', rate_set_id: 'rs2', kind: 'equipment', equipment_id: 'q1', effective_from: '2025-01-01', rate: 90 });
    data.rate_set.push({ id: 'rs2', name: 'SCALE-EQ', description: 'Scale equipment', active: false });
    const { container } = open('/setup/equipment-rates');
    await screen.findByText('All equipment');
    expect(screen.getByRole('button', { name: /Add Equipment Rate Set/ })).toBeTruthy();
    expect(heads(container.querySelector('.hj-setup-grid table'))).toEqual(['Code', 'Description', 'Jobs', 'Status']);
    expect(container.querySelector('.hj-setup-grid tbody tr td:not(.hj-details-col)').textContent).not.toBe('');
    const first = container.querySelector('.hj-setup-grid tbody tr');
    expect(first.textContent).toContain('EQUIP');
    expect(screen.queryByText('PRIVATE')).toBeNull();
    fireEvent.change(screen.getByRole('combobox', { name: 'Show active or inactive' }), { target: { value: 'all' } });
    expect(within(container.querySelector('.hj-setup-grid tbody')).getByText('Inactive')).toBeTruthy();
    fireEvent.click(within(first).getByRole('button'));
    expect(where()).toBe('/setup/equipment-rates/set/EQUIP');
  });

  it('equipment set detail: 7 columns; Total saves a dated rate_set_rate (E3)', async () => {
    data.rate_set_rate = [{ id: 'x2', rate_set_id: 'rs1', kind: 'equipment', equipment_id: 'q1', effective_from: '2025-01-01', rate: 90 }];
    const { container } = open('/setup/equipment-rates/set/PRIVATE');
    expect(await screen.findByRole('heading', { name: 'PRIVATE: All non-scale projects' })).toBeTruthy();
    expect(heads(container.querySelector('.hj-rate-grid table'))).toEqual(['Code', 'Description', 'Status', 'Equipment Type', 'Ownership Rate /hr', 'Operating Rate /hr', 'Total Rate /hr']);
    expect(screen.getByRole('button', { name: /Export to Excel/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Import Rates/ })).toBeTruthy();
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Total Rate for TR1' }), { target: { value: '80' } });
    fireEvent.change(screen.getByLabelText('Apply rate changes starting from'), { target: { value: '2026-12-14' } });
    fireEvent.click(screen.getByRole('button', { name: /Save/ }));
    await waitFor(() => expect(callsTo('rate_set_rate', 'insert')).toHaveLength(1));
    expect(arg(callsTo('rate_set_rate', 'insert')[0], 'insert')).toEqual([
      { rate_set_id: 'rs1', kind: 'equipment', pay_class_id: null, equipment_id: 'q2', shift: 1, effective_from: '2026-12-14', rate: 80, ot_rate: null, fringe: null, ownership_rate: null, operating_rate: null },
    ]);
  });

  it('global EQUIP: Ownership + Operating fill Total; saves equipment_rate in place and the split setting (E3)', async () => {
    open('/setup/equipment-rates/set/EQUIP');
    expect(await screen.findByRole('heading', { name: 'EQUIP: All equipment' })).toBeTruthy();
    expect([...screen.getByRole('combobox', { name: 'VIEWING CURRENT RATES' }).options].map((o) => o.textContent)).toEqual(['Current']);
    expect(screen.queryByLabelText('Apply rate changes starting from')).toBeNull();
    expect(screen.getByRole('spinbutton', { name: 'Total Rate for EX1' }).value).toBe('95.00');
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Ownership Rate for EX1' }), { target: { value: '40' } });
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Operating Rate for EX1' }), { target: { value: '60' } });
    expect(screen.getByRole('spinbutton', { name: 'Total Rate for EX1' }).value).toBe('100.00');
    fireEvent.click(screen.getByRole('button', { name: /Save/ }));
    await waitFor(() => expect(callsTo('equipment_rate', 'upsert')).toHaveLength(1));
    expect(arg(callsTo('equipment_rate', 'upsert')[0], 'upsert')).toEqual([{ equipment_id: 'q1', hourly_rate: 100, source: 'manual' }]);
    await waitFor(() => expect(callsTo('setting', 'upsert')).toHaveLength(1));
    expect(arg(callsTo('setting', 'upsert')[0], 'upsert')).toEqual([{ key: 'equipment_rate_split', value: { EQUIP: { EX1: { own: 40, op: 60 } } } }]);
  });

  it('Copy makes "<code> COPY" with the equipment rows (E5)', async () => {
    open('/setup/equipment-rates/set/EQUIP');
    fireEvent.click(await screen.findByRole('button', { name: /Copy/ }));
    await waitFor(() => expect(callsTo('rate_set', 'insert')).toHaveLength(1));
    expect(arg(callsTo('rate_set', 'insert')[0], 'insert')).toMatchObject({ name: 'EQUIP COPY' });
    await waitFor(() => expect(callsTo('rate_set_rate', 'insert')).toHaveLength(1));
    expect(arg(callsTo('rate_set_rate', 'insert')[0], 'insert')).toEqual([expect.objectContaining({ kind: 'equipment', equipment_id: 'q1', rate: 95 })]);
  });
});

describe('F1, F2 · Vendors and Library Materials', () => {
  it('Vendor List: DataTables, no Show select, inactive only when searched, Edit opens the modal', async () => {
    data.setting.push({ key: 'vendor_extras', value: { V1: { phone: '859-555-0100' } } });
    const { container } = open('/setup/vendors');
    await screen.findByText('Hinkle Contracting');
    expect(screen.getByText('859-555-0100')).toBeTruthy();
    expect(heads(container.querySelector('.hj-setup-grid table'))).toEqual(['Name', 'Description', 'Address', 'Phone']);
    expect(screen.queryByRole('combobox', { name: 'Show active or inactive' })).toBeNull();
    expect(screen.getByText(/Showing 1 to \d+ of \d+ entries/)).toBeTruthy();
    expect(screen.queryByText('Old Quarry Supply')).toBeNull();
    fireEvent.change(screen.getByLabelText(/Search/), { target: { value: 'Quarry' } });
    expect(await screen.findByText('Old Quarry Supply')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Search/), { target: { value: '' } });
    fireEvent.click(screen.getAllByRole('button', { name: /Edit/ })[0]);
    const dlg = await screen.findByRole('dialog');
    expect(within(dlg).getByRole('textbox', { name: 'Phone' }).value).toBe('859-555-0100');
    fireEvent.change(within(dlg).getByRole('textbox', { name: 'Address' }), { target: { value: '1 Main St' } });
    fireEvent.click(within(dlg).getByRole('button', { name: 'Save' }));
    // vendor.description / address / phone columns; the legacy phone is carried into the column.
    await waitFor(() => expect(callsTo('vendor', 'update')).toHaveLength(1));
    expect(arg(callsTo('vendor', 'update')[0], 'update')).toMatchObject({ vendor_no: 'V1', phone: '859-555-0100', address: '1 Main St', description: null });
    expect(callsTo('setting', 'upsert')).toHaveLength(0);
  });

  it('Library Materials: HeavyBid code, filter text, Import in the ⋯ menu', async () => {
    open('/setup/materials');
    expect(await screen.findByText('HB-9')).toBeTruthy();
    expect(materialHeavyBid({ source: 'manual', external_id: 'X' })).toBe('');
    expect(materialFilterText('active', [])).toBe('No filters applied');
    expect(materialFilterText('active', ['Material'])).toBe('Active, Material');
    fireEvent.click(screen.getByRole('button', { name: 'More material actions' }));
    expect(screen.getByRole('menuitem', { name: /Import Materials/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /FILTERS/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Material' }));
    expect(screen.getByRole('button', { name: /FILTERS/ }).textContent).toContain('Active, Material');
  });
});

describe('Pass B pages: every route renders, no AI text, no embedded maps', () => {
  const routes = [
    ...setupPages().map((p) => `/setup/${p.slug}`),
    '/setup/employee-rates/set/PRIVATE', '/setup/employee-rates/set/GLOBAL',
    '/setup/equipment-rates/set/EQUIP', '/setup/equipment-rates/set/PRIVATE',
    '/setup/employee-tm-rates/set/Standard%20T%26M', '/setup/equipment-tm-rates/set/Standard%20T%26M',
  ];
  it.each(routes)('%s', async (path) => {
    const { container, unmount } = open(path);
    await waitFor(() => expect(container.querySelector('h1')).toBeTruthy());
    await new Promise((r) => setTimeout(r, 0));
    const text = container.textContent;
    expect(text).not.toMatch(/\bAI\b/);
    expect(text).not.toMatch(/ask anything/i);
    expect(text).not.toMatch(/HCSS AI/);
    expect(container.querySelector('iframe')).toBeNull();
    unmount();
  });
});
