import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import SplitLayout from '../SplitLayout.jsx';
import PinnedList from '../PinnedList.jsx';
import Landing from '../Landing.jsx';
import { filterSections } from '../filters.jsx';
import { defaultListFilter } from '../../../lib/timecards.js';

const wrap = (ui) => render(<MemoryRouter>{ui}</MemoryRouter>);
const cards = [
  { id: 'c1', work_date: '2026-12-05', foreman_name: 'Tom Reed', job_number: '226436', job_name: 'US 60', status: 'approved', shift: 1 },
  { id: 'c2', work_date: '2026-12-05', foreman_name: 'Ana Lopez', job_number: '226436', job_name: 'US 60', status: 'sent_to_payroll', shift: 1 },
  { id: 'c3', work_date: '2026-12-04', foreman_name: 'Bo Hall', job_number: '225901', job_name: 'KY 4', status: 'draft', shift: 2 },
];
const listProps = (over = {}) => ({
  cards, loading: false, selectedId: 'c1', view: 'list', onView: vi.fn(), onRefresh: vi.fn(), onUnpin: vi.fn(),
  filterSections: filterSections({ isOffice: true, foremen: [{ foreman_key: 'K', foreman_name: 'Tom Reed' }] }),
  filterValue: defaultListFilter('all', '2026-12-09'), onApplyFilter: vi.fn(), isOffice: true, ...over,
});

describe('Landing (C1)', () => {
  it('offers start from scratch and copy previous', () => {
    wrap(<Landing />);
    expect(screen.getByText('How do you want to create your time card?')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Create a New Time Card/ }).getAttribute('href')).toBe('/new');
    expect(screen.getByRole('link', { name: /Copy a Time Card to Today/ }).getAttribute('href')).toBe('/new?mode=copy');
    expect(screen.getByText('Start from Scratch').className).toContain('outline');
    expect(screen.getByText('Copy Previous').className).toContain('outline');
    // Title on top, tinted circle, outlined button at the bottom (P0-10).
    const tile = screen.getByRole('link', { name: /Create a New Time Card/ });
    expect([...tile.children].map((c) => c.className || c.tagName)).toEqual(['H3', 'tc-create-icon', 'btn hj-btn outline tc-create-btn']);
  });
});

