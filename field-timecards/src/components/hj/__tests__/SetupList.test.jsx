import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import SetupList, { filterActive } from '../SetupList.jsx';

const columns = [{ key: 'code', label: 'Code' }, { key: 'description', label: 'Description' }];
const rows = [
  { id: 1, code: 'OP1', description: 'Operator', active: true },
  { id: 2, code: 'LAB', description: 'Laborer', active: false },
  { id: 3, code: 'CDL', description: 'Driver' },
];

describe('filterActive', () => {
  it('keeps active, inactive or all rows', () => {
    expect(filterActive(rows, 'active').map((r) => r.id)).toEqual([1, 3]);
    expect(filterActive(rows, 'inactive').map((r) => r.id)).toEqual([2]);
    expect(filterActive(rows, 'all')).toHaveLength(3);
  });
});

describe('SetupList', () => {
  it('renders Add and Import buttons named for the list', () => {
    const onAdd = vi.fn();
    const onImport = vi.fn();
    render(<SetupList noun="Pay Class" plural="Pay Classes" columns={columns} rows={rows} onAdd={onAdd} onImport={onImport} />);
    fireEvent.click(screen.getByRole('button', { name: /Add Pay Class/ }));
    fireEvent.click(screen.getByRole('button', { name: /Import Pay Classes/ }));
    expect(onAdd).toHaveBeenCalled();
    expect(onImport).toHaveBeenCalled();
  });

  it('hides Add and Import when no handlers are given (read only)', () => {
    render(<SetupList noun="Rate" columns={columns} rows={rows} />);
    expect(screen.queryByRole('button', { name: /Add Rate/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Import/ })).toBeNull();
  });

  it('filters with the orange Show ACTIVE select', () => {
    render(<SetupList noun="Pay Class" columns={columns} rows={rows} />);
    expect(screen.queryByText('Laborer')).toBeNull();
    fireEvent.change(screen.getByLabelText('Show active or inactive'), { target: { value: 'inactive' } });
    expect(screen.getByText('Laborer')).toBeTruthy();
    expect(screen.queryByText('Operator')).toBeNull();
    fireEvent.change(screen.getByLabelText('Show active or inactive'), { target: { value: 'all' } });
    expect(screen.getByText('Operator')).toBeTruthy();
  });

  it('puts Show ACTIVE after Export to Excel in the grid toolbar (P1-13)', () => {
    const { container } = render(<SetupList noun="Employee" plural="Employees" columns={columns} rows={rows} />);
    const bar = container.querySelector('.hj-grid-toolbar');
    const text = bar.textContent;
    expect(text.indexOf('Export to Excel')).toBeLessThan(text.indexOf('Show'));
    expect(bar.querySelector('.hj-active-label').textContent).toMatch(/employees$/);
  });

  it('keeps the CSV template inside the Import menu and notes behind a ?', () => {
    const onImport = vi.fn();
    const onTemplate = vi.fn();
    render(<SetupList noun="Vendor" plural="Vendors" columns={columns} rows={rows} onImport={onImport} onTemplate={onTemplate} help="Sample rows are marked TEST." />);
    expect(screen.queryByText(/CSV template/i)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Import Vendors/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Download CSV template/ }));
    expect(onTemplate).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Import Vendors/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Import from CSV/ }));
    expect(onImport).toHaveBeenCalled();
    expect(screen.getByRole('img', { name: 'Sample rows are marked TEST.' })).toBeTruthy();
  });

  it('has the grid toolbar and a magnifier Details column', () => {
    const onDetails = vi.fn();
    render(<SetupList noun="Pay Class" columns={columns} rows={rows} onDetails={onDetails} />);
    expect(screen.getByRole('button', { name: /Clear Filters/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Choose Columns/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Export to Excel/ })).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Details' })[0]);
    expect(onDetails).toHaveBeenCalledWith(rows[0]);
  });

  it('can render its own breadcrumb and skip the active filter', () => {
    render(<SetupList noun="Tag" trail={['Setup', 'Tags']} activeFilter={false} columns={columns} rows={rows} />);
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent).toContain('Tags');
    expect(screen.queryByLabelText('Show active or inactive')).toBeNull();
    expect(screen.getByText('Laborer')).toBeTruthy();
  });
});
