// Field App Repair Requests and Truck Orders: native /field screens on the desktop tables.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';

const state = vi.hoisted(() => ({ tables: {}, session: null, db: null }));
vi.mock('../../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../../test/fakeDb.js');
  state.db = makeFakeDb(state.tables);
  return { db: state.db, must: ({ data, error }) => { if (error) throw error; return data; }, friendly: (e) => String(e?.message || e), rpc: async () => null, configured: true };
});
vi.mock('../../../lib/session.jsx', () => ({ useSession: () => state.session, SessionProvider: ({ children }) => children }));

const kit = await import('./kit.jsx');
const { default: FieldApp } = await import('../FieldApp.jsx');
const { resetFleet } = await import('../FieldRequestsCommon.jsx');
const fieldOps = await import('../../../lib/fieldOps.js');

const REPAIRS = [
  { id: 'r1', equipment_id: 'e1', equipment_no: '412', job_number: '100800', problem: 'Hydraulic leak on the boom', priority: 'down', status: 'open', reported_by: kit.ME.email, reported_at: '2026-12-10T12:00:00Z' },
  { id: 'r2', equipment_id: null, equipment_no: '77', job_number: '100800', problem: 'Seat torn', priority: 'low', status: 'done', reported_by: kit.ME.email, reported_at: '2026-12-01T12:00:00Z', closed_by: 'shop@allen.test', closed_at: '2026-12-02T12:00:00Z' },
];
const TRUCKS = [
  { id: 't1', job_number: '100800', order_date: '2026-12-11', needed_at: '2026-12-11T12:00:00Z', plant_site: 'Lexington', mix_code: 'SURF 9.5', tons: 400, truck_count: 12, hauler: 'Allenco', status: 'requested', requested_by: kit.ME.email },
  { id: 't2', job_number: '100800', order_date: '2026-12-12', needed_at: null, tons: 100, truck_count: 4, status: 'confirmed', requested_by: 'other@allen.test', confirmed_by: kit.OFFICE.email },
];
const FLEET = [{ id: 'e1', equipment_no: '412', description: 'CAT 140 Grader' }, { id: 'e2', equipment_no: '518', description: 'Roller' }];

const byId = (rows) => (ops) => {
  const id = ops.find((o) => o[0] === 'eq' && o[1] === 'id');
  return id ? rows.filter((r) => r.id === id[2]) : rows;
};
const writes = (table, op) => state.db.calls.filter((c) => c.table === table && c.ops.some((o) => o[0] === op));
const lastWrite = (table, op) => { const w = writes(table, op); return w[w.length - 1]?.ops; };
const arg = (ops, name) => ops.find((o) => o[0] === name);

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  resetFleet();
  state.db.calls.length = 0;
  kit.resetTables(state, [kit.card()]);
  Object.assign(state.tables, { equipment_repair_request: byId(REPAIRS), truck_order: byId(TRUCKS), equipment: FLEET });
  state.session = kit.session(kit.ME);
  kit.pickJob();
});

describe('Work Plan Planning tiles', () => {
  it('Repair Requests and Truck Orders are back under Planning, inside the Field App', async () => {
    await kit.renderField('/field', FieldApp);
    const planning = within(await screen.findByRole('region', { name: 'Planning' })).getAllByRole('link');
    expect(planning.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Repair Requests', '/field/repair-requests'], ['Truck Orders', '/field/truck-orders'], ['Job Notes', '/field/job-notes'],
      ['Crew Schedule', '/field/schedule'], ['QC Tests', '/field/qc'], ['Fleet', '/field/fleet'],
      ['Bid Items & Specs', '/field/bid-items'], ['Field References', '/field/references'],
    ]);
    fireEvent.click(screen.getByRole('link', { name: 'Repair Requests' }));
    expect(await screen.findByRole('heading', { name: 'Repair Requests' })).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toBe('/field/repair-requests');
  });
});

