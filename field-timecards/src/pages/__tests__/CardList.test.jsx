import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const calls = [];
const data = {
  time_card: [
    { id: 'c1', job_number: '226436', job_name: 'US 60 Resurfacing', work_date: '2026-12-08', shift: 1, foreman_name: 'Tom Reed', status: 'submitted', card_hours: [{ hours: 8, card_employee_id: 'e1' }] },
    { id: 'c2', job_number: '226437', job_name: 'KY 80 Widening', work_date: '2026-12-07', shift: 2, foreman_name: 'Ann Lee', status: 'approved', card_hours: [] },
  ],
};
vi.mock('../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../test/fakeDb.js');
  return {
    db: makeFakeDb(data),
    must: ({ data: d, error }) => { if (error) throw error; return d; },
    rpc: async (fn, args) => { calls.push([fn, args]); return null; },
    friendly: (e) => String(e?.message || e),
    configured: true,
  };
});
vi.mock('../../lib/session.jsx', () => ({ useSession: () => ({ weekStart: 1, isOffice: true }) }));
vi.mock('../../lib/foremen.js', () => ({ loadForemen: async () => [], whereForeman: (q) => q }));

const { default: CardList, LIST_COLUMNS } = await import('../CardList.jsx');

describe('Time card list table view (P2-09)', () => {
  it('uses the HeavyJob column order and bulk-approves checked submitted cards', async () => {
    render(<MemoryRouter initialEntries={['/cards?view=table&status=submitted']}><CardList /></MemoryRouter>);
    const table = await screen.findByRole('table', { name: 'Time cards' });
    const heads = [...table.querySelectorAll('thead th')].map((t) => t.textContent).filter(Boolean);
    expect(heads).toEqual(LIST_COLUMNS.map(([, l]) => l));
    expect(heads).toEqual(['Date', 'Foreman', 'Job', 'Job Description', 'Shift', 'Status', 'Labor Hours']);
    fireEvent.click(within(table).getByRole('checkbox', { name: /Select 226436/ }));
    fireEvent.click(screen.getByRole('button', { name: /Approve selected \(1\)/ }));
    await waitFor(() => expect(calls).toEqual([['approve_card', { p_card: 'c1' }]]));
  });
});
