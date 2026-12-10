// Reports Pass 1, Section A: the HeavyJob report grid (DataGrid variant="hjReport").
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, within, act } from '@testing-library/react';
import DataGrid, { sortRows, nextSort, sortList, groupTree, groupPaths, toTsv } from '../DataGrid.jsx';

const columns = [
  { key: 'job', label: 'Job' },
  { key: 'code', label: 'Cost Code' },
  { key: 'work_date', label: 'Date' },
  { key: 'hours', label: 'Hours', num: true, total: 'sum' },
];
const rows = [
  { id: 1, job: '100', code: 'B', work_date: '2026-12-07', hours: 8 },
  { id: 2, job: '200', code: 'A', work_date: '2026-12-08', hours: 4 },
  { id: 3, job: '100', code: 'A', work_date: '2026-12-08', hours: 2 },
  { id: 4, job: '200', code: 'B', work_date: '2026-12-07', hours: 6 },
  { id: 5, job: '100', code: 'A', work_date: '2026-12-07', hours: 1 },
];
const grid = (props = {}) => render(<DataGrid variant="hjReport" columns={columns} rows={rows} totalsToggle rowGroups
  groupHint="Drag a column header here to group by that column" exportName="test" {...props} />);
const bodyIds = (c) => [...c.querySelectorAll('tbody tr:not(.hj-group-row)')].map((r) => r.querySelector('td').textContent + r.querySelectorAll('td')[1].textContent);

afterEach(() => { vi.restoreAllMocks(); });

describe('multi-sort (A16)', () => {
  it('sorts by several keys in order', () => {
    const out = sortRows(rows, columns, [{ key: 'job', dir: 'asc' }, { key: 'code', dir: 'asc' }, { key: 'work_date', dir: 'desc' }]);
    expect(out.map((r) => r.id)).toEqual([3, 5, 1, 2, 4]);
    expect(sortRows(rows, columns, [{ key: 'hours', dir: 'desc' }]).map((r) => r.id)).toEqual([1, 4, 2, 3, 5]);
    expect(sortRows(rows, columns, [])).toBe(rows);
  });

  it('click sorts alone; Shift+click adds, flips and drops a key', () => {
    expect(sortList({ key: 'a', dir: 'asc' })).toEqual([{ key: 'a', dir: 'asc' }]);
    let s = nextSort([], 'job');
    expect(s).toEqual([{ key: 'job', dir: 'asc' }]);
    s = nextSort(s, 'code', true);
    expect(s).toEqual([{ key: 'job', dir: 'asc' }, { key: 'code', dir: 'asc' }]);
    s = nextSort(s, 'code', true);
    expect(s[1]).toEqual({ key: 'code', dir: 'desc' });
    expect(nextSort(s, 'code', true)).toEqual([{ key: 'job', dir: 'asc' }]);
    expect(nextSort(s, 'code')).toEqual([{ key: 'code', dir: 'asc' }]);
    expect(nextSort([{ key: 'job', dir: 'asc' }], 'job')).toEqual([{ key: 'job', dir: 'desc' }]);
    expect(nextSort([{ key: 'job', dir: 'desc' }], 'job')).toEqual([]);
  });

  it('shows the arrow and order number in the headers', () => {
    const { container } = grid({ initialSort: [{ key: 'job', dir: 'asc' }, { key: 'code', dir: 'asc' }] });
    const head = container.querySelector('thead tr:not(.hj-filter-row):not(.hj-band-row)');
    const th = (name) => [...head.querySelectorAll('th')].find((t) => t.querySelector('.hj-th').firstChild.textContent === name);
    expect(th('Job').textContent).toBe('Job↑1');
    expect(th('Cost Code').textContent).toBe('Cost Code↑2');
    fireEvent.click(th('Date'), { shiftKey: true });
    expect(th('Date').textContent).toBe('Date↑3');
    fireEvent.click(th('Hours'));
    expect(th('Hours').textContent).toBe('Hours↑1');
    expect(th('Job').textContent).toBe('Job');
  });
});

describe('toolbar (A12, A15)', () => {
  it('has HeavyJob\'s buttons in order and an always-visible search box', () => {
    const { container } = grid();
    const bar = container.querySelector('.hj-report-tools');
    const names = within(bar).getAllByRole('button').map((b) => b.getAttribute('aria-label') || b.textContent);
    expect(names).toEqual(['Show Totals', 'Expand All', 'Collapse All', 'Export', 'Copy rows']);
    expect(within(bar).getByRole('searchbox', { name: 'Search' })).toBeTruthy();
    expect(container.querySelectorAll('tbody tr')).toHaveLength(5);
    // Clear Filters only shows once a filter is set.
    expect(within(bar).queryByRole('button', { name: /Clear Filters/ })).toBeNull();
    fireEvent.change(within(bar).getByRole('searchbox', { name: 'Search' }), { target: { value: '200' } });
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(within(bar).getByRole('button', { name: /Clear Filters/ })).toBeTruthy();
  });

  it('Show Totals is a toggle button; hidden when nothing totals', () => {
    const { container, unmount } = grid();
    const btn = screen.getByRole('button', { name: /Show Totals/ });
    expect(btn.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(btn);
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector('.hj-totals').textContent).toContain('21');
    unmount();
    render(<DataGrid variant="hjReport" columns={columns.map((c) => ({ ...c, total: undefined }))} rows={rows} totalsToggle />);
    expect(screen.queryByRole('button', { name: /Show Totals/ })).toBeNull();
  });

  it('the export menu offers Excel, PDF and Show/Hide Columns', () => {
    grid();
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    const items = screen.getAllByRole('menuitem').map((m) => m.textContent);
    expect(items).toEqual(['Export to Excel (.csv)', 'Export to PDF', 'Show/Hide Columns…']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Show/Hide Columns…' }));
    expect(screen.getByRole('list', { name: 'Columns' })).toBeTruthy();
  });

  it('copies the visible rows as tab-separated text', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    grid();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy rows' })); });
    expect(writeText.mock.calls[0][0].split('\n')[0]).toBe('Job\tCost Code\tDate\tHours');
    expect(screen.getByRole('status').textContent).toBe('Copied 5 rows');
    expect(toTsv([{ a: 'x\ty' }], [{ key: 'a', label: 'A' }])).toBe('A\nx y');
  });
});

