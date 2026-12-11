import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const data = {
  app_user_capability: [],
  employee: [{ id: 'e1', employee_no: '101', first_name: 'Tom', last_name: 'Reed' }],
  equipment: [{ id: 'q1', equipment_no: '401', description: 'Cat 320 excavator', category: 'Excavator' }],
  equipment_repair_request: [
    { id: 'r1', equipment_id: 'q1', equipment_no: '401', job_number: '226436', problem: 'Hydraulic leak', priority: 'down', status: 'open', reported_by: 'me@x.com', reported_at: '2026-12-10T12:00:00Z' },
  ],
  truck_order: [{ id: 't1', job_number: '226436', order_date: '2026-12-10', tons: 400, truck_count: 12, status: 'requested', requested_by: 'me@x.com' }],
  safety_form_template: [{ id: 'f1', kind: 'jsa', name: 'Daily JSA', version: 1, active: true, fields: [
    { key: 'ppe', label: 'PPE checked', type: 'yesno', required: true },
    { key: 'notes', label: 'Notes', type: 'textarea' },
  ] }],
  safety_form: [],
  safety_bonus_record: [{ id: 'b1', employee_id: 'e1', period_start: '2026-10-01', period_end: '2026-12-31', rule: 'No recordables', amount: 250, status: 'pending' }],
  alert_rule: [{ id: 'a1', name: 'Down units', kind: 'equipment_breakdown', active: true, notify: { emails: ['shop@x.com'] } }],
  alert_event: [{ id: 'ev1', rule_id: 'a1', kind: 'equipment_breakdown', message: 'Unit 401 is down', triggered_at: '2026-12-10T12:00:00Z' }],
  tag: [],
  time_card: [],
  phase_group: [{ id: 'g1', name: 'Base', job_number: null, sort: 1 }],
  phase_group_code: [{ group_id: 'g1', code_pattern: '201*' }],
  rate_set: [{ id: 's1', name: 'KY prevailing wage', active: true }],
  rate_set_rate: [], rate_set_job: [], pay_class: [{ id: 'p1', code: 'LAB', description: 'Laborer' }],
  v_jobs: [],
};

const fake = { db: null };
const session = { isOffice: false, isAdmin: false, profile: { email: 'me@x.com', display_name: 'Me' } };
vi.mock('../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../test/fakeDb.js');
  fake.db = makeFakeDb(data);
  return { db: fake.db, must: ({ data: d, error }) => { if (error) throw error; return d; }, friendly: (e) => String(e?.message || e), configured: true };
});
vi.mock('../../lib/session.jsx', () => ({ useSession: () => session }));
vi.mock('../../lib/dates.js', async (orig) => ({ ...(await orig()), today: () => '2026-12-10' }));

const { default: Requests } = await import('../Requests.jsx');
const { default: Alerts } = await import('../Alerts.jsx');
const { default: Safety } = await import('../Safety.jsx');
const { default: PhaseGroups } = await import('../setup/PhaseGroups.jsx');
const { default: RateSets } = await import('../setup/RateSets.jsx');

const at = (path, route, el) => render(<MemoryRouter initialEntries={[path]}><Routes><Route path={route} element={el} /></Routes></MemoryRouter>);
const writes = (table, op) => fake.db.calls.filter((c) => c.table === table && c.ops.some((o) => o[0] === op));
const payload = (table, op) => writes(table, op)[0].ops.find((o) => o[0] === op)[1];

beforeEach(() => { fake.db.calls.length = 0; session.isOffice = false; session.isAdmin = false; data.app_user_capability = []; });

