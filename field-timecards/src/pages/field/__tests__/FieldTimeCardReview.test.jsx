import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';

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

const d = (n) => kit.addDays(kit.today(), -n);
const cards = () => [
  kit.card({ id: 'c1', status: 'submitted', work_date: d(1), foreman_name: 'Philip Hinkle' }),
  kit.card({ id: 'c2', status: 'submitted', work_date: d(2), foreman_name: 'Zed Ray', foreman_email: 'zed@allen.test' }),
  kit.card({ id: 'c3', status: 'rejected', work_date: d(3), foreman_name: 'Philip Hinkle', reject_reason: 'Hours' }),
  kit.card({ id: 'c4', status: 'approved', work_date: d(4), foreman_name: 'Zed Ray', foreman_email: 'zed@allen.test' }),
];
const list = () => screen.getByRole('complementary', { name: 'Time Cards' });
const rows = () => within(list()).getAllByRole('listitem');
const current = () => within(list()).getAllByRole('listitem').find((r) => r.getAttribute('aria-current') === 'true');

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  state.session = kit.session(kit.OFFICE);
  state.rpc = vi.fn(async () => null);
  kit.pickJob();
  kit.resetTables(state, cards());
});

const open = async () => {
  await kit.renderField('/field/time-card-review', FieldApp);
  await waitFor(() => expect(within(list()).getAllByRole('listitem').length).toBeGreaterThan(0));
};

describe('Time Card Review (C6–C8)', () => {
  it('master: Time Cards, the five filters, FILTERED TIME CARDS; Last 30 Days by default', async () => {
    await open();
    expect(within(list()).getByRole('heading', { name: 'Time Cards' })).toBeTruthy();
    for (const n of ['Job: 100800', 'Foreman: All', 'Date Range: Last 30 Days', 'Status: Approved, Reviewed, Submitted', 'Display by: Date']) {
      expect(within(list()).getByRole('button', { name: n })).toBeTruthy();
    }
    expect(within(list()).getByText('FILTERED TIME CARDS')).toBeTruthy();
    const q = state.db.calls.find((c) => c.table === 'time_card' && c.ops.some((o) => o[0] === 'in' && o[1] === 'status'));
    expect(q.ops).toContainEqual(['gte', 'work_date', kit.addDays(kit.today(), -29)]);
    expect(q.ops).toContainEqual(['in', 'job_number', ['100800']]);
    expect(rows()[0].textContent).toContain('PHILIP HINKLE');
  });

  it('Include Rejected off hides rejected cards; on shows them', async () => {
    await open();
    expect(rows()).toHaveLength(3);
    expect(within(list()).queryByText(/Hours/)).toBeNull();
    fireEvent.click(within(list()).getByRole('button', { name: /^Status:/ }));
    fireEvent.click(within(list()).getByRole('option', { name: 'Include Rejected' }));
    fireEvent.click(within(list()).getByRole('button', { name: 'Filters' }));
    expect(rows()).toHaveLength(4);
  });

  it('Display by Foreman groups rows under foreman headers', async () => {
    await open();
    fireEvent.click(within(list()).getByRole('button', { name: 'Display by: Date' }));
    fireEvent.click(within(list()).getByRole('option', { name: 'Foreman' }));
    const groups = within(list()).getAllByRole('list');
    expect(groups.map((g) => g.getAttribute('aria-label'))).toEqual(['PHILIP HINKLE', 'ZED RAY']);
    expect(within(groups[1]).getAllByRole('listitem')).toHaveLength(2);
  });

  it('Approve calls the desktop RPC and moves to the next card', async () => {
    await open();
    expect(current().textContent).toContain('PHILIP HINKLE');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Approve' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(state.rpc).toHaveBeenCalledWith('approve_card', { p_card: 'c1' }));
    await waitFor(() => expect(current().textContent).toContain('ZED RAY'));
  });

  it('Reject needs a reason', async () => {
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    const dlg = screen.getByRole('dialog');
    const go = within(dlg).getByRole('button', { name: 'Reject' });
    expect(go.disabled).toBe(true);
    fireEvent.change(within(dlg).getByRole('textbox'), { target: { value: 'Missing hours' } });
    fireEvent.click(go);
    await waitFor(() => expect(state.rpc).toHaveBeenCalledWith('reject_card', { p_card: 'c1', p_reason: 'Missing hours' }));
  });

  it('Analysis and Daily Digest carry the selected card', async () => {
    await open();
    const bar = await screen.findByRole('navigation', { name: 'Review shortcuts' });
    const href = (n) => within(bar).getByRole('link', { name: n }).getAttribute('href');
    expect(href('Analysis')).toBe(`/field/job-analysis?job=100800&from=${d(1)}&to=${d(1)}`);
    expect(href('Daily Digest')).toBe(`/field/daily-digest?job=100800&date=${d(1)}&foreman=Philip+Hinkle`);
    fireEvent.click(rows()[1]);
    await waitFor(() => expect(within(screen.getByRole('navigation', { name: 'Review shortcuts' })).getByRole('link', { name: 'Daily Digest' }).getAttribute('href')).toContain('foreman=Zed+Ray'));
  });

  it('a foreman without the PM or superintendent capability is told who it is for', async () => {
    state.session = kit.session(kit.ME);
    await kit.renderField('/field/time-card-review', FieldApp);
    expect(await screen.findByText(/office, project managers and superintendents/)).toBeTruthy();
  });
});