describe('row groups (A13, A14)', () => {
  it('starts grouped, shows "Column: value (N)" and nests one level per column', () => {
    const { container } = grid({ initialGroups: ['job', 'code'] });
    expect(container.querySelector('.hj-group-bar').textContent).not.toContain('Drag a column header');
    const heads = [...container.querySelectorAll('tr.hj-group-row')].map((r) => r.textContent.replace(/^[▸▾]\s*/, ''));
    expect(heads).toEqual(['Job: 100 (3)', 'Cost Code: B (1)', 'Cost Code: A (2)', 'Job: 200 (2)', 'Cost Code: A (1)', 'Cost Code: B (1)']);
    // Subtotals only with Show Totals on.
    expect(container.querySelector('tr.hj-group-row').textContent).not.toContain('11');
    fireEvent.click(screen.getByRole('button', { name: /Show Totals/ }));
    expect(container.querySelector('tr.hj-group-row').textContent).toContain('11');
  });

  it('shows the hint when nothing is grouped', () => {
    const { container } = grid();
    expect(container.querySelector('.hj-group-bar').textContent).toContain('Drag a column header here to group by that column');
    expect(screen.getByRole('button', { name: 'Expand All' }).disabled).toBe(true);
  });

  it('Collapse All folds every group at every level; Expand All opens them', () => {
    const { container } = grid({ initialGroups: ['job', 'code'] });
    fireEvent.click(screen.getByRole('button', { name: 'Collapse All' }));
    expect([...container.querySelectorAll('tr.hj-group-row')].map((r) => r.textContent.replace(/^[▸▾]\s*/, ''))).toEqual(['Job: 100 (3)', 'Job: 200 (2)']);
    expect(container.querySelectorAll('tr.hj-grouped')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Expand All' }));
    expect(container.querySelectorAll('tr.hj-group-row')).toHaveLength(6);
    expect(container.querySelectorAll('tr.hj-grouped')).toHaveLength(5);
    // One group folds on its own.
    fireEvent.click(within(container.querySelector('tr.hj-group-row')).getByRole('button'));
    expect(container.querySelectorAll('tr.hj-grouped')).toHaveLength(2);
  });

  it('Expand All / Collapse All also open and close row details', () => {
    const { container } = grid({ rowDetail: (r) => (r.job === '100' ? <span className="detail">detail {r.id}</span> : null) });
    expect(screen.getByRole('button', { name: 'Expand All' }).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Expand All' }));
    expect(container.querySelectorAll('.detail')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Collapse All' }));
    expect(container.querySelectorAll('.detail')).toHaveLength(0);
  });

  it('groupTree / groupPaths list every level', () => {
    const t = groupTree(rows, columns, ['job', 'code']);
    expect(t.map((g) => [g.value, g.rows.length])).toEqual([['100', 3], ['200', 2]]);
    expect(groupPaths(t)).toHaveLength(6);
    expect(groupTree(rows, columns, ['nope'])).toBeNull();
  });
});

describe('header funnels and filter cells (A17)', () => {
  it('opens the operator menu with Clear and turns green when filtered', () => {
    const { container } = grid();
    const funnel = screen.getByRole('button', { name: 'Filter options for Hours' });
    fireEvent.click(funnel);
    const menu = screen.getByRole('menu');
    expect(within(menu).getAllByRole('menuitemradio').map((b) => b.textContent.trim())).toEqual(['⊃ Contains', '= Equals', '< Less than', '> Greater than', '≠ Not equal']);
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: /Greater than/ }));
    fireEvent.change(screen.getByLabelText('Filter Hours'), { target: { value: '4' } });
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Filter options for Hours' }).className).toContain('on');
    fireEvent.click(screen.getByRole('button', { name: 'Filter options for Hours' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Clear/ }));
    expect(container.querySelectorAll('tbody tr')).toHaveLength(5);
  });

  it('date columns pick one date (equals)', () => {
    const { container } = grid();
    expect(screen.getByRole('button', { name: 'Pick a date for Date' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Date date'), { target: { value: '2026-12-08' } });
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(screen.getByLabelText('Filter Date').value).toBe('2026-12-08');
  });
});
