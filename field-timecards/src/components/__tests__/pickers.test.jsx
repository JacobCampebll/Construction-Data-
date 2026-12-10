import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const data = {
  v_jobs: (ops) => (ops.some((o) => o[0] === 'eq' && o[1] === 'on_monday_report' && o[2] === true)
    ? [
      { job_number: '226436', job_name: 'US 60 Resurfacing', customer: 'KYTC', superintendent: 'Reed', on_monday_report: true },
      { job_number: '229900', job_name: 'KY 9 Widening', customer: 'KYTC', on_monday_report: true },
    ]
    : [{ job_number: '100001', job_name: 'Old ILS job' }]),
};
vi.mock('../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../test/fakeDb.js');
  return { db: makeFakeDb(data), must: ({ data: d }) => d, friendly: String };
});
const { JobPicker, ListPicker } = await import('../ui.jsx');

describe('JobPicker', () => {
  it('lists only Monday Morning Report jobs on click, and narrows as you type', async () => {
    const onChange = vi.fn();
    render(<JobPicker value={null} onChange={onChange} />);
    const box = screen.getByRole('combobox');
    fireEvent.focus(box);
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(2));
    expect(screen.queryByText('Old ILS job')).toBeNull();
    fireEvent.change(box, { target: { value: 'widen' } });
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['229900 KY 9 Widening']);
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ job_number: '229900' }));
    fireEvent.change(box, { target: { value: '99' } });
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['229900 KY 9 Widening']);
    fireEvent.change(box, { target: { value: 'zzz' } });
    expect(screen.getByText(/No Monday Morning Report job matches/)).toBeTruthy();
  });
});

describe('ListPicker', () => {
  it('finds equipment by unit number or description', () => {
    const onChange = vi.fn();
    const items = [{ id: 'a', code: 'DT-879', label: '2022 Kenworth T880' }, { id: 'b', code: 'HT-155', label: '1998 International 2654' }];
    render(<ListPicker items={items} value="" onChange={onChange} ariaLabel="Equipment" />);
    const box = screen.getByRole('combobox', { name: 'Equipment' });
    fireEvent.focus(box);
    expect(screen.getAllByRole('option')).toHaveLength(2);
    fireEvent.change(box, { target: { value: 'kenworth' } });
    fireEvent.mouseDown(screen.getByRole('option'));
    expect(onChange).toHaveBeenCalledWith('a');
  });
});