describe('SplitLayout (C2)', () => {
  it('shows the work area and the pinned list', () => {
    wrap(<SplitLayout left={<p>card</p>} right={<p>list</p>} />);
    expect(screen.getByText('card')).toBeTruthy();
    expect(within(screen.getByRole('complementary', { name: 'Time card list' })).getByText('list')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Pin time card list' })).toBeNull();
  });
  it('un-pinned shows a Pin rail', () => {
    const onPin = vi.fn();
    const { container } = wrap(<SplitLayout left={<p>card</p>} right={<p>list</p>} pinned={false} onPin={onPin} />);
    expect(container.querySelector('.tc-split').className).toContain('unpinned');
    fireEvent.click(screen.getByRole('button', { name: 'Pin time card list' }));
    expect(onPin).toHaveBeenCalled();
  });
  it('phone focus hides the list while a card is open', () => {
    const { container } = wrap(<SplitLayout left={<p>card</p>} right={<p>list</p>} phoneFocus />);
    expect(container.querySelector('.tc-split').className).toContain('phone-focus');
  });
});

describe('PinnedList (C2, C12)', () => {
  it('groups cards under gray date bars', () => {
    const { container } = wrap(<PinnedList {...listProps()} />);
    expect([...container.querySelectorAll('.tc-date-bar')].map((b) => b.textContent)).toEqual(['SAT, Dec 5', 'FRI, Dec 4']);
    expect([...container.querySelectorAll('.tc-row-status')].map((x) => x.textContent)).toEqual(['Approved', 'Sent to Payroll', 'Pending']);
    expect(screen.getByText(/225901 KY 4 · Shift 2/)).toBeTruthy();
  });
  it('marks the selected card and links each row', () => {
    wrap(<PinnedList {...listProps()} />);
    const sel = screen.getByRole('link', { name: /Tom Reed/ });
    expect(sel.className).toContain('selected');
    expect(sel.getAttribute('href')).toBe('/card/c1');
    expect(screen.getByRole('link', { name: /Ana Lopez/ }).className).not.toContain('selected');
  });
  it('shows status icons: three steps lit by progress, empty circle for pending', () => {
    const { container } = wrap(<PinnedList {...listProps()} />);
    const rows = container.querySelectorAll('.tc-row');
    const lit = (row) => [...row.querySelectorAll('[data-on]')].map((x) => x.dataset.on).join('');
    expect(lit(rows[0])).toBe('110');
    expect(lit(rows[1])).toBe('111');
    expect(rows[2].querySelector('.st-draft')).toBeTruthy();
  });
  it('toolbar: Filter, Refresh, Un-Pin, New Time Card, office Table view', () => {
    const p = listProps();
    wrap(<PinnedList {...p} />);
    fireEvent.click(screen.getByRole('button', { name: /Refresh/ }));
    fireEvent.click(screen.getByRole('button', { name: /Un-Pin/ }));
    fireEvent.click(screen.getByRole('button', { name: /Filter/ }));
    expect(p.onRefresh).toHaveBeenCalled();
    expect(p.onUnpin).toHaveBeenCalled();
    expect(p.onView).toHaveBeenCalledWith('filter');
    expect(screen.getByRole('link', { name: /New Time Card/ }).getAttribute('href')).toBe('/new');
    expect(screen.getByRole('link', { name: /Table/ }).getAttribute('href')).toBe('/cards?view=table');
    expect(screen.getByRole('link', { name: /Table/ }).closest('.tc-list-toolbar')).toBeTruthy();
    expect(screen.getByRole('link', { name: /New Time Card/ }).closest('.tc-list-links')).toBeTruthy();
  });
  it('status words carry a HeavyJob icon ($ sent, check approved)', () => {
    const { container } = wrap(<PinnedList {...listProps()} />);
    const st = [...container.querySelectorAll('.tc-row-status')];
    expect(st[0].querySelector('svg')).toBeTruthy();
    expect(st[1].querySelector('svg')).toBeTruthy();
    expect(st[2].querySelector('svg')).toBeNull(); // Pending
  });
  it('foremen do not get the Table view', () => {
    wrap(<PinnedList {...listProps({ isOffice: false })} />);
    expect(screen.queryByRole('link', { name: /Table/ })).toBeNull();
  });
  it('shows Nothing to display for an empty list', () => {
    wrap(<PinnedList {...listProps({ cards: [] })} />);
    expect(screen.getByText('Nothing to display')).toBeTruthy();
  });
});

describe('Time card filter view (C9)', () => {
  it('swaps in the filter panel with a back link', () => {
    const p = listProps({ view: 'filter' });
    wrap(<PinnedList {...p} />);
    for (const l of ['Date', 'Jobs', 'Foremen', 'Status', 'Options']) expect(screen.getByText(l, { selector: '.hj-section-bar' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Back to time card list/ }));
    expect(p.onView).toHaveBeenCalledWith('list');
  });
  it('applies tri-state status choices and Include rejected', () => {
    const p = listProps({ view: 'filter' });
    wrap(<PinnedList {...p} />);
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Approved' })).getByRole('radio', { name: 'Yes' }));
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Sent to Payroll' })).getByRole('radio', { name: 'No' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Include rejected' }));
    fireEvent.click(screen.getByRole('button', { name: /Apply/ }));
    const v = p.onApplyFilter.mock.calls[0][0];
    expect(v.status).toEqual({ submitted: 'both', approved: 'yes', sent: 'no' });
    expect(v.options).toEqual([]);
    expect(p.onView).toHaveBeenCalledWith('list');
  });
  it('custom foreman shows the foreman picker', () => {
    wrap(<PinnedList {...listProps({ view: 'filter' })} />);
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Foremen' })).getByRole('radio', { name: 'Custom' }));
    expect(screen.getByLabelText('Foreman')).toBeTruthy();
  });
  it('foremen get no Foremen section', () => {
    const s = filterSections({ isOffice: false, foremen: [] });
    expect(s.map((x) => x.key)).toEqual(['date', 'jobs', 'status', 'options']);
  });
});
