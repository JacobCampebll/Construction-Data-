import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';

// 1,946 jobs; TEST01 and 122107 sit past row 1,000. The fake honors .range() and, like
// PostgREST, never answers more than 1,000 rows at a time.
const JOBS = Array.from({ length: 1944 }, (_, i) => ({ job_number: String(200000 + i), job_name: `Job ${i}` }))
  .concat({ job_number: 'TEST01', job_name: 'TEST JOB' }, { job_number: '122107', job_name: 'KY 9 Widening' })
  .sort((a, b) => a.job_number.localeCompare(b.job_number));
const pages = [];
const data = {
  v_jobs: (ops) => {
    const r = ops.find((o) => o[0] === 'range');
    if (!r) return JOBS.slice(0, 1000);
    pages.push([r[1], r[2]]);
    return JOBS.slice(r[1], Math.min(r[2] + 1, r[1] + 1000));
  },
};
vi.mock('../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../test/fakeDb.js');
  return { db: makeFakeDb(data), must: ({ data: d }) => d, friendly: String };
});
const { default: SelectJobModal, loadAllJobs, resetAllJobs } = await import('../hj/SelectJobModal.jsx');

const info = () => document.querySelector('.hj-pick-info .small').textContent;

describe('Select Job: every job, past the 1,000-row cap', () => {
  it('loadAllJobs reads every page and returns all 1,946 jobs', async () => {
    resetAllJobs(); pages.length = 0;
    const rows = await loadAllJobs();
    expect(rows).toHaveLength(1946);
    expect(pages).toEqual([[0, 999], [1000, 1999]]);
  });

  it('the Field App Select Job dialog counts the real total and finds jobs by code and description', async () => {
    resetAllJobs();
    const onPick = vi.fn();
    render(<SelectJobModal onPick={onPick} onClose={() => {}} />);
    await waitFor(() => expect(info()).toBe('Showing 1 to 10 of 1946 entries'));
    const search = screen.getByRole('searchbox', { name: 'Search' });
    fireEvent.change(search, { target: { value: '122107' } });
    await waitFor(() => expect(info()).toBe('Showing 1 to 1 of 1 entries'));
    expect(screen.getByText('KY 9 Widening')).toBeTruthy();
    fireEvent.change(search, { target: { value: 'test01' } });
    await waitFor(() => expect(screen.getByText('TEST JOB')).toBeTruthy());
    fireEvent.change(search, { target: { value: 'WIDENING' } });
    await waitFor(() => expect(screen.getByText('122107')).toBeTruthy());
    fireEvent.doubleClick(screen.getByText('122107'));
    expect(onPick).toHaveBeenCalledWith({ job_number: '122107', job_name: 'KY 9 Widening' });
  });

  it('the End-Of-Job Review picker (filters variant) also lists 1,946 jobs and filters by code', async () => {
    resetAllJobs();
    render(<SelectJobModal variant="filters" onPick={() => {}} onClose={() => {}} />);
    await waitFor(() => expect(info()).toBe('Showing 1 to 10 of 1946 entries'));
    fireEvent.change(screen.getByRole('textbox', { name: 'Filter Code' }), { target: { value: 'TEST01' } });
    await waitFor(() => expect(info()).toBe('Showing 1 to 1 of 1 entries'));
    expect(within(document.querySelector('.hj-pick-table tbody')).getByText('TEST JOB')).toBeTruthy();
  });
});
