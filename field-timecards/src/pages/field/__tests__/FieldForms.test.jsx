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

const kit = await import('./kit.jsx');
const { default: FieldApp } = await import('../FieldApp.jsx');

const T = kit.today();
const TPL = [
  { id: 't1', name: 'Safety Violation', kind: 'other', version: 1, active: true, fields: [{ key: 'ppe', label: 'PPE worn', type: 'yesno', required: false }] },
  { id: 't2', name: 'Daily Blasting Report', kind: 'other', version: 1, active: true, fields: [] },
  { id: 't3', name: 'Trench Check', kind: 'safety', version: 1, active: true, fields: [{ key: 'shore', label: 'Shoring in place', type: 'yesno' }] },
  { id: 't4', name: 'Morning JSA', kind: 'jsa', version: 1, active: true, fields: [] },
  { id: 'pc', name: 'Project Controls · Issue', kind: 'other', version: 1, active: true, fields: [] },
];
const form = (id, extra) => ({ id, template_id: 't1', kind: 'other', job_number: '100800', work_date: T, status: 'draft', submitted_by: kit.ME.email, created_at: `${T}T12:00:00Z`, answers: {}, ...extra });

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  state.session = kit.session(kit.ME);
  kit.resetTables(state, [kit.card()]);
  kit.pickJob();
  Object.assign(state.tables, {
    safety_form_template: TPL, app_user: [{ email: kit.ME.email, display_name: 'Jason Ward' }], pre_trip_inspection: [], equipment_repair_request: [],
  });
});

describe('Forms (D6)', () => {
  it('two forms on different days render under two date headers; submitted shows Sent, draft shows Draft', async () => {
    state.tables.safety_form = [
      form('f1', { work_date: '2026-11-18', status: 'submitted', updated_at: '2026-11-18T15:00:00Z' }),
      form('f2', { work_date: '2026-12-02', template_id: 't3', kind: 'safety' }),
      form('f3', { answers: { _pc: 'issue' } }),
      form('f4', { submitted_by: 'other@allen.test' }),
    ];
    await kit.renderField('/field/forms', FieldApp);
    const nov = await screen.findByRole('region', { name: 'November 18, 2026' });
    const dec = screen.getByRole('region', { name: 'December 2, 2026' });
    expect(within(nov).getByText('Safety Violation')).toBeTruthy();
    expect(within(nov).getByText('Sent')).toBeTruthy();
    expect(within(nov).getByText(/Last modified .* by Jason Ward/)).toBeTruthy();
    expect(within(dec).getByText('Trench Check')).toBeTruthy();
    expect(within(dec).getByText('Draft')).toBeTruthy();
    // Project Controls items and other people's drafts are not listed.
    expect(screen.getAllByRole('region').length).toBe(2);
    expect(screen.getByRole('heading', { name: 'Forms (100800)' })).toBeTruthy();
  });

  it('Filter: Status Sent leaves the sent form and badges the button', async () => {
    state.tables.safety_form = [form('f1', { work_date: '2026-11-18', status: 'submitted' }), form('f2', { work_date: '2026-12-02' })];
    await kit.renderField('/field/forms', FieldApp);
    await screen.findByRole('region', { name: 'December 2, 2026' });
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Filter' })).getByRole('tab', { name: 'Sent' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Filter' })).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('region', { name: 'December 2, 2026' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Filter, 1 in use' })).toBeTruthy();
  });

  it('Edit deletes your own drafts', async () => {
    state.tables.safety_form = [form('f2', { work_date: '2026-12-02' })];
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await kit.renderField('/field/forms', FieldApp);
    await screen.findByText('Safety Violation');
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: /Safety Violation/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(state.db.calls.some((c) => c.table === 'safety_form' && c.ops.some((o) => o[0] === 'delete'))).toBe(true));
    const del = state.db.calls.find((c) => c.table === 'safety_form' && c.ops.some((o) => o[0] === 'delete'));
    expect(del.ops.find((o) => o[0] === 'in')).toEqual(['in', 'id', ['f2']]);
  });

  it('tapping a form opens the existing form fill under "< Forms"', async () => {
    state.tables.safety_form = (ops) => (ops.some((o) => o[0] === 'eq' && o[1] === 'id') ? [form('f2')] : [form('f2')]);
    state.tables.safety_form_template = (ops) => (ops.some((o) => o[0] === 'eq' && o[1] === 'id') ? [TPL[0]] : TPL);
    await kit.renderField('/field/forms/f2', FieldApp);
    expect(await screen.findByRole('heading', { level: 1, name: 'Safety Violation' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Forms/ }).getAttribute('href')).toBe('/field/forms');
    expect(screen.getByRole('radiogroup', { name: 'PPE worn' })).toBeTruthy();
  });
});

