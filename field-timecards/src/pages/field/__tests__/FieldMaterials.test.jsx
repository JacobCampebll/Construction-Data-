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
const queue = await import('../../../lib/fieldQueue.js');

const inserts = (table) => state.db.calls.filter((c) => c.table === table).flatMap((c) => c.ops.filter((o) => o[0] === 'insert').map((o) => o[1]));

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); queue.clear();
  kit.resetTables(state, [kit.card()]);
  state.session = kit.session(kit.ME);
  kit.pickJob();
});

describe('Materials & Subs (B10)', () => {
  it('caption, Add Items tile and the card\'s material lines', async () => {
    state.store[0].status = 'submitted';
    state.tables.card_material = [{ id: 'm1', card_id: 'c1', item: 'Surface 9.5A', quantity: 412.5, unit: 'TON' }];
    await kit.renderField('/field/materials', FieldApp);
    expect(screen.getByRole('heading', { name: 'Material and Sub Entry (100800)' })).toBeTruthy();
    expect(screen.getByText('Received materials, subcontractors, and expenses for the job date')).toBeTruthy();
    expect(await screen.findByText('Surface 9.5A')).toBeTruthy();
    expect(document.querySelector('.fa-lines')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Add Items/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Select Job' })).toBeTruthy();
  });

  it('a draft shows Add Items and no desktop add row', async () => {
    await kit.renderField('/field/materials', FieldApp);
    expect((await screen.findByRole('link', { name: /Add Items/ })).getAttribute('href')).toBe('/field/materials/add');
    await waitFor(() => expect(document.querySelector('.tc-lines-section')).toBeTruthy());
    expect(screen.queryByRole('button', { name: '+ Material line' })).toBeNull();
  });
});

describe('Add Items (B11)', () => {
  it('stage two items, Next asks for quantities, Add inserts both lines on the card', async () => {
    state.tables.v_material_detail = [
      { item: 'Surface 9.5A', unit: 'TON', vendor: 'Allen Plant', work_date: '2026-12-08' },
      { item: 'Tack', unit: 'GAL', vendor: 'Asphalt Co', work_date: '2026-12-03' },
    ];
    await kit.renderField('/field/materials/add', FieldApp);
    expect(screen.getByRole('heading', { name: 'Add Items (100800)' })).toBeTruthy();
    expect(screen.getByText('Select materials, subcontractors, or expenses to add to your job date')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Source: Job' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sort: Material' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Type: All' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next' }).disabled).toBe(true);
    fireEvent.click(await screen.findByRole('button', { name: /Surface 9.5A/ }));
    fireEvent.click(screen.getByRole('button', { name: /Tack/ }));
    const staged = screen.getByRole('list', { name: 'Staged items' });
    expect(within(staged).getAllByRole('listitem')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    const sheet = screen.getByRole('dialog', { name: 'Quantities' });
    expect(within(sheet).getAllByRole('listitem')).toHaveLength(2);
    fireEvent.change(within(sheet).getByLabelText('Quantity for Surface 9.5A'), { target: { value: '400' } });
    fireEvent.change(within(sheet).getByLabelText('Loads for Surface 9.5A'), { target: { value: '18' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/field/materials'));
    const rows = inserts('card_material');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ card_id: 'c1', item: 'Surface 9.5A', quantity: 400, unit: 'TON', loads: 18, vendor_name: 'Allen Plant' });
    expect(rows[1]).toMatchObject({ card_id: 'c1', item: 'Tack', unit: 'GAL' });
  });

  it('Type and search narrow the list; Edit List removes', async () => {
    state.tables.v_material_detail = [{ item: 'Tack', unit: 'GAL', work_date: '2026-12-03' }];
    state.tables.v_sub_detail = [{ subcontractor: 'Striping LLC', unit: 'LF', work_date: '2026-12-09' }];
    await kit.renderField('/field/materials/add', FieldApp);
    await screen.findByRole('button', { name: /Striping LLC/ });
    fireEvent.click(screen.getByRole('button', { name: 'Type: All' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Subcontractors' }));
    expect(screen.queryByRole('button', { name: /Tack/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Striping LLC/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit List' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Striping LLC' }));
    expect(screen.getByText('Tap items on the left to add them')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Type: Subcontractors' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'All' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search items' }), { target: { value: 'tack' } });
    expect(screen.getAllByRole('button', { pressed: false }).filter((b) => b.closest('.fa-pick'))).toHaveLength(1);
  });
});