describe('/field/repair-requests', () => {
  it('shows < Home, the job and the open requests from equipment_repair_request', async () => {
    await kit.renderField('/field/repair-requests', FieldApp);
    expect(await screen.findByText('Hydraulic leak on the boom')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Home/ }).getAttribute('href')).toBe('/field');
    expect(screen.getByTestId('job-context').textContent).toBe('Job 100800 (ALLENCO TRUCKING)');
    expect(screen.getByText('412 CAT 140 Grader')).toBeTruthy();
    expect(screen.getByText('Down (not running)')).toBeTruthy();
    expect(screen.queryByText('Seat torn')).toBeNull();
    // Same query as the desktop page: newest first, filtered to the job.
    const q = state.db.calls.find((c) => c.table === 'equipment_repair_request').ops;
    expect(arg(q, 'order')).toEqual(['order', 'reported_at', { ascending: false }]);
    expect(arg(q, 'eq')).toEqual(['eq', 'job_number', '100800']);
    fireEvent.click(within(screen.getByRole('tablist', { name: 'Show' })).getByRole('tab', { name: 'All' }));
    expect(await screen.findByText('Seat torn')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('tablist', { name: 'Jobs' })).getByRole('tab', { name: 'All Jobs' }));
    await waitFor(() => expect(screen.getByTestId('job-context').textContent).toBe('All Jobs'));
  });

  it('creates a request with a unit from the whole fleet (read past 1,000 rows)', async () => {
    const big = Array.from({ length: 1005 }, (_, i) => ({ id: `u${i}`, equipment_no: String(1000 + i), description: `Unit ${i}` }));
    state.tables.equipment = (ops) => { const r = arg(ops, 'range'); return r ? big.slice(r[1], r[2] + 1) : big.slice(0, 1000); };
    await kit.renderField('/field/repair-requests/new', FieldApp);
    expect(await screen.findByRole('heading', { name: 'New Repair Request' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Send to the shop' }));
    expect(await screen.findByText('Pick the unit or type its number.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Unit: / }));
    const sheet = screen.getByRole('dialog', { name: 'Select Unit' });
    await waitFor(() => expect(within(sheet).getByText('1005 units')).toBeTruthy());
    fireEvent.change(within(sheet).getByRole('searchbox', { name: 'Search units' }), { target: { value: '2004' } });
    fireEvent.click(within(sheet).getByRole('button', { name: /2004/ }));
    expect(screen.getByRole('button', { name: 'Unit: 2004 Unit 1004' })).toBeTruthy();
    fireEvent.click(within(screen.getByRole('tablist', { name: 'Priority' })).getByRole('tab', { name: 'Down (not running)' }));
    fireEvent.change(screen.getByRole('textbox', { name: "What's wrong" }), { target: { value: '  Blown hose  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send to the shop' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/field/repair-requests'));
    expect(arg(lastWrite('equipment_repair_request', 'insert'), 'insert')[1]).toEqual({
      equipment_id: 'u1004', equipment_no: '2004', priority: 'down', problem: 'Blown hose', job_number: '100800',
    });
  });

  it('the reporter opens an open request and updates it', async () => {
    await kit.renderField('/field/repair-requests', FieldApp);
    fireEvent.click(await screen.findByRole('button', { name: /Hydraulic leak/ }));
    expect(await screen.findByRole('heading', { name: 'Repair Request' })).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toBe('/field/repair-requests/r1');
    expect(screen.getByRole('link', { name: /Repair Requests/ }).getAttribute('href')).toBe('/field/repair-requests');
    fireEvent.change(screen.getByRole('textbox', { name: "What's wrong" }), { target: { value: 'Hydraulic leak, now worse' } });
    fireEvent.click(within(screen.getByRole('tablist', { name: 'Priority' })).getByRole('tab', { name: 'High' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/field/repair-requests'));
    const ops = lastWrite('equipment_repair_request', 'update');
    expect(arg(ops, 'update')[1]).toEqual({ equipment_id: 'e1', equipment_no: '412', priority: 'high', problem: 'Hydraulic leak, now worse', job_number: '100800' });
    expect(arg(ops, 'eq')).toEqual(['eq', 'id', 'r1']);
  });

  it('the reporter can only cancel an open request', async () => {
    await kit.renderField('/field/repair-requests/r1', FieldApp);
    const steps = await screen.findByRole('group', { name: 'Change status' });
    expect(within(steps).getAllByRole('button').map((b) => b.textContent)).toEqual(['Cancel']);
    fireEvent.click(within(steps).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/field/repair-requests'));
    expect(arg(lastWrite('equipment_repair_request', 'update'), 'update')[1]).toMatchObject({ status: 'cancelled', closed_by: kit.ME.email });
  });

  it('the shop moves a request along and saves shop notes with it', async () => {
    state.session = kit.session(kit.OFFICE);
    await kit.renderField('/field/repair-requests/r1', FieldApp);
    const steps = await screen.findByRole('group', { name: 'Change status' });
    expect(within(steps).getAllByRole('button').map((b) => b.textContent)).toEqual(['Acknowledge', 'Start', 'Done', 'Cancel']);
    fireEvent.change(screen.getByRole('textbox', { name: 'Shop notes' }), { target: { value: 'Parts ordered' } });
    fireEvent.click(within(steps).getByRole('button', { name: 'Acknowledge' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/field/repair-requests'));
    expect(arg(lastWrite('equipment_repair_request', 'update'), 'update')[1]).toEqual({ status: 'acknowledged', closed_at: null, closed_by: null, shop_notes: 'Parts ordered' });
  });

  it('a closed request is read only for the reporter', async () => {
    await kit.renderField('/field/repair-requests/r2', FieldApp);
    expect(await screen.findByText('Seat torn')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: "What's wrong" })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Change status' })).toBeNull();
  });
});

describe('/field/truck-orders', () => {
  it('shows < Home and the orders from truck_order for the job from the field date', async () => {
    await kit.renderField('/field/truck-orders', FieldApp);
    expect(await screen.findByText(/400 tons · 12 trucks · Mix SURF 9.5/)).toBeTruthy();
    expect(screen.getByRole('link', { name: /Home/ }).getAttribute('href')).toBe('/field');
    expect(screen.getByTestId('job-context').textContent).toBe('Job 100800 (ALLENCO TRUCKING)');
    expect(screen.getByTestId('truck-totals').textContent).toBe('2 orders · 500 tons · 16 trucks');
    const q = state.db.calls.find((c) => c.table === 'truck_order').ops;
    expect(arg(q, 'gte')).toEqual(['gte', 'order_date', kit.today()]);
    expect(arg(q, 'eq')).toEqual(['eq', 'job_number', '100800']);
    fireEvent.click(within(screen.getByRole('tablist', { name: 'Show' })).getByRole('tab', { name: 'All Open' }));
    await waitFor(() => expect(arg(state.db.calls.filter((c) => c.table === 'truck_order').pop().ops, 'in')).toEqual(['in', 'status', ['requested', 'confirmed']]));
  });

  it('creates a truck order with the desktop columns', async () => {
    await kit.renderField('/field/truck-orders', FieldApp);
    fireEvent.click(await screen.findByRole('button', { name: 'New Order' }));
    expect(await screen.findByRole('heading', { name: 'New Truck Order' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Place order' }));
    expect(await screen.findByText('Enter tons, trucks or both.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-14' } });
    fireEvent.change(screen.getByLabelText('First load'), { target: { value: '06:30' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Plant' }), { target: { value: 'Winchester' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Mix' }), { target: { value: 'BASE 1' } });
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Tons' }), { target: { value: '250' } });
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Trucks' }), { target: { value: '8' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Hauler' }), { target: { value: 'Allenco' } });
    fireEvent.click(screen.getByRole('button', { name: 'Place order' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/field/truck-orders'));
    const expected = fieldOps.truckRow({ order_date: '2026-12-14', time: '06:30', phase_code: '', plant_site: 'Winchester', mix_code: 'BASE 1', tons: '250', truck_count: '8', hauler: 'Allenco', notes: '' }, '100800').row;
    expect(arg(lastWrite('truck_order', 'insert'), 'insert')[1]).toEqual(expected);
    expect(expected).toMatchObject({ job_number: '100800', order_date: '2026-12-14', tons: 250, truck_count: 8, phase_code: null, notes: null });
  });

  it('the requester opens a requested order and updates it', async () => {
    await kit.renderField('/field/truck-orders', FieldApp);
    fireEvent.click(await screen.findByRole('button', { name: /400 tons/ }));
    expect(await screen.findByRole('heading', { name: 'Truck Order' })).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toBe('/field/truck-orders/t1');
    expect(screen.getByRole('spinbutton', { name: 'Tons' }).value).toBe('400');
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Tons' }), { target: { value: '450' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/field/truck-orders'));
    const ops = lastWrite('truck_order', 'update');
    expect(arg(ops, 'update')[1]).toMatchObject({ job_number: '100800', order_date: '2026-12-11', tons: 450, truck_count: 12, plant_site: 'Lexington', mix_code: 'SURF 9.5', hauler: 'Allenco' });
    expect(arg(ops, 'eq')).toEqual(['eq', 'id', 't1']);
  });

  it("someone else's confirmed order is read only for a foreman", async () => {
    await kit.renderField('/field/truck-orders/t2', FieldApp);
    expect(await screen.findByText(/Confirmed by/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.queryByRole('spinbutton', { name: 'Tons' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Change status' })).toBeNull();
  });

  it('the office confirms an order', async () => {
    state.session = kit.session(kit.OFFICE);
    await kit.renderField('/field/truck-orders/t1', FieldApp);
    const steps = await screen.findByRole('group', { name: 'Change status' });
    expect(within(steps).getAllByRole('button').map((b) => b.textContent)).toEqual(['Confirm', 'Cancel']);
    fireEvent.click(within(steps).getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/field/truck-orders'));
    expect(arg(lastWrite('truck_order', 'update'), 'update')[1]).toEqual({ status: 'confirmed', confirmed_by: kit.OFFICE.email });
  });
});

describe('shared request rules (fieldOps)', () => {
  it('canEditRepair / canEditTruck follow the database policies', () => {
    expect(fieldOps.canEditRepair(null)).toBe(true);
    expect(fieldOps.canEditRepair({ status: 'open', reported_by: 'A@x' }, { email: 'a@x' })).toBe(true);
    expect(fieldOps.canEditRepair({ status: 'acknowledged', reported_by: 'a@x' }, { email: 'a@x' })).toBe(false);
    expect(fieldOps.canEditRepair({ status: 'done', reported_by: 'b@x' }, { isShop: true })).toBe(true);
    expect(fieldOps.canEditTruck({ status: 'requested', requested_by: 'a@x' }, { email: 'a@x' })).toBe(true);
    expect(fieldOps.canEditTruck({ status: 'confirmed', requested_by: 'a@x' }, { email: 'a@x' })).toBe(false);
    expect(fieldOps.canEditTruck({ status: 'filled' }, { isOffice: true })).toBe(true);
  });
  it('repairRow / truckRow / move patches', () => {
    expect(fieldOps.validateRepair({ equipment_no: ' ', problem: 'x' })).toBe('Pick the unit or type its number.');
    expect(fieldOps.validateRepair({ equipment_no: '9', problem: ' ' })).toBe('Describe the problem.');
    expect(fieldOps.repairRow({ equipment_no: ' 9 ', problem: ' Flat ', priority: 'high' })).toEqual({ equipment_id: null, equipment_no: '9', priority: 'high', problem: 'Flat', job_number: null });
    expect(fieldOps.truckRow({ order_date: '2026-12-11', tons: '1' }, '').error).toBe('Pick the job.');
    expect(fieldOps.truckRow({ order_date: '2026-12-11', tons: '-1' }, 'J').error).toMatch(/0 or more/);
    expect(fieldOps.truckRow({ order_date: '2026-12-11', truck_count: '1.5' }, 'J').error).toMatch(/whole number/);
    expect(fieldOps.repairMovePatch('open', 'a@x')).toEqual({ status: 'open', closed_at: null, closed_by: null });
    expect(fieldOps.repairMovePatch('done', 'a@x', ' ')).toMatchObject({ status: 'done', closed_by: 'a@x', shop_notes: null });
    expect(fieldOps.truckMovePatch('filled', 'a@x')).toEqual({ status: 'filled' });
    expect(fieldOps.localTime(null)).toBe('');
  });
});
