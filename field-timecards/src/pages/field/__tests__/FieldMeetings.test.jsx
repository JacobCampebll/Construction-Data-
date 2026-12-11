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
vi.mock('../../../lib/files.js', async (orig) => ({ ...(await orig()), callFn: async () => ({ docs: [] }) }));

const kit = await import('./kit.jsx');
const { default: FieldApp } = await import('../FieldApp.jsx');
const { resetEmployeeLibrary } = await import('../../../components/field/EmployeePickerModal.jsx');

const T = kit.today();
const op = (ops, name) => ops.find((o) => o[0] === name);
const eqOf = (ops, col) => ops.filter((o) => o[0] === 'eq' && o[1] === col).map((o) => o[2])[0];
const writes = (table, kind) => state.db.calls.filter((c) => c.table === table).flatMap((c) => c.ops.filter((o) => o[0] === kind).map((o) => o[1]));

// safety_meeting and safety_meeting_attendee as small stores: inserts add, updates apply, eq filters.
function stores(meetings, attendees) {
  let n = 0;
  return {
    safety_meeting: (ops) => {
      const ins = op(ops, 'insert');
      if (ins) { const row = { id: `m-new${++n}`, created_by: kit.ME.email, ...ins[1] }; meetings.push(row); return [row]; }
      const upd = op(ops, 'update');
      const id = eqOf(ops, 'id');
      if (upd) { meetings.filter((m) => m.id === id).forEach((m) => Object.assign(m, upd[1])); return []; }
      return id ? meetings.filter((m) => m.id === id) : meetings;
    },
    safety_meeting_attendee: (ops) => {
      const ins = op(ops, 'insert');
      if (ins) { for (const r of [ins[1]].flat()) attendees.push({ id: `a${attendees.length + 1}`, ...r }); return []; }
      const upd = op(ops, 'update');
      const id = eqOf(ops, 'id');
      if (upd) { attendees.filter((a) => a.id === id).forEach((a) => Object.assign(a, upd[1])); return []; }
      if (op(ops, 'delete')) { const i = attendees.findIndex((a) => a.id === id); if (i >= 0) attendees.splice(i, 1); return []; }
      const mid = eqOf(ops, 'meeting_id');
      const inList = op(ops, 'in')?.[2];
      return attendees.filter((a) => (mid ? a.meeting_id === mid : inList ? inList.includes(a.meeting_id) : true));
    },
  };
}

const EMPS = [
  { id: 'e1', employee_no: '12020', first_name: 'Bill', last_name: 'Hardin' },
  { id: 'e2', employee_no: '750', first_name: 'Ann', last_name: 'Lee' },
  { id: 'e3', employee_no: '310', first_name: 'Cal', last_name: 'Moss' },
];
let meetings; let attendees;
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  resetEmployeeLibrary();
  state.session = kit.session(kit.ME);
  kit.resetTables(state, [kit.card()]);
  kit.pickJob();
  meetings = []; attendees = [];
  Object.assign(state.tables, stores(meetings, attendees), { employee: EMPS, card_employee: EMPS.map((e) => ({ employee_id: e.id })), job_doc: [] });
});

