import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

// Database Pass: settings JSON moved into real columns. Each column is read first, the old
// setting only when the column is empty, and saves write the column (never the setting).
const data = {};
const session = { isAdmin: true, isOffice: true, settings: {} };
const BASE = () => ({
  setting: [{ key: 'pay_week_start', value: 1 }],
  pay_class: [
    { id: 'pc1', code: 'OP1', description: 'Operator', accounting_code: '6100', union_code: 'L-181', active: true, source: 'manual' },
    { id: 'pc2', code: 'LAB', description: 'Laborer', accounting_code: '6200', union_code: null, active: true, source: 'manual' },
  ],
  equipment: [
    { id: 'q1', equipment_no: 'EX1', description: 'Excavator', category: 'Excavators', is_rental: true, active: true, source: 'manual' },
    { id: 'q2', equipment_no: 'TR1', description: 'Truck', category: 'Trucks', is_rental: false, active: true, source: 'manual' },
  ],
  vendor: [{ id: 'v1', vendor_no: 'V1', name: 'Hinkle Contracting', description: 'Aggregates', address: '1 Main St', phone: '859-555-0100', active: true, source: 'manual' }],
  cost_adjustment: [{ id: 'ca1', name: 'SUBSISTENCE', applies_to: 'labor', method: 'per_hour', amount: 5, sort: 1, description: 'Per diem', cost_code: '9100', active: true }],
  hour_code: [
    { id: 'h2', code: 'W', description: 'Weather', paid: false, sort: 20, active: true, affects_labor_cost: false, affects_total_hours: true, affects_approvals: true, affects_overtime: false, affects_productivity: true, applies_to_equipment: true, equipment_cost: 'Operating Rate' },
  ],
  signoff_question: [
    { id: 'q1', prompt: 'Were you injured today?', sort: 10, active: true, answer_type: 'yesno' },
    { id: 'q2', prompt: 'Anything to report?', sort: 20, active: true, answer_type: 'free' },
  ],
  v_jobs: [{ job_number: '226436', job_name: 'US 60 Resurfacing', on_monday_report: true }],
  job_setup: [{ job_number: '226436', warning_template: 'wt-001', premium_factor: 1, extra: {} }],
  tag: [],
  rate_set: [],
  rate_set_rate: [],
  workers_comp: [],
  department: [],
});

vi.mock('../../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../../test/fakeDb.js');
  return { db: makeFakeDb(data), must: ({ data: d, error }) => { if (error) throw error; return d; }, friendly: (e) => String(e?.message || e), configured: true, rpc: async () => null };
});
vi.mock('../../../lib/session.jsx', () => ({ useSession: () => ({ weekStart: 1, ...session, profile: { email: 'a@x.com', display_name: 'A' }, reload() {} }) }));
vi.mock('../../../lib/capabilities.js', async (orig) => ({ ...(await orig()), useMyCapabilities: () => ({ loading: false, isOffice: true, isSafety: true, isAdmin: true }) }));

const { db } = await import('../../../lib/supabase.js');
const { default: Setup } = await import('../Setup.jsx');
const { TABLES, RATE_TABLES, gridColumns, isRental } = await import('../../Admin.jsx');
const { equipmentCost } = await import('../HourCodes.jsx');
const { answerTypeOf } = await import('../Preferences.jsx');
const { default: SignoffTab, isFreeQuestion, freeAnswerRow } = await import('../../card/SignoffTab.jsx');

const open = (path) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/setup/:slug" element={<Setup />} />
    </Routes>
  </MemoryRouter>,
);
const callsTo = (table, op) => db.calls.filter((c) => c.table === table && (!op || c.ops.some(([o]) => o === op)));
const arg = (call, op) => call.ops.find(([o]) => o === op)?.[1];

beforeEach(() => {
  for (const k of Object.keys(data)) delete data[k];
  Object.assign(data, BASE());
  db.calls.length = 0;
  localStorage.clear();
  session.settings = {};
});