describe('Add Form (D7)', () => {
  it('templates list under their group; unmapped ones under the kind; search narrows; Project Controls hidden', async () => {
    state.session = kit.session(kit.ME, { settings: { form_template_groups: { 'Safety Violation': 'Allenco', 'Daily Blasting Report': 'Production Forms' } } });
    await kit.renderField('/field/forms/new', FieldApp);
    const allenco = await screen.findByRole('region', { name: 'Allenco' });
    expect(within(allenco).getByText('Safety Violation')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Production Forms' })).getByText('Daily Blasting Report')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Safety inspection' })).getByText('Trench Check')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Job safety analysis (JSA)' })).getByText('Morning JSA')).toBeTruthy();
    expect(screen.queryByText('Project Controls · Issue')).toBeNull();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search forms' }), { target: { value: 'blast' } });
    expect(screen.queryByRole('region', { name: 'Allenco' })).toBeNull();
    expect(screen.getByText('Daily Blasting Report')).toBeTruthy();
  });

  it('picking a template opens a new form for the job; Submit inserts it', async () => {
    state.tables.safety_form = [];
    await kit.renderField('/field/forms/new', FieldApp);
    fireEvent.click(await screen.findByRole('button', { name: /Trench Check/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Trench Check' })).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: /Pass/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/field/forms'));
    const ins = state.db.calls.filter((c) => c.table === 'safety_form').flatMap((c) => c.ops.filter((o) => o[0] === 'insert').map((o) => o[1]));
    expect(ins[0]).toMatchObject({ template_id: 't3', kind: 'safety', job_number: '100800', status: 'submitted', answers: { shore: 'yes' } });
  });

  it('?inspect=1 lists inspection kinds only', async () => {
    await kit.renderField('/field/forms/new?inspect=1', FieldApp);
    expect(await screen.findByText('Trench Check')).toBeTruthy();
    expect(screen.queryByText('Morning JSA')).toBeNull();
    expect(screen.queryByText('Safety Violation')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Add Inspection' })).toBeTruthy();
  });
});

describe('Inspections (D8–D10)', () => {
  it('a draft is Open, a submitted form is Completed; the bottom tabs switch panes', async () => {
    state.tables.safety_form = [
      form('f1', { template_id: 't3', kind: 'safety' }),
      form('f2', { template_id: 't1', status: 'submitted', answers: { ppe: 'yes' } }),
    ];
    await kit.renderField('/field/inspections', FieldApp);
    const open = await screen.findByRole('region', { name: 'OPEN' });
    expect(within(open).getByText('Trench Check')).toBeTruthy();
    expect(within(open).queryByText('Safety Violation')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Completed' }));
    expect(within(screen.getByRole('region', { name: 'COMPLETED' })).getByText('Safety Violation')).toBeTruthy();
    const tabs = screen.getByRole('navigation', { name: 'Inspection tabs' });
    fireEvent.click(within(tabs).getByRole('button', { name: /Follow-ups/ }));
    expect(screen.getByRole('heading', { name: 'Follow-ups' })).toBeTruthy();
    expect(screen.getByText('No open follow-ups')).toBeTruthy();
    fireEvent.click(within(tabs).getByRole('button', { name: 'Inspections' }));
    expect(screen.getByRole('tab', { name: 'Open' })).toBeTruthy();
  });

  it('an open follow-up shows with Issue Reported and the tab badge 1', async () => {
    state.tables.safety_form = [form('f2', { template_id: 't1', status: 'submitted', submitted_at: `${T}T12:00:00Z`, answers: { ppe: 'no' } })];
    await kit.renderField('/field/inspections', FieldApp);
    expect((await screen.findByTestId('follow-badge')).textContent).toBe('1');
    fireEvent.click(screen.getByRole('button', { name: 'Follow-ups, 1 open' }));
    const list = screen.getByRole('list', { name: 'Follow-ups' });
    expect(within(list).getByText('PPE worn')).toBeTruthy();
    expect(within(list).getByText('Issue Reported')).toBeTruthy();
    fireEvent.click(within(list).getByRole('button', { name: /PPE worn/ }));
    expect(screen.getByText(/Office or safety updates follow-ups/)).toBeTruthy();
  });

  it('office updates a follow-up status through the same answers update', async () => {
    state.session = kit.session(kit.OFFICE);
    state.tables.safety_form = [form('f2', { template_id: 't1', status: 'submitted', submitted_at: `${T}T12:00:00Z`, answers: { ppe: 'no' } })];
    await kit.renderField('/field/inspections', FieldApp);
    fireEvent.click(await screen.findByRole('button', { name: 'Follow-ups, 1 open' }));
    fireEvent.click(screen.getByRole('button', { name: /PPE worn/ }));
    const sheet = screen.getByRole('dialog', { name: 'Follow-up' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Corrected' }));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(state.db.calls.some((c) => c.table === 'safety_form' && c.ops.some((o) => o[0] === 'update'))).toBe(true));
    const upd = state.db.calls.find((c) => c.table === 'safety_form' && c.ops.some((o) => o[0] === 'update')).ops.find((o) => o[0] === 'update')[1];
    expect(upd.answers._followups.ppe.status).toBe('Corrected');
    expect(upd.answers.ppe).toBe('no');
  });

  it('Scan QR Code: without a camera scanner, a typed code opens the form; an unknown code says so', async () => {
    state.tables.safety_form = [];
    await kit.renderField('/field/inspections', FieldApp);
    fireEvent.click(await screen.findByRole('button', { name: 'Scan QR Code' }));
    let sheet = screen.getByRole('dialog', { name: 'Scan QR Code' });
    fireEvent.change(within(sheet).getByLabelText('Type the code under the QR'), { target: { value: 'nonsense' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Open' }));
    expect(await screen.findByText('That QR code is not a TACCon code.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Scan QR Code' }));
    sheet = screen.getByRole('dialog', { name: 'Scan QR Code' });
    fireEvent.change(within(sheet).getByLabelText('Type the code under the QR'), { target: { value: 'taccon:template:t3' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Open' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/field/forms/new'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Trench Check' })).toBeTruthy();
  });
});
