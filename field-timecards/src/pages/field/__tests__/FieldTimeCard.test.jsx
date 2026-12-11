import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within, act } from '@testing-library/react';

const state = vi.hoisted(() => ({ tables: {}, session: null, rpc: null }));
vi.mock('../../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../../test/fakeDb.js');
  const db = makeFakeDb(state.tables);
  state.db = db;
  return { db, must: ({ data, error }) => { if (error) throw error; return data; }, friendly: (e) => String(e?.message || e), rpc: (...a) => state.rpc(...a), configured: true };
});
vi.mock('../../../lib/session.jsx', () => ({ useSession: () => state.session, SessionProvider: ({ children }) => children }));

const kit = await import('./kit.jsx');
const { default: FieldApp } = await import('../FieldApp.jsx');
const queue = await import('../../../lib/fieldQueue.js');

const inserts = (table) => state.db.calls.filter((c) => c.table === table).flatMap((c) => c.ops.filter((o) => o[0] === 'insert').map((o) => o[1]));
const toolbar = () => screen.getByRole('navigation', { name: 'Time card tools' });

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); queue.clear();
  state.session = kit.session(kit.ME);
  state.rpc = vi.fn(async () => null);
  kit.pickJob();
});

describe('Field Time Card (B1–B4)', () => {
  it('no card yet: the empty grid with Add Cost Code, Total and Add Crew', async () => {
    kit.resetTables(state, []);
    await kit.renderField('/field/time-card', FieldApp);
    expect(screen.getByRole('heading', { name: 'Time Card (100800 — Allenco Trucking)' })).toBeTruthy();
    expect(await screen.findByRole('button', { name: /Add Cost Code/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Add Crew/ })).toBeTruthy();
    expect(screen.getByText('Total')).toBeTruthy();
    expect(screen.getByRole('button', { name: /today\. Change date$/ })).toBeTruthy();
  });

  it('Add Crew starts the card once (shift 1, this job and day) and opens Add employees', async () => {
    kit.resetTables(state, []);
    state.db.calls.length = 0;
    await kit.renderField('/field/time-card', FieldApp);
    fireEvent.click(await screen.findByRole('button', { name: /Add Crew/ }));
    await screen.findByRole('dialog', { name: 'Add employees' });
    const rows = inserts('time_card');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ job_number: '100800', work_date: kit.today(), shift: 1, foreman_email: kit.ME.email, foreman_name: 'Jason Ward' });
  });

  it('toolbar: five tools; View Reports links the daily report; Sign Time Card opens the sign-off sheet', async () => {
    kit.resetTables(state, [kit.card()]);
    await kit.renderField('/field/time-card', FieldApp);
    await waitFor(() => expect(document.querySelector('.tc-sheet.fa-sheet')).toBeTruthy());
    const tools = [...toolbar().querySelectorAll('.fa-toolbar-items > *')].map((el) => el.textContent);
    expect(tools).toEqual(['Copy/Pull Info', 'Add/Edit', 'View Reports', 'Sign Time Card', 'More']);
    const reports = within(toolbar()).getByRole('link', { name: 'View Reports' });
    expect(reports.getAttribute('href')).toContain('job=100800');
    expect(reports.getAttribute('href')).toContain(`from=${kit.today()}`);
    fireEvent.click(within(toolbar()).getByRole('button', { name: 'Sign Time Card' }));
    const sheet = screen.getByRole('dialog', { name: 'Sign Time Card' });
    expect(within(sheet).getByText('No sign-off questions are set up.')).toBeTruthy();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Submit' }));
    // The job's warning template still runs (an empty diary warns, as on the desktop card).
    const warn = await screen.findByRole('dialog', { name: 'Time Card Warnings' });
    expect(state.rpc).not.toHaveBeenCalled();
    fireEvent.click(within(warn).getByRole('button', { name: 'Submit anyway' }));
    await waitFor(() => expect(state.rpc).toHaveBeenCalledWith('submit_card', { p_card: 'c1' }));
  });

  it('Submit keeps the ground conditions check', async () => {
    kit.resetTables(state, [kit.card({ ground_conditions: null })]);
    await kit.renderField('/field/time-card', FieldApp);
    await waitFor(() => expect(document.querySelector('.tc-sheet.fa-sheet')).toBeTruthy());
    fireEvent.click(within(toolbar()).getByRole('button', { name: 'Sign Time Card' }));
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect((await screen.findAllByText('Pick the ground conditions before submitting.')).length).toBeGreaterThan(0);
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it('Add/Edit menu opens the add dialogs; More has the card actions and shortcuts', async () => {
    kit.resetTables(state, [kit.card()]);
    await kit.renderField('/field/time-card', FieldApp);
    await waitFor(() => expect(document.querySelector('.tc-sheet.fa-sheet')).toBeTruthy());
    fireEvent.click(within(toolbar()).getByRole('button', { name: 'Add/Edit' }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Cost Code', 'Employee', 'Equipment']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Equipment' }));
    expect(await screen.findByRole('dialog', { name: 'Add equipment' })).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Add equipment' })).getByRole('button', { name: 'Done' }));
    fireEvent.click(within(toolbar()).getByRole('button', { name: 'More' }));
    const items = screen.getAllByRole('menuitem').map((m) => m.textContent);
    expect(items).toEqual(expect.arrayContaining(['Analyze Production', 'Daily report PDF', 'Copy to another day', 'Delete', 'Diary', 'Materials & Subs']));
  });

  it('right side: Shift 1, Revision from the audit log, Unsent count', async () => {
    kit.resetTables(state, [kit.card()]);
    state.tables.audit_log = [
      { before: { status: 'submitted' }, after: { status: 'draft' } },
      { before: { status: 'approved' }, after: { status: 'draft' } },
      { before: { status: 'draft' }, after: { status: 'submitted' } },
    ];
    await kit.renderField('/field/time-card', FieldApp);
    expect(await screen.findByText('Revision: 2')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Shift 1' })).toBeTruthy();
    expect(screen.getByText('Unsent')).toBeTruthy();
    act(() => { queue.enqueue({ kind: 'diary', job: '100800', date: kit.today(), payload: {} }); });
    expect(screen.getByText('Unsent: 1')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Shift 1' }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Shift 1', '+ New shift', 'Change shift number']);
  });

  it('a submitted card is read-only: no Send, status shown', async () => {
    kit.resetTables(state, [kit.card({ status: 'submitted' })]);
    await kit.renderField('/field/time-card', FieldApp);
    expect(await screen.findByText(/Status: submitted/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send' }).disabled).toBe(true);
  });
});