describe('Meetings list (D1)', () => {
  it('Open shows an overdue scheduled meeting with (13 days); a signed meeting is only under Completed', async () => {
    const thirteen = kit.addDays(T, -13);
    state.tables.setting = [{ key: 'safety_schedule_events', value: [
      { id: 'ev1', event: 'meeting', date: thirteen, repeat: null, schedule_for: 'jobs', targets: ['100800'], meeting_type: 'Allen Co Safety', subjects: ['Caught between'] },
      { id: 'ev2', event: 'meeting', date: kit.addDays(T, 1), repeat: null, schedule_for: 'jobs', targets: ['100800'], meeting_type: 'Toolbox Talk', subjects: ['Seat belts'] },
    ] }];
    meetings.push({ id: 'm1', meeting_date: T, job_number: '100800', topic: 'Toolbox Talk — Ladders', created_by: kit.ME.email });
    meetings.push({ id: 'm2', meeting_date: T, job_number: '100800', topic: 'Toolbox Talk — Heat', created_by: kit.ME.email });
    attendees.push({ id: 'a1', meeting_id: 'm1', employee_id: 'e1', name: 'HARDIN, BILL', signed_at: `${T}T12:00:00Z` });
    await kit.renderField('/field/meetings', FieldApp);
    const overdue = await screen.findByRole('region', { name: 'OVERDUE LAST 14 DAYS' });
    expect(within(overdue).getByText(/\(13 days\)/)).toBeTruthy();
    expect(within(overdue).getByText('Caught between')).toBeTruthy();
    const progress = screen.getByRole('region', { name: 'IN PROGRESS' });
    expect(within(progress).getByText('Heat')).toBeTruthy();
    expect(within(progress).queryByText('Ladders')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Scheduled' }));
    const up = screen.getByRole('region', { name: 'UPCOMING SCHEDULED MEETINGS (NEXT 7 DAYS)' });
    expect(within(up).getByText(/^TOMORROW, /)).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Completed' }));
    const done = screen.getByRole('region', { name: 'COMPLETED' });
    expect(within(done).getByText('Ladders')).toBeTruthy();
    expect(within(done).queryByText('Heat')).toBeNull();
  });

  it('tapping a scheduled card opens a new meeting with its type and subject', async () => {
    state.tables.setting = [{ key: 'safety_schedule_events', value: [
      { id: 'ev2', event: 'meeting', date: kit.addDays(T, 1), repeat: null, schedule_for: 'jobs', targets: ['100800'], meeting_type: 'Toolbox Talk', subjects: ['Seat belts'] },
    ] }];
    await kit.renderField('/field/meetings', FieldApp);
    fireEvent.click(await screen.findByRole('tab', { name: 'Scheduled' }));
    fireEvent.click(await screen.findByText('Seat belts'));
    expect(await screen.findByRole('heading', { name: 'Meeting Details' })).toBeTruthy();
    expect(screen.getByText('Seat belts')).toBeTruthy();
    expect(screen.getByText('Toolbox Talk (Seat belts)')).toBeTruthy();
  });

});

describe('Meeting Details (D2–D5)', () => {
  it('adding two subjects saves topic = the first subject and the agenda column (no packed notes)', async () => {
    await kit.renderField('/field/meetings/new', FieldApp);
    expect(await screen.findByRole('button', { name: /^Meeting Date: Today, / })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Job: 100800 (ALLENCO TRUCKING)' })).toBeTruthy();
    const add = async (type, subject) => {
      fireEvent.click(screen.getByRole('button', { name: 'Add Subject' }));
      const sheet = screen.getByRole('dialog', { name: 'Add Subject' });
      fireEvent.change(within(sheet).getByRole('combobox', { name: 'Meeting Type' }), { target: { value: type } });
      fireEvent.change(within(sheet).getByRole('textbox', { name: 'Subject' }), { target: { value: subject } });
      fireEvent.click(within(sheet).getByRole('button', { name: 'Add' }));
    };
    await add('Allen Co Safety', 'Caught between');
    await waitFor(() => expect(meetings.length).toBe(1));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/field/meetings/m-new1'));
    await add('Toolbox Talk', 'Ladders');
    await waitFor(() => expect(meetings[0].agenda).toHaveLength(2));
    expect(meetings[0].status).toBe('open');
    expect(meetings[0].topic).toBe('Allen Co Safety — Caught between');
    expect(meetings[0].agenda).toEqual([
      { type: 'Allen Co Safety', subject: 'Caught between', covered: false },
      { type: 'Toolbox Talk', subject: 'Ladders', covered: false },
    ]);
    expect(meetings[0].notes).toBeNull();
    expect(meetings[0].job_number).toBe('100800');
    // the covered check is saved in the agenda column
    fireEvent.click(screen.getByRole('checkbox', { name: 'Covered: Caught between' }));
    await waitFor(() => expect(meetings[0].agenda[0].covered).toBe(true));
  });

  it('Pull In Crew adds the three crew members once; a second tap adds no one', async () => {
    await kit.renderField('/field/meetings/new', FieldApp);
    const pull = async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Add Attendees' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Pull In Crew' }));
    };
    await pull();
    await waitFor(() => expect(attendees.length).toBe(3));
    expect(await screen.findByText('Hardin, Bill')).toBeTruthy();
    await pull();
    expect(await screen.findByText('Everyone is already on the meeting')).toBeTruthy();
    expect(attendees.length).toBe(3);
    const batches = writes('safety_meeting_attendee', 'insert');
    expect(batches.length).toBe(1);
    expect(batches[0].map((r) => r.employee_id)).toEqual(['e1', 'e2', 'e3']);
    expect(new Set(attendees.map((a) => a.meeting_id))).toEqual(new Set(['m-new1']));
  });

  it('Select Employees: searchable Library modal; search BILL narrows the list; Done adds', async () => {
    await kit.renderField('/field/meetings/new', FieldApp);
    fireEvent.click(await screen.findByRole('button', { name: 'Add Attendees' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Select Employees' }));
    const modal = await screen.findByRole('dialog', { name: 'Select Employees' });
    expect(within(modal).getByRole('button', { name: 'Source: Library' })).toBeTruthy();
    const list = await within(modal).findByRole('list', { name: 'Employees' });
    expect(within(list).getAllByRole('button').length).toBe(3);
    fireEvent.change(within(modal).getByRole('searchbox', { name: 'Search employees' }), { target: { value: 'BILL' } });
    expect(within(list).getAllByRole('button').map((b) => b.textContent)).toEqual(['BILL HARDIN (12020)']);
    fireEvent.click(within(list).getByRole('button', { name: /BILL HARDIN/ }));
    fireEvent.click(within(modal).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(attendees.map((a) => a.employee_id)).toEqual(['e1']));
  });

  it('Hold Meeting: marking everyone attended, then Review and Send, shows 100% and moves it to Completed', async () => {
    meetings.push({ id: 'm1', meeting_date: T, job_number: '100800', topic: 'Toolbox Talk — Ladders', notes: null, created_by: kit.ME.email });
    attendees.push({ id: 'a1', meeting_id: 'm1', employee_id: 'e1', name: 'HARDIN, BILL', signed_at: null }, { id: 'a2', meeting_id: 'm1', employee_id: 'e2', name: 'LEE, ANN', signed_at: null });
    await kit.renderField('/field/meetings/m1', FieldApp);
    expect(await screen.findByText('HARDIN, BILL')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Hold Meeting/ }));
    const roll = screen.getByRole('dialog', { name: 'Hold Meeting' });
    fireEvent.click(within(roll).getByRole('button', { name: 'Attended: HARDIN, BILL' }));
    fireEvent.click(within(roll).getByRole('button', { name: 'Attended: LEE, ANN' }));
    await waitFor(() => expect(attendees.every((a) => a.signed_at)).toBe(true));
    expect(within(roll).getByRole('button', { name: 'Attended: LEE, ANN' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(roll).getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: 'Review and Send' }));
    const review = screen.getByRole('dialog', { name: 'Review and Send' });
    expect(within(review).getByTestId('attendance').textContent).toBe('100%');
    fireEvent.click(within(review).getAllByRole('button', { name: 'Send' })[0]);
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/field/meetings'));
    expect(meetings[0].status).toBe('completed');
    fireEvent.click(await screen.findByRole('tab', { name: 'Completed' }));
    expect(within(screen.getByRole('region', { name: 'COMPLETED' })).getByText('Ladders')).toBeTruthy();
  });

  it('Notes, Photos & Attachments: old packed notes still read; a save writes the free text and the agenda column', async () => {
    meetings.push({ id: 'm1', meeting_date: T, job_number: '100800', topic: 'Toolbox Talk — Ladders', notes: 'Wet morning.\n\nAgenda:\n[ ] Toolbox Talk — Ladders', created_by: kit.ME.email });
    state.tables.job_doc = [
      { id: 'd1', job_number: '100800', name: 'Sign-in sheet.pdf', category: 'Safety Meeting', note: 'meeting:m1', content_type: 'application/pdf' },
      { id: 'd2', job_number: '100800', name: 'Other.pdf', category: 'Safety Meeting', note: 'meeting:zzz', content_type: 'application/pdf' },
    ];
    await kit.renderField('/field/meetings/m1', FieldApp);
    fireEvent.click(await screen.findByRole('tab', { name: 'Notes, Photos & Attachments' }));
    expect(screen.getByRole('textbox', { name: 'Meeting notes' }).value).toBe('Wet morning.');
    const att = await screen.findByRole('list', { name: 'Attachment list' });
    expect(within(att).getByText('Sign-in sheet.pdf')).toBeTruthy();
    expect(within(att).queryByText('Other.pdf')).toBeNull();
    fireEvent.change(screen.getByRole('textbox', { name: 'Meeting notes' }), { target: { value: 'Dry now.' } });
    fireEvent.blur(screen.getByRole('textbox', { name: 'Meeting notes' }));
    await waitFor(() => expect(meetings[0].notes).toBe('Dry now.'));
    expect(meetings[0].agenda).toEqual([{ type: 'Toolbox Talk', subject: 'Ladders', covered: false }]);
  });

  it('agenda and status columns win over old notes; old signature lines move to the attendee rows', async () => {
    meetings.push({
      id: 'm1', meeting_date: T, job_number: '100800', topic: 'Toolbox Talk — Heat', created_by: kit.ME.email, status: 'open',
      agenda: [{ type: 'Toolbox Talk', subject: 'Heat', covered: true }, { type: 'Toolbox Talk', subject: 'Water', covered: false }],
      notes: 'Old.\n\nAgenda:\n[ ] Toolbox Talk — Ladders\nSig: a1 meetings/m1/a1.png',
    });
    attendees.push({ id: 'a1', meeting_id: 'm1', employee_id: 'e1', name: 'HARDIN, BILL', signed_at: `${T}T12:00:00Z`, signature_path: null });
    await kit.renderField('/field/meetings/m1', FieldApp);
    expect(await screen.findByText('Water')).toBeTruthy();
    expect(screen.queryByText('Ladders')).toBeNull();
    expect(screen.getByRole('checkbox', { name: 'Covered: Heat' }).getAttribute('aria-checked')).toBe('true');
    await waitFor(() => expect(attendees[0].signature_path).toBe('meetings/m1/a1.png'));
    expect(screen.getByText('Employee · Signed')).toBeTruthy();
  });

  it('Cancel Meeting sets status cancelled and the meeting leaves the lists', async () => {
    meetings.push({ id: 'm1', meeting_date: T, job_number: '100800', topic: 'Toolbox Talk — Heat', created_by: kit.ME.email, status: 'open', agenda: [{ type: 'Toolbox Talk', subject: 'Heat', covered: false }] });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await kit.renderField('/field/meetings/m1', FieldApp);
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel Meeting' }));
    await waitFor(() => expect(meetings[0].status).toBe('cancelled'));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/field/meetings'));
    const progress = await screen.findByRole('region', { name: 'IN PROGRESS' });
    expect(within(progress).queryByText('Heat')).toBeNull();
    window.confirm.mockRestore();
  });

  it('a meeting saved as scheduled is listed under Scheduled', async () => {
    meetings.push({ id: 'm9', meeting_date: kit.addDays(T, 2), job_number: '100800', topic: 'Toolbox Talk — Trenching', created_by: kit.ME.email, status: 'scheduled' });
    await kit.renderField('/field/meetings', FieldApp);
    const progress = await screen.findByRole('region', { name: 'IN PROGRESS' });
    expect(within(progress).queryByText('Trenching')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Scheduled' }));
    expect(within(screen.getByRole('region', { name: 'UPCOMING SCHEDULED MEETINGS (NEXT 7 DAYS)' })).getByText('Trenching')).toBeTruthy();
  });
});