describe('Repair requests', () => {
  it('shows a down unit, lets the reporter cancel but not start it', async () => {
    at('/requests/repairs', '/requests/:tab?', <Requests />);
    expect(await screen.findByText('Hydraulic leak')).toBeTruthy();
    expect(screen.getByText('401 Cat 320 excavator')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(writes('equipment_repair_request', 'update')).toHaveLength(1));
    expect(payload('equipment_repair_request', 'update')).toMatchObject({ status: 'cancelled', closed_by: 'me@x.com' });
  });

  it('gives the shop the workflow buttons and sends a new report', async () => {
    data.app_user_capability = [{ capability: 'shop' }];
    at('/requests/repairs', '/requests/:tab?', <Requests />);
    expect(await screen.findByRole('button', { name: 'Start' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Report a problem' }));
    fireEvent.change(screen.getByLabelText('Unit'), { target: { value: 'q1' } });
    fireEvent.change(screen.getByLabelText("What's wrong"), { target: { value: 'Track tension' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send to the shop' }));
    await waitFor(() => expect(writes('equipment_repair_request', 'insert')).toHaveLength(1));
    expect(payload('equipment_repair_request', 'insert')).toMatchObject({ equipment_id: 'q1', equipment_no: '401', problem: 'Track tension', priority: 'normal' });
  });
});

describe('Truck orders', () => {
  it('lists orders and lets the office confirm', async () => {
    session.isOffice = true;
    at('/requests/trucks', '/requests/:tab?', <Requests />);
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(writes('truck_order', 'update')).toHaveLength(1));
    expect(payload('truck_order', 'update')).toEqual({ status: 'confirmed', confirmed_by: 'me@x.com' });
  });
});

describe('Safety forms and bonus', () => {
  it('fills a JSA and will not submit until required answers are in', async () => {
    // Old /safety/forms links land on Inspections; New Inspection › "Start a form" opens the JSA.
    at('/safety/forms', '/safety/*', <Safety />);
    fireEvent.click(await screen.findByRole('button', { name: 'New Inspection' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Daily JSA' }));
    await screen.findByRole('button', { name: 'Submit' });
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(await screen.findByText('Answer: PPE checked')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Fail'));
    expect(screen.getByRole('note').textContent).toContain('PPE checked');
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    await waitFor(() => expect(writes('safety_form', 'insert')).toHaveLength(1));
    expect(payload('safety_form', 'insert')).toMatchObject({ template_id: 'f1', kind: 'jsa', status: 'submitted', answers: { ppe: 'no' } });
  });

  it('sends a foreman away from the safety bonus page', async () => {
    at('/safety/bonus', '/safety/*', <Safety />);
    expect(await screen.findByRole('heading', { name: 'Safety Dashboard' })).toBeTruthy();
    expect(screen.queryByText('No recordables')).toBeNull();
  });

  it('shows bonus records to the office, read-only unless admin', async () => {
    session.isOffice = true;
    at('/safety/bonus', '/safety/*', <Safety />);
    expect(await screen.findByText('No recordables')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add bonus record' })).toBeNull();
  });
});

describe('Alerts', () => {
  it('lists alerts, marks one seen and runs the checks for a day', async () => {
    session.isOffice = true;
    render(<Alerts />);
    expect(await screen.findByText('Unit 401 is down')).toBeTruthy();
    expect(screen.getByText('Notify: shop@x.com')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Mark seen' }));
    await waitFor(() => expect(writes('alert_event', 'update')).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'Run checks' }));
    await waitFor(() => expect(writes('equipment_repair_request', 'select').length).toBeGreaterThan(0));
    expect(await screen.findByText(/Found 1/)).toBeTruthy();
  });
});

describe('Setup pages', () => {
  it('lists phase groups with their codes', async () => {
    session.isAdmin = true;
    render(<PhaseGroups />);
    expect(await screen.findByText('Base')).toBeTruthy();
    expect(screen.getByRole('cell', { name: '201*' })).toBeTruthy();
  });

  it('opens a rate set and checks a new rate', async () => {
    session.isAdmin = true;
    render(<MemoryRouter><RateSets /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Setup › Employees › Rates' }).getAttribute('href')).toBe('/setup/employee-rates');
    fireEvent.click(await screen.findByRole('button', { name: 'KY prevailing wage' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Add rate' }));
    expect(await screen.findByText('Pick a pay class. Enter a rate.')).toBeTruthy();
  });
});

describe('Time card: ground conditions and approval stages', () => {
  it('saves ground conditions from the card', async () => {
    const { GroundConditions } = await import('../CardEdit.jsx');
    const onSaved = vi.fn();
    render(<GroundConditions card={{ id: 'c1', ground_conditions: null }} editable onSaved={onSaved} setErr={() => {}} />);
    fireEvent.change(screen.getByRole('combobox', { name: 'Ground conditions' }), { target: { value: 'Wet' } });
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(payload('time_card', 'update')).toEqual({ ground_conditions: 'Wet' });
  });

  it('shows a superintendent the button for their stage only, and done stages as lines', async () => {
    const { StageLines, StageButtons } = await import('../CardEdit.jsx');
    const onSet = vi.fn();
    const card = { id: 'c1', status: 'submitted', pm_approved_by: 'pat.moore@x.com', pm_approved_at: '2026-12-07T11:35:00Z' };
    const me = { caps: ['superintendent'], isOffice: true, email: 'sup@x.com' };
    const { container } = render(<div><ul><StageLines card={card} me={me} names={{}} /></ul><StageButtons card={card} me={me} busy={false} onSet={onSet} /></div>);
    expect(container.textContent).toContain('PM approved by Pat Moore');
    expect(container.textContent).toContain('Monday, December 7, 2026 at 6:35 AM');
    expect(container.textContent).not.toMatch(/not yet|@/);
    expect(screen.queryByRole('button', { name: 'PM approve' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Superintendent approve' }));
    expect(onSet).toHaveBeenCalledWith(expect.objectContaining({ key: 'super' }));
  });
});