describe('column first, old setting as fallback (pure)', () => {
  it('pay_class.union_code', () => {
    const cols = gridColumns(TABLES.pay_class, { $s: { pay_class_union: { OP1: 'OLD', LAB: 'L-369' } } });
    const get = cols.find((c) => c.key === 'union_code').get;
    expect(get(data.pay_class[0])).toBe('L-181'); // column wins
    expect(get(data.pay_class[1])).toBe('L-369'); // empty column → setting
    expect(TABLES.pay_class.fields.map((f) => f.k)).toContain('union_code');
  });

  it('equipment.is_rental', () => {
    const refs = { $s: { equipment_rental: ['TR1', 'XX9'] } };
    expect(isRental(data.equipment[0], refs)).toBe(true);
    expect(isRental(data.equipment[1], refs)).toBe(false); // false column beats the old list
    expect(isRental({ equipment_no: 'XX9' }, refs)).toBe(true); // no column → old list
    expect(TABLES.equipment.fields.find((f) => f.k === 'is_rental').type).toBe('bool');
  });

  it('vendor.description / address / phone', () => {
    const refs = { $s: { vendor_extras: { V1: { phone: 'OLD' }, V2: { phone: '555-0199' } } } };
    const cols = gridColumns(TABLES.vendor, refs);
    expect(cols.find((c) => c.key === 'phone').get(data.vendor[0])).toBe('859-555-0100');
    expect(cols.find((c) => c.key === 'phone').get({ vendor_no: 'V2', phone: null })).toBe('555-0199');
    expect(cols.find((c) => c.key === 'description').get(data.vendor[0])).toBe('Aggregates');
  });

  it('cost_adjustment.description / cost_code', () => {
    const cols = gridColumns(RATE_TABLES.cost_adjustment, { $s: { cost_adjustment_meta: { SUBSISTENCE: { description: 'OLD', cost_code: '1' } } } });
    expect(cols.find((c) => c.key === 'description').get(data.cost_adjustment[0])).toBe('Per diem');
    expect(cols.find((c) => c.key === 'assigned_cost_code').get(data.cost_adjustment[0])).toBe('9100');
    expect(cols.find((c) => c.key === 'assigned_cost_code').get({ name: 'SUBSISTENCE' })).toBe('1');
  });

  it('hour_code.equipment_cost', () => {
    expect(equipmentCost({ W: 'Ownership Rate' }, 'W', { equipment_cost: 'Operating Rate' })).toBe('Operating Rate');
    expect(equipmentCost({ W: 'Ownership Rate' }, 'W', { equipment_cost: null })).toBe('Ownership Rate');
    expect(equipmentCost({}, 'W', {})).toBe('Total Rate');
  });

  it('signoff_question.answer_type and card_signoff.answer_text', () => {
    expect(answerTypeOf({ id: 'a', answer_type: 'free' }, {})).toBe('free');
    expect(answerTypeOf({ id: 'a', answer_type: 'yesno' }, { a: 'free' })).toBe('yesno');
    expect(answerTypeOf({ id: 'a' }, { a: 'free' })).toBe('free');
    expect(isFreeQuestion({ id: 'a', answer_type: 'free' })).toBe(true);
    expect(isFreeQuestion({ id: 'a' }, { a: 'free' })).toBe(true);
    expect(freeAnswerRow('  Saw a leak ')).toEqual({ answer: 'yes', answer_text: 'Saw a leak' });
    expect(freeAnswerRow('  ')).toBeNull();
  });
});

