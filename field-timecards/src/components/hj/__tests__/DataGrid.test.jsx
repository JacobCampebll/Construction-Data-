import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import DataGrid, { sortRows, filterRows, computeTotals, paginate, bandsOf, compareValues, pageList } from '../DataGrid.jsx';

const columns = [
  { key: 'name', label: 'Name' },
  { key: 'hours', label: 'Hours', num: true, total: 'sum', band: 'Time' },
  { key: 'ot', label: 'OT', num: true, total: 'sum', band: 'Time' },
  { key: 'job', label: 'Job', hidden: true },
];
const rows = [
  { id: 1, name: 'Cal', hours: 8, ot: 1, job: '2301' },
  { id: 2, name: 'amy', hours: 10, ot: 0, job: '2302' },
  { id: 3, name: 'Bo', hours: 9, ot: 2, job: '2301' },
];

const bodyNames = () => screen.getAllByRole('row').slice(3).map((r) => within(r).getAllByRole('cell')[0].textContent);

describe('DataGrid helpers', () => {
  it('compares numbers numerically and puts blanks last', () => {
    expect(compareValues(2, 10)).toBeLessThan(0);
    expect(compareValues('9', '10')).toBeLessThan(0);
    expect(compareValues('', 'a')).toBeGreaterThan(0);
    expect(compareValues('a', null)).toBeLessThan(0);
  });

  it('sorts ascending and descending, stable for ties', () => {
    expect(sortRows(rows, columns, { key: 'hours', dir: 'asc' }).map((r) => r.id)).toEqual([1, 3, 2]);
    expect(sortRows(rows, columns, { key: 'hours', dir: 'desc' }).map((r) => r.id)).toEqual([2, 3, 1]);
    expect(sortRows(rows, columns, { key: 'name', dir: 'asc' }).map((r) => r.name)).toEqual(['amy', 'Bo', 'Cal']);
    expect(sortRows(rows, columns, { key: 'job', dir: 'asc' }).map((r) => r.id)).toEqual([1, 3, 2]);
    expect(sortRows(rows, columns, null)).toBe(rows);
  });

  it('filters per column and by search, case-insensitive', () => {
    expect(filterRows(rows, columns, { job: '2301' }).map((r) => r.id)).toEqual([1, 3]);
    expect(filterRows(rows, columns, { name: 'AM' }).map((r) => r.id)).toEqual([2]);
    expect(filterRows(rows, columns, {}, 'bo').map((r) => r.id)).toEqual([3]);
    expect(filterRows(rows, columns, { name: '   ' })).toBe(rows);
  });

  it('totals sum columns and accept functions', () => {
    expect(computeTotals(rows, columns)).toEqual({ hours: 27, ot: 3 });
    expect(computeTotals(rows, [{ key: 'n', total: (rs) => rs.length }])).toEqual({ n: 3 });
  });

  it('paginates and clamps the page', () => {
    const list = Array.from({ length: 23 }, (_, i) => i);
    expect(paginate(list, 1, 10)).toMatchObject({ page: 1, pages: 3, start: 0, end: 10 });
    expect(paginate(list, 3, 10).slice).toEqual([20, 21, 22]);
    expect(paginate(list, 9, 10).page).toBe(3);
    expect(paginate([], 1, 10)).toMatchObject({ page: 1, pages: 1, start: 0, end: 0 });
  });

  it('groups header bands from neighbouring columns', () => {
    expect(bandsOf(columns)).toEqual([{ band: '', span: 1 }, { band: 'Time', span: 2 }, { band: '', span: 1 }]);
    expect(bandsOf([{ key: 'a' }])).toBeNull();
  });

  it('builds a compact page list', () => {
    expect(pageList(1, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(pageList(6, 12)).toEqual([1, '…', 5, 6, 7, '…', 12]);
  });
});

describe('DataGrid component', () => {
  it('renders visible columns only, with a band row and filter row', () => {
    render(<DataGrid columns={columns} rows={rows} />);
    expect(screen.getByRole('columnheader', { name: /Name/ })).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: /^Job/ })).toBeNull();
    expect(screen.getByText('Time')).toBeTruthy();
    expect(screen.getByLabelText('Filter Name')).toBeTruthy();
  });

  it('cycles sort asc, desc, none when a header is clicked', () => {
    render(<DataGrid columns={columns} rows={rows} />);
    const th = screen.getByRole('columnheader', { name: /Name/ });
    fireEvent.click(th);
    expect(th.getAttribute('aria-sort')).toBe('ascending');
    expect(bodyNames()).toEqual(['amy', 'Bo', 'Cal']);
    fireEvent.click(th);
    expect(th.getAttribute('aria-sort')).toBe('descending');
    expect(bodyNames()).toEqual(['Cal', 'Bo', 'amy']);
    fireEvent.click(th);
    expect(th.getAttribute('aria-sort')).toBeNull();
    expect(bodyNames()).toEqual(['Cal', 'amy', 'Bo']);
  });

  it('filters by column and clears filters', () => {
    render(<DataGrid columns={columns} rows={rows} />);
    fireEvent.change(screen.getByLabelText('Filter Name'), { target: { value: 'b' } });
    expect(bodyNames()).toEqual(['Bo']);
    fireEvent.click(screen.getByRole('button', { name: /Clear Filters/ }));
    expect(bodyNames()).toHaveLength(3);
  });

  it('shows Nothing to display when no rows match', () => {
    render(<DataGrid columns={columns} rows={[]} />);
    expect(screen.getByText('Nothing to display')).toBeTruthy();
  });

  it('shows a spinner while loading', () => {
    render(<DataGrid columns={columns} rows={rows} loading />);
    expect(screen.getByRole('status', { name: 'Loading' })).toBeTruthy();
  });

  it('shows and hides columns from the chooser', () => {
    render(<DataGrid columns={columns} rows={rows} />);
    fireEvent.click(screen.getByRole('button', { name: /Show\/Hide Columns/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Job' }));
    expect(screen.getByRole('columnheader', { name: /^Job/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'OT' }));
    expect(screen.queryByRole('columnheader', { name: /^OT/ })).toBeNull();
  });

  it('toggles the totals row', () => {
    render(<DataGrid columns={columns} rows={rows} totalsToggle />);
    expect(screen.queryByText('Totals')).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show totals' }));
    expect(screen.getByText('Totals')).toBeTruthy();
    expect(screen.getByText('27')).toBeTruthy();
  });

  it('calls onDetails from the magnifier column', () => {
    const onDetails = vi.fn();
    render(<DataGrid columns={columns} rows={rows} onDetails={onDetails} />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Details' })[1]);
    expect(onDetails).toHaveBeenCalledWith(rows[1]);
  });

  it('pages DataTables-style with search and an info line', () => {
    const many = Array.from({ length: 25 }, (_, i) => ({ id: i, name: `Row ${i + 1}`, hours: i, ot: 0 }));
    render(<DataGrid columns={columns} rows={many} paging={{ pageSize: 10, always: true }} filterRow={false} />);
    expect(screen.getByText('Showing 1 to 10 of 25 entries')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Showing 11 to 20 of 25 entries')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Rows per page'), { target: { value: '25' } });
    expect(screen.getByText('Showing 1 to 25 of 25 entries')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'Row 2' } });
    expect(screen.getByText(/Showing 1 to 7 of 7 entries \(filtered from 25 total entries\)/)).toBeTruthy();
  });

  it('shows short lists whole, with no entries/search row (P1-13)', () => {
    const few = Array.from({ length: 25 }, (_, i) => ({ id: i, name: `Row ${i + 1}`, hours: i, ot: 0 }));
    render(<DataGrid columns={columns} rows={few} paging={{ pageSize: 10 }} filterRow={false} />);
    expect(screen.queryByLabelText('Rows per page')).toBeNull();
    expect(screen.queryByText(/Showing 1 to/)).toBeNull();
    expect(screen.getByText('Row 25')).toBeTruthy();
  });

  it('pages lists of 50 or more', () => {
    const lots = Array.from({ length: 60 }, (_, i) => ({ id: i, name: `Row ${i + 1}`, hours: i, ot: 0 }));
    render(<DataGrid columns={columns} rows={lots} paging={{ pageSize: 50 }} filterRow={false} />);
    expect(screen.getByText('Showing 1 to 50 of 60 entries')).toBeTruthy();
  });

  it('leaves sample rows out when Hide test data is on (P2-11)', () => {
    localStorage.setItem('hj:hide-test', '1');
    const rows = [{ id: 1, name: 'Real', hours: 1, ot: 0 }, { id: 2, name: 'Sample', hours: 1, ot: 0, source: 'test' }];
    render(<DataGrid columns={columns} rows={rows} filterRow={false} />);
    expect(screen.getByText('Real')).toBeTruthy();
    expect(screen.queryByText('Sample')).toBeNull();
    localStorage.removeItem('hj:hide-test');
  });

  it('exports the filtered rows as CSV', () => {
    const created = [];
    const orig = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag) => { const el = orig(tag); if (tag === 'a') { el.click = vi.fn(); created.push(el); } return el; });
    globalThis.URL.createObjectURL = vi.fn(() => 'blob:x');
    globalThis.URL.revokeObjectURL = vi.fn();
    render(<DataGrid columns={columns} rows={rows} exportName="hours" />);
    fireEvent.click(screen.getByRole('button', { name: /Export to Excel/ }));
    expect(created[0].download).toBe('hours.csv');
    expect(created[0].click).toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});

