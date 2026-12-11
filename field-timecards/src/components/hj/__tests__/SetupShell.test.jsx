import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import SetupList from '../SetupList.jsx';
import GroupBars from '../GroupBars.jsx';
import RateSaveBar, { canSaveRates } from '../RateSaveBar.jsx';
import DetailHeader from '../DetailHeader.jsx';
import Breadcrumb from '../Breadcrumb.jsx';
import DataGrid from '../DataGrid.jsx';

const columns = [{ key: 'code', label: 'Code', keyCol: true }, { key: 'description', label: 'Description' }];
const rows = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, code: `C${String(i + 1).padStart(2, '0')}`, description: `Row ${i + 1}`, active: true }));

describe('SetupList variants (A6)', () => {
  it('classic: boxed Clear Filters, Choose Columns, Export to Excel, then Show ACTIVE in the toolbar', () => {
    const { container } = render(<SetupList variant="classic" noun="Employee" plural="Employees" columns={columns} rows={rows} />);
    const bar = container.querySelector('.hj-grid-toolbar.classic');
    expect([...bar.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Clear Filters', 'Choose Columns', 'Export to Excel']);
    expect(bar.querySelector('.hj-box-btn.danger').textContent).toBe('Clear Filters');
    expect(bar.querySelector('.hj-active-label').textContent).toMatch(/^ShowACTIVEINACTIVEALLemployees$/);
    expect(container.querySelector('.hj-show-row')).toBeNull();
    expect(screen.getByLabelText('Filter Code').getAttribute('placeholder')).toBe('Search');
  });

  it('grid: Show select above the card, Export · Show/Hide Columns links, no Clear Filters', () => {
    const { container } = render(<SetupList variant="grid" noun="Pay Class" plural="Pay Classes" columns={columns} rows={rows} />);
    expect(container.querySelector('.hj-show-row .hj-active-label').textContent).toMatch(/pay classes$/);
    expect(screen.getByLabelText('Show active or inactive').querySelector('option').textContent).toBe('Active');
    const bar = container.querySelector('.hj-grid-headbar');
    expect([...bar.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Export to Excel', 'Show/Hide Columns']);
    expect(bar.querySelector('.hj-active-label')).toBeNull();
    expect(screen.queryByRole('button', { name: /Clear Filters/ })).toBeNull();
    expect(screen.getByLabelText('Filter Code').getAttribute('placeholder')).toBe('Filter...');
    expect(screen.getByRole('button', { name: /Filter operator for Code/ })).toBeTruthy();
  });

  it('datatables: Show N entries, Search:, Showing x to y of z, « ‹ [n] of P › », Edit links', () => {
    const onEdit = vi.fn();
    const { container } = render(<SetupList variant="datatables" noun="Vendor" plural="Vendors" columns={columns} rows={rows} rowAction={{ label: 'Edit', icon: 'pencil', onClick: onEdit }} />);
    expect(container.querySelector('.hj-dt-length').textContent).toMatch(/^Show.*entries$/);
    expect(container.querySelector('.hj-dt-search').textContent).toBe('Search:');
    expect(screen.getByText('Showing 1 to 10 of 12 entries')).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Page' }).value).toBe('1');
    expect(screen.getByText('of 2')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Choose Columns|Show\/Hide Columns|Export to Excel/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByText('Showing 11 to 12 of 12 entries')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]);
    expect(onEdit).toHaveBeenCalledWith(rows[10]);
    expect(container.querySelector('.hj-show-row')).toBeTruthy();
  });

  it('marks invalid rows (A9)', () => {
    const { container } = render(<SetupList noun="Employee" columns={columns} rows={[{ id: 1, code: '00000', description: '' }, { id: 2, code: '1', description: 'ok' }]} rowInvalid={(r) => /^0+$/.test(r.code)} />);
    const trs = container.querySelectorAll('tbody tr');
    expect(trs[0].className).toContain('invalid');
    expect(trs[1].className).not.toContain('invalid');
  });
});

describe('DataGrid key columns and select filters (A7, B1)', () => {
  it('shades key columns and opens sorted', () => {
    const { container } = render(<DataGrid columns={columns} rows={[...rows].reverse()} initialSort={{ key: 'code', dir: 'asc' }} />);
    expect(container.querySelector('tbody td').className).toContain('hj-key-col');
    const th = container.querySelector('thead th.hj-key-col');
    expect(th.getAttribute('aria-sort')).toBe('ascending');
    expect(container.querySelector('tbody td').textContent).toBe('C01');
  });

  it('a filterSelect column filters with Select…', () => {
    const cols = [{ key: 'code', label: 'Code' }, { key: 'set', label: 'Rate Set', filterSelect: true }];
    render(<DataGrid columns={cols} rows={[{ id: 1, code: 'A', set: 'PRIVATE' }, { id: 2, code: 'B', set: 'Global rates' }]} />);
    const sel = screen.getByRole('combobox', { name: 'Filter Rate Set' });
    expect([...sel.options].map((o) => o.textContent)).toEqual(['Select…', 'Global rates', 'PRIVATE']);
    fireEvent.change(sel, { target: { value: 'PRIVATE' } });
    expect(screen.queryByText('B')).toBeNull();
    expect(screen.getByText('A')).toBeTruthy();
  });
});

describe('GroupBars (A11)', () => {
  it('renders + Add Group first, Edit links and optional Delete', () => {
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    const groups = [{ key: 'a', label: 'County', children: <p>values here</p> }, { key: 'b', label: 'PM', children: null }];
    const { container, rerender } = render(<GroupBars groups={groups} onAdd={() => {}} onEdit={onEdit} onDelete={onDelete} />);
    expect(container.querySelector('.hj-group-bars').firstElementChild.textContent).toBe('Add Group');
    fireEvent.click(screen.getByRole('button', { name: 'Edit County' }));
    expect(onEdit).toHaveBeenCalledWith(groups[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Delete PM' }));
    expect(onDelete).toHaveBeenCalledWith(groups[1]);
    expect(screen.queryByText('values here')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^County/ }));
    expect(screen.getByText('values here')).toBeTruthy();
    rerender(<GroupBars groups={groups} onAdd={() => {}} onEdit={onEdit} />);
    expect(screen.queryByRole('button', { name: /^Delete/ })).toBeNull();
  });
});

describe('RateSaveBar and DetailHeader (A12)', () => {
  it('Save stays disabled until a value changed and a date is set', () => {
    expect(canSaveRates(false, '2026-12-01')).toBe(false);
    expect(canSaveRates(true, '')).toBe(false);
    expect(canSaveRates(true, '2026-12-01')).toBe(true);
    const onSave = vi.fn();
    const { rerender } = render(<RateSaveBar dirty={false} date="" onDate={() => {}} onSave={onSave} onCancel={() => {}} onCopy={() => {}} onImport={() => {}} />);
    expect(screen.getByRole('button', { name: 'Save' }).disabled).toBe(true);
    expect(screen.getByLabelText('Apply rate changes starting from')).toBeTruthy();
    expect(['Cancel', 'Copy', 'Import'].every((n) => screen.getByRole('button', { name: n }))).toBe(true);
    rerender(<RateSaveBar dirty date="" onDate={() => {}} onSave={onSave} />);
    expect(screen.getByRole('button', { name: 'Save' }).disabled).toBe(true);
    rerender(<RateSaveBar dirty date="2026-12-11" onDate={() => {}} onSave={onSave} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalled();
  });

  it('detail header: CODE: Description, Active, Applied to N jobs, Edit tab, VIEWING CURRENT RATES', () => {
    const onEdit = vi.fn();
    const { container } = render(<DetailHeader code="PRIVATE" title="Private work" active jobsCount={3454} onViewJobs={() => {}} onEdit={onEdit} versions={[['cur', 'VIEWING CURRENT RATES']]} version="cur" />);
    expect(screen.getByRole('heading', { name: 'PRIVATE: Private work' })).toBeTruthy();
    expect(screen.getByText('Active')).toBeTruthy();
    expect(container.textContent).toContain('Applied to 3454 jobs');
    expect(screen.getByRole('button', { name: '+View/select jobs' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'VIEWING CURRENT RATES' }).className).toContain('hj-version-select');
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(onEdit).toHaveBeenCalled();
  });
});

describe('Breadcrumb links (A4)', () => {
  it('renders { label, to } parents as links; the last crumb is text', () => {
    render(<MemoryRouter><Breadcrumb trail={['Setup', 'Jobs', { label: 'Job List', to: '/setup/jobs' }, '100100']} /></MemoryRouter>);
    const nav = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(nav).getByRole('link', { name: 'Job List' }).getAttribute('href')).toBe('/setup/jobs');
    expect(within(nav).getAllByRole('link')).toHaveLength(1);
    expect(nav.textContent).toBe('SetupJobsJob List100100');
  });
});