describe('screens write the columns', () => {
  it('Equipment: Rental box reads is_rental and unchecking saves is_rental false', async () => {
    session.settings = {};
    open('/setup/equipment');
    const box = await screen.findByRole('checkbox', { name: 'Rental for EX1' });
    expect(box.checked).toBe(true);
    expect(screen.getByRole('checkbox', { name: 'Rental for TR1' }).checked).toBe(false);
    fireEvent.click(box);
    await waitFor(() => expect(callsTo('equipment', 'update')).toHaveLength(1));
    expect(arg(callsTo('equipment', 'update')[0], 'update')).toEqual({ is_rental: false });
    expect(callsTo('setting', 'upsert')).toHaveLength(0);
  });

  it('Pay Classes: the edit modal shows union_code and saves it', async () => {
    open('/setup/pay-classes');
    expect(await screen.findByText('L-181')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: /Details/ })[1]); // OP1 (sorted LAB, OP1)
    const dlg = await screen.findByRole('dialog');
    const box = within(dlg).getByRole('textbox', { name: 'Union code' });
    expect(box.value).toBe('L-181');
    fireEvent.change(box, { target: { value: 'L-182' } });
    fireEvent.click(within(dlg).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(callsTo('pay_class', 'update')).toHaveLength(1));
    expect(arg(callsTo('pay_class', 'update')[0], 'update')).toMatchObject({ union_code: 'L-182' });
  });

  it('Cost Adjustments: description and assigned cost code save to the columns', async () => {
    open('/setup/cost-adjustments');
    expect(await screen.findByText('Per diem')).toBeTruthy();
    expect(screen.getByText('9100')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: /Details|Edit/ })[0]);
    const dlg = await screen.findByRole('dialog');
    fireEvent.change(within(dlg).getByRole('textbox', { name: 'Assigned cost code' }), { target: { value: '9200' } });
    fireEvent.click(within(dlg).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(callsTo('cost_adjustment', 'update')).toHaveLength(1));
    expect(arg(callsTo('cost_adjustment', 'update')[0], 'update')).toMatchObject({ description: 'Per diem', cost_code: '9200' });
    expect(callsTo('setting', 'upsert')).toHaveLength(0);
  });

  it('Hour codes: Equipment Cost shows the column and an edit saves equipment_cost', async () => {
    open('/setup/hour-codes');
    fireEvent.click(screen.getByRole('tab', { name: 'Equipment' }));
    const table = await screen.findByRole('table', { name: 'Equipment hour codes' });
    expect(await within(table).findByText('Operating Rate')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit W' }));
    const dlg = screen.getByRole('dialog');
    expect(within(dlg).getByRole('combobox', { name: 'Equipment Cost' }).value).toBe('Operating Rate');
    fireEvent.change(within(dlg).getByRole('combobox', { name: 'Equipment Cost' }), { target: { value: 'None' } });
    fireEvent.click(within(dlg).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(callsTo('hour_code', 'update')).toHaveLength(1));
    expect(arg(callsTo('hour_code', 'update')[0], 'update')).toMatchObject({ equipment_cost: 'None' });
    expect(callsTo('setting', 'upsert')).toHaveLength(0);
  });

  it('Signature Questions: Free-form comes from answer_type; switching back saves answer_type yesno', async () => {
    open('/setup/preferences?tab=signatures');
    await screen.findByRole('textbox', { name: 'Question 2' });
    const free = screen.getAllByRole('radio', { name: 'Free-form' });
    expect(free[1].checked).toBe(true);
    fireEvent.click(screen.getAllByRole('radio', { name: 'Yes/No' })[1]);
    fireEvent.click(screen.getAllByRole('button', { name: /Save/ })[0]);
    await waitFor(() => expect(callsTo('signoff_question', 'update')).toHaveLength(1));
    expect(arg(callsTo('signoff_question', 'update')[0], 'update')).toEqual({ answer_type: 'yesno' });
    expect(callsTo('setting', 'upsert')).toHaveLength(0);
  });

  it('Time Card Warnings: job assignment reads and writes field.job_setup', async () => {
    open('/setup/preferences?tab=warnings');
    expect(await screen.findByText(/Applied to 1 job/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /View\/select jobs/ }));
    const dlg = screen.getByRole('dialog');
    expect(within(dlg).getByText('226436')).toBeTruthy();
    fireEvent.click(within(dlg).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(callsTo('job_setup', 'upsert')).toHaveLength(1));
    const rows = arg(callsTo('job_setup', 'upsert')[0], 'upsert');
    expect(rows).toEqual([expect.objectContaining({ job_number: '226436', warning_template: null, updated_by: 'a@x.com' })]);
    expect(callsTo('setting', 'upsert').filter((c) => arg(c, 'upsert')?.[0]?.key === 'job_setup')).toHaveLength(0);
  });
});

describe('card sign-off free-form answers', () => {
  const full = () => ({
    card: { id: 'C1' },
    emps: [{ id: 'CE1', employee: { first_name: 'Tom', last_name: 'Reed' } }],
    signs: [],
  });
  const refs = { questions: [data.signoff_question?.[0] || { id: 'q1', prompt: 'Were you injured today?', answer_type: 'yesno' }, { id: 'q2', prompt: 'Anything to report?', answer_type: 'free' }] };

  it('a free question takes text and saves card_signoff.answer_text', async () => {
    data.card_signoff = [{ id: 'S1', card_employee_id: 'CE1', question_id: 'q2', answer: 'yes', answer_text: 'Saw a leak' }];
    render(<SignoffTab full={full()} refs={refs} editable setErr={() => {}} />);
    const box = screen.getByRole('textbox', { name: /Anything to report\? answer for/ });
    fireEvent.change(box, { target: { value: 'Saw a leak' } });
    fireEvent.blur(box);
    await waitFor(() => expect(callsTo('card_signoff', 'insert')).toHaveLength(1));
    expect(arg(callsTo('card_signoff', 'insert')[0], 'insert')).toEqual({ card_id: 'C1', card_employee_id: 'CE1', question_id: 'q2', answer: 'yes', answer_text: 'Saw a leak' });
    // The yes/no question keeps its Yes / No / Waived buttons.
    expect(screen.getByRole('button', { name: 'No' })).toBeTruthy();
  });

  it('read-only cards show the written answer', () => {
    const f = full();
    f.signs = [{ id: 'S1', card_employee_id: 'CE1', question_id: 'q2', answer: 'yes', answer_text: 'Saw a leak' }];
    render(<SignoffTab full={f} refs={refs} editable={false} setErr={() => {}} />);
    expect(screen.getByText('Saw a leak')).toBeTruthy();
  });
});