describe('row checkboxes and HCSS paging (A12)', () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ id: i + 1, name: `Row ${i + 1}` }));
  it('selects only the visible page from the header box', () => {
    const onSelect = vi.fn();
    render(<DataGrid columns={[{ key: 'name', label: 'Name' }]} rows={many} selectable onSelect={onSelect} hideToolbar filterRow={false}
      paging={{ pageSize: 25, sizes: [10, 25], always: true, hcss: true }} />);
    fireEvent.click(screen.getByLabelText('Select all rows on this page'));
    expect(onSelect).toHaveBeenLastCalledWith(many.slice(0, 25).map((r) => r.id));
    expect(screen.getByText('Showing 1 to 25 of 30 entries')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next' }).textContent).toBe('»');
  });
  it('says No data available in table when empty', () => {
    render(<DataGrid columns={[{ key: 'name', label: 'Name' }]} rows={[]} selectable hideToolbar emptyText="No data available in table"
      paging={{ pageSize: 25, always: true, hcss: true }} />);
    expect(screen.getByText('No data available in table')).toBeTruthy();
    expect(screen.getByText('Showing 0 to 0 of 0 entries')).toBeTruthy();
  });
  it('groups rows under a fixed column with counts', () => {
    const { container } = render(<DataGrid columns={[{ key: 'item', label: 'Item' }, { key: 'form', label: 'Form' }]} hideToolbar filterRow={false} groupBy="item"
      rows={[{ id: 1, item: 'Exits', form: 'A' }, { id: 2, item: 'Exits', form: 'B' }, { id: 3, item: 'PPE', form: 'A' }]} />);
    const heads = [...container.querySelectorAll('.hj-group-row')].map((r) => r.textContent.replace(/^[▸▾]\s*/, ''));
    expect(heads).toEqual(['Exits (2)', 'PPE (1)']);
  });
});
