import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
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
const queue = await import('../../../lib/fieldQueue.js');

const updates = () => state.db.calls.filter((c) => c.table === 'time_card').flatMap((c) => c.ops.filter((o) => o[0] === 'update').map((o) => o[1]));
const conditions = () => screen.getByPlaceholderText('How was the job site today?');
const notes = () => screen.getByPlaceholderText('What else happened on the job today?');
const open = async () => { await kit.renderField('/field/diary', FieldApp); await waitFor(() => expect(conditions()).toBeTruthy()); };

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); queue.clear();
  state.session = kit.session(kit.ME);
  kit.pickJob();
});
afterEach(() => { delete navigator.geolocation; });

describe('Field Diary (B6–B8)', () => {
  it('header, Working Conditions stops at 200 with a live counter, footer counts', async () => {
    kit.resetTables(state, [kit.card()]);
    await open();
    expect(screen.getByRole('heading', { name: 'Diary (100800)' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Options' })).toBeTruthy();
    expect(screen.getByText('0/200')).toBeTruthy();
    expect(conditions().getAttribute('maxLength')).toBe('200');
    fireEvent.change(conditions(), { target: { value: 'x'.repeat(201) } });
    expect(conditions().value).toHaveLength(200);
    expect(screen.getByText('200/200')).toBeTruthy();
    expect(screen.getByText('Unsent: 0, Rev: 0')).toBeTruthy();
  });

  it('Send saves conditions, notes and tags into the card diary', async () => {
    kit.resetTables(state, [kit.card({ diary: 'Tags: Paving' })]);
    await open();
    await screen.findByText('Paving');
    fireEvent.change(conditions(), { target: { value: 'Dry, sunny' } });
    fireEvent.change(notes(), { target: { value: 'Paved 400 T' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(updates()).toContainEqual({ diary: 'Working conditions: Dry, sunny\n\nPaved 400 T\n\nTags: Paving' }));
    expect(await screen.findByText('Diary saved')).toBeTruthy();
  });

  it('the tag picker adds tags in the order picked (defaults when no setting)', async () => {
    kit.resetTables(state, [kit.card()]);
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Add tags' }));
    const sheet = screen.getByRole('dialog', { name: 'Tags' });
    expect(within(sheet).getAllByRole('checkbox')).toHaveLength(8);
    fireEvent.click(within(sheet).getByRole('checkbox', { name: 'Rain out' }));
    fireEvent.click(within(sheet).getByRole('checkbox', { name: 'Visitor' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Remove Visitor' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add tags' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Tags' })).getByRole('checkbox', { name: 'Visitor' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(updates()).toContainEqual({ diary: 'Tags: Rain out, Visitor' }));
  });

  it('office tag list from the diary_tags setting', async () => {
    kit.resetTables(state, [kit.card()]);
    state.session = kit.session(kit.ME, { settings: { diary_tags: ['Paving', 'Milling'] } });
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Add tags' }));
    expect(within(screen.getByRole('dialog', { name: 'Tags' })).getAllByRole('checkbox').map((c) => c.closest('label').textContent)).toEqual(['Paving', 'Milling']);
  });

  it('a submitted card is read-only: no Send, no Use Location', async () => {
    kit.resetTables(state, [kit.card({ status: 'submitted', diary: 'Working conditions: Wet\n\nRained out' })]);
    await open();
    expect(screen.getByText(/The diary is read-only/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Use Location/ })).toBeNull();
    expect(conditions().readOnly).toBe(true);
    expect(conditions().value).toBe('Wet');
    expect(notes().value).toBe('Rained out');
  });

  it('Use Location adds the nearest job location; a refusal shows a note', async () => {
    kit.resetTables(state, [kit.card()]);
    state.tables.job_location = [{ name: 'US 60 east', latitude: 38.1, longitude: -84.5 }, { name: 'Far end', latitude: 39, longitude: -84 }];
    navigator.geolocation = { getCurrentPosition: (ok) => ok({ coords: { latitude: 38.101, longitude: -84.501 } }) };
    await open();
    fireEvent.change(conditions(), { target: { value: 'Dry' } });
    fireEvent.click(screen.getByRole('button', { name: /Use Location/ }));
    await waitFor(() => expect(conditions().value).toBe('Dry · near US 60 east'));
    navigator.geolocation = { getCurrentPosition: (ok, fail) => fail({ code: 1 }) };
    fireEvent.click(screen.getByRole('button', { name: /Use Location/ }));
    expect(await screen.findByText('Location is off for this browser')).toBeTruthy();
  });

  it('offline: the diary waits in the unsent queue', async () => {
    const store = kit.resetTables(state, [kit.card()]);
    store.fail = new TypeError('Failed to fetch');
    await open();
    fireEvent.change(notes(), { target: { value: 'Paved' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Saved on this iPad — will send when online')).toBeTruthy();
    expect(queue.count({ kind: 'diary', job: '100800' })).toBe(1);
    expect(queue.list()[0].payload).toEqual({ card_id: 'c1', diary: 'Paved' });
    expect(screen.getByText('Unsent: 1, Rev: 0')).toBeTruthy();
  });

  it('no card yet: Send asks, then starts the card and saves', async () => {
    kit.resetTables(state, []);
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await open();
    fireEvent.change(notes(), { target: { value: 'Mobilized' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(updates()).toContainEqual({ diary: 'Mobilized' }));
    expect(ask).toHaveBeenCalledWith("Start today's time card for 100800 to hold the diary?");
    ask.mockRestore();
  });
});
