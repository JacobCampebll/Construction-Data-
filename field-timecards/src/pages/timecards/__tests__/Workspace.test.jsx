import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const tables = {
  time_card: [],
  v_crew_schedule_jobs: [],
  employee: [{ employee_no: '6333' }],
  v_foremen: [],
  job_tag: [{ job_number: '226436' }, { job_number: '226436' }, { job_number: '225901' }],
  v_jobs: [{ job_number: '226436' }],
};
const session = { profile: { email: 'reed@x.com', display_name: 'Tom Reed', employee_id: 'E1', role: 'foreman' }, isOffice: false, weekStart: 0 };
vi.mock('../../../lib/session.jsx', () => ({ useSession: () => session }));
vi.mock('../../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../../test/fakeDb.js');
  const db = makeFakeDb(tables);
  return {
    db, must: ({ data, error }) => { if (error) throw error; return data; },
    rpc: vi.fn(async () => 'NEW'), friendly: (e) => String(e?.message || e), configured: true,
  };
});

const { db } = await import('../../../lib/supabase.js');
const { default: SplitLayout } = await import('../SplitLayout.jsx');
const { default: PinnedList } = await import('../PinnedList.jsx');
const { default: Landing } = await import('../Landing.jsx');
const { filterSections } = await import('../filters.jsx');
const { fetchCards } = await import('../Workspace.jsx');
const { defaultListFilter } = await import('../../../lib/timecards.js');

const wrap = (ui, path = '/cards') => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="*" element={ui} />
      <Route path="/card/:id" element={<p>opened card</p>} />
    </Routes>
  </MemoryRouter>,
);
const TODAY = '2026-12-10';
const cards = [
  { id: 'c1', work_date: '2026-12-09', foreman_name: 'Tom Reed', job_number: '226436', job_name: 'US 60', status: 'approved', shift: 1 },
  { id: 'c2', work_date: '2026-12-09', foreman_name: 'Ana Lopez', job_number: '226436', job_name: 'US 60', status: 'sent_to_payroll', shift: 1, accounting_reviewed_at: '2026-12-09T20:00:00Z' },
  { id: 'c3', work_date: '2026-12-05', foreman_name: 'Bo Hall', job_number: '225901', job_name: 'KY 4', status: 'submitted', shift: 2 },
  { id: 'c4', work_date: '2026-12-05', foreman_name: 'Al Day', job_number: '225901', job_name: 'KY 4', status: 'draft', shift: 1 },
];
const listProps = (over = {}) => ({
  cards, loading: false, selectedId: 'c1', view: 'list', onView: vi.fn(), onRefresh: vi.fn(), onUnpin: vi.fn(), onPin: vi.fn(), onHide: vi.fn(),
  filterSections: filterSections({ isOffice: true, foremen: [{ foreman_key: 'K', foreman_name: 'Tom Reed', employee_no: '6333' }], tags: [{ id: 't1', name: 'Paving' }] }),
  filterValue: defaultListFilter('all', TODAY, 0), onApplyFilter: vi.fn(), isOffice: true, ...over,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-10T17:00:00Z'));
  db.calls.length = 0;
});

describe('Landing (A1–A6)', () => {
  it('title strip above two left-aligned cards with real buttons', () => {
    const { container } = wrap(<Landing />);
    const title = container.querySelector('.tc-landing-title');
    expect(title.textContent).toBe('How do you want to create your time card?');
    // The strip holds only the title; the cards are its sibling.
    expect(title.querySelector('.tc-create-card')).toBeNull();
    expect(title.nextElementSibling.className).toBe('tc-landing-cards');
    for (const [name, btn] of [['Create a New Time Card', 'Start from Scratch'], ['Copy a Time Card to Today', 'Copy Previous']]) {
      const card = screen.getByRole('region', { name });
      expect(within(card).getByRole('heading', { name }).tagName).toBe('H3');
      expect(within(card).getByRole('button', { name: btn }).className).toContain('outline');
    }
    expect(screen.queryByRole('link', { name: /Create a New Time Card/ })).toBeNull();
  });

  it('Start from Scratch expands in place; Create New waits for a job', async () => {
    const { container } = wrap(<Landing />);
    fireEvent.click(screen.getByRole('button', { name: 'Start from Scratch' }));
    const card = screen.getByRole('region', { name: 'Create a New Time Card' });
    expect(card.className).toContain('is-active');
    expect(screen.getByRole('region', { name: 'Copy a Time Card to Today' }).className).toContain('is-compact');
    const labels = [...card.querySelectorAll('.tc-create-label')].map((l) => l.textContent);
    expect(labels).toEqual(['Date', 'Job (You can add more jobs later)', 'Foreman']);
    expect(within(card).getByLabelText('Date').value).toBe(TODAY);
    expect(within(card).getByRole('button', { name: 'Click to select' })).toBeTruthy();
    await waitFor(() => expect(card.textContent).toContain('6333: Tom Reed'));
    const create = within(card).getByRole('button', { name: 'Create New' });
    expect(create.disabled).toBe(true);
    expect(card.textContent).not.toContain('Pick a job');
    expect(container.querySelector('select')).toBeNull(); // a foreman's Foreman is plain text
    // The other card still switches modes.
    fireEvent.click(screen.getByRole('button', { name: 'Copy Previous' }));
    expect(screen.getByRole('region', { name: 'Copy a Time Card to Today' }).className).toContain('is-active');
  });

  it('/new opens the scratch form pre-expanded and a ?job= link enables Create New', async () => {
    tables.v_jobs = [{ job_number: '226436', job_name: 'US 60' }];
    wrap(<Landing initialMode="scratch" />, '/new?job=226436');
    const card = screen.getByRole('region', { name: 'Create a New Time Card' });
    await waitFor(() => expect(card.textContent).toContain('226436: US 60'));
    const create = within(card).getByRole('button', { name: 'Create New' });
    expect(create.disabled).toBe(false);
    fireEvent.click(create);
    await waitFor(() => expect(db.calls.some((c) => c.table === 'time_card' && c.ops.some(([op, row]) => op === 'insert' && row.job_number === '226436' && row.work_date === TODAY))).toBe(true));
  });

  it('Copy Previous: Copy waits for a card, then copies it to today', async () => {
    const { rpc } = await import('../../../lib/supabase.js');
    tables.time_card = [{ id: 'old1', work_date: '2026-12-07', job_number: '226436', job_name: 'US 60', shift: 1, status: 'approved' }];
    wrap(<Landing initialMode="copy" />, '/new?mode=copy');
    const card = screen.getByRole('region', { name: 'Copy a Time Card to Today' });
    expect(within(card).getByRole('heading', { name: 'Copy a Time Card to Today' })).toBeTruthy();
    const copy = within(card).getByRole('button', { name: 'Copy' });
    expect(copy.disabled).toBe(true);
    fireEvent.click(await within(card).findByRole('radio', { name: 'Mon, Dec 7 · 226436: US 60' }));
    expect(copy.disabled).toBe(false);
    expect(within(card).getByRole('checkbox', { name: 'Copy hours too' }).checked).toBe(false);
    fireEvent.click(copy);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('copy_card', { p_source: 'old1', p_work_date: TODAY, p_include_hours: false }));
    await screen.findByText('opened card');
    tables.time_card = [];
  });
});

describe('SplitLayout (B6)', () => {
  it('shows the work area and the pinned list', () => {
    wrap(<SplitLayout left={<p>card</p>} right={<p>list</p>} />);
    expect(screen.getByText('card')).toBeTruthy();
    expect(within(screen.getByRole('complementary', { name: 'Time card list' })).getByText('list')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Show time card list' })).toBeNull();
  });
  it('un-pinned floats the same list; the card gets the full width', () => {
    const { container } = wrap(<SplitLayout left={<p>card</p>} right={<p>list</p>} pinned={false} />);
    expect(container.querySelector('.tc-split').className).toContain('unpinned');
    const aside = screen.getByRole('complementary', { name: 'Time card list' });
    expect(aside.className).toContain('tc-floating');
    expect(within(aside).getByText('list')).toBeTruthy();
  });
  it('closed with X, a thin rail brings it back', () => {
    const onShow = vi.fn();
    wrap(<SplitLayout left={<p>card</p>} right={<p>list</p>} pinned={false} hidden onShow={onShow} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show time card list' }));
    expect(onShow).toHaveBeenCalled();
  });
  it('dragging the handle moves the panel and remembers the spot', () => {
    // jsdom has no PointerEvent; a MouseEvent carries the coordinates.
    if (!window.PointerEvent) window.PointerEvent = class extends MouseEvent {};
    const { container } = wrap(<SplitLayout left={<p>card</p>} right={<PinnedList {...listProps({ pinned: false })} />} pinned={false} />);
    const aside = container.querySelector('.tc-right');
    aside.getBoundingClientRect = () => ({ left: 900, top: 80, width: 300, height: 600 });
    const handle = screen.getByRole('button', { name: 'Move time card list' });
    fireEvent.pointerDown(handle, { clientX: 910, clientY: 90 });
    fireEvent.pointerMove(window, { clientX: 710, clientY: 140 });
    fireEvent.pointerUp(window);
    expect(aside.style.left).toBe('700px');
    expect(aside.style.top).toBe('130px');
    expect(JSON.parse(localStorage.getItem('hj.cards.panelPos'))).toEqual({ x: 700, y: 130 });
  });
  it('phone focus hides the list while a card is open', () => {
    const { container } = wrap(<SplitLayout left={<p>card</p>} right={<p>list</p>} phoneFocus />);
    expect(container.querySelector('.tc-split').className).toContain('phone-focus');
  });
});

describe('PinnedList (B1–B5)', () => {
  it('groups cards under TODAY / YESTERDAY / weekday date bars', () => {
    const { container } = wrap(<PinnedList {...listProps()} />);
    expect([...container.querySelectorAll('.tc-date-bar')].map((b) => b.textContent)).toEqual(['YESTERDAY, Dec 9', 'SAT, Dec 5']);
  });
  it('rows: name, clock + shift and "JOB: NAME"; a third line only for Sent to Payroll', () => {
    const { container } = wrap(<PinnedList {...listProps()} />);
    const rows = [...container.querySelectorAll('.tc-row')];
    expect(rows[2].querySelector('.tc-row-shift').textContent).toBe('2');
    expect(rows[2].querySelector('.tc-row-jobtext').textContent).toBe('225901: KY 4');
    expect(rows[2].querySelector('.tc-row-shift svg')).toBeTruthy();
    expect(rows.map((r) => Boolean(r.querySelector('.tc-row-status')))).toEqual([false, true, false, false]);
    expect(rows[1].querySelector('.tc-row-status').textContent).toBe('Sent to Payroll');
    const text = container.querySelector('.tc-list-scroll').textContent;
    expect(text).not.toMatch(/Approved|Submitted|Pending|not yet/);
  });
  it('status icons: plane for submitted, check + ring for approved, filled when reviewed, none for drafts', () => {
    const { container } = wrap(<PinnedList {...listProps()} />);
    const rows = container.querySelectorAll('.tc-row');
    const icons = (row) => [...row.querySelectorAll('.hj-steps > .hj-status-icon')].map((x) => x.getAttribute('aria-label') || (x.className.includes('st-ring') ? 'ring' : '?'));
    expect(icons(rows[0])).toEqual(['Approved', 'ring']);
    expect(icons(rows[1])).toEqual(['Approved', 'Reviewed']);
    expect(icons(rows[2])).toEqual(['Submitted']);
    expect(rows[3].querySelector('.hj-steps')).toBeNull();
  });
  it('marks the selected card with the gray bar and links each row', () => {
    wrap(<PinnedList {...listProps()} />);
    const sel = screen.getByRole('link', { name: /Tom Reed/ });
    expect(sel.className).toContain('selected');
    expect(sel.getAttribute('href')).toBe('/card/c1');
    expect(screen.getByRole('link', { name: /Ana Lopez/ }).className).not.toContain('selected');
  });
  it('toolbar is exactly Filter / Refresh / Un-Pin; New Time Card centered below; Table view in the footer', () => {
    const p = listProps();
    const { container } = wrap(<PinnedList {...p} />);
    const tools = [...container.querySelectorAll('.tc-list-toolbar > *')].map((b) => b.textContent);
    expect(tools).toEqual(['Filter', 'Refresh', 'Un-Pin']);
    fireEvent.click(screen.getByRole('button', { name: /Refresh/ }));
    fireEvent.click(screen.getByRole('button', { name: /Un-Pin/ }));
    fireEvent.click(screen.getByRole('button', { name: /Filter/ }));
    expect(p.onRefresh).toHaveBeenCalled();
    expect(p.onUnpin).toHaveBeenCalled();
    expect(p.onView).toHaveBeenCalledWith('filter');
    expect(screen.getByRole('link', { name: /New Time Card/ }).closest('.tc-list-links')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Table view/ }).closest('.tc-list-foot')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Table view/ }).getAttribute('href')).toBe('/cards?view=table');
  });
  it('floating: drag handle, X, and the third cell reads Pin', () => {
    const p = listProps({ pinned: false });
    wrap(<PinnedList {...p} />);
    expect(screen.getByRole('button', { name: 'Move time card list' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close time card list' }));
    expect(p.onHide).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Pin' }));
    expect(p.onPin).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /Un-Pin/ })).toBeNull();
  });
  it('Job and Foreman sorts show a flat list', () => {
    const { container } = wrap(<PinnedList {...listProps({ sort: 'foreman' })} />);
    expect(container.querySelectorAll('.tc-date-bar')).toHaveLength(0);
    expect(container.querySelectorAll('.tc-row')).toHaveLength(4);
  });
  it('foremen do not get the Table view', () => {
    wrap(<PinnedList {...listProps({ isOffice: false })} />);
    expect(screen.queryByRole('link', { name: /Table view/ })).toBeNull();
  });
  it('shows Nothing to display for an empty list', () => {
    wrap(<PinnedList {...listProps({ cards: [] })} />);
    expect(screen.getByText('Nothing to display')).toBeTruthy();
  });
});

describe('Time card filter view (C1–C8)', () => {
  it('keeps the "Time Cards" bar, a back link and no second header or X', () => {
    const p = listProps({ view: 'filter' });
    const { container } = wrap(<PinnedList {...p} />);
    expect(container.querySelector('.tc-list-title').textContent).toBe('Time Cards');
    expect(container.querySelector('.hj-filter-head')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    for (const l of ['Date', 'Jobs', 'Foremen', 'Status', 'Options']) expect(screen.getByText(l, { selector: '.hj-section-bar' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Back to time card list/ }));
    expect(p.onView).toHaveBeenCalledWith('list');
    expect(p.onApplyFilter).not.toHaveBeenCalled();
  });
  it('Date: Last Pay Week / This Pay Week / Custom, two unlabeled dates', () => {
    wrap(<PinnedList {...listProps({ view: 'filter', weekStart: 0 })} />);
    const sel = screen.getByLabelText('Date range');
    expect([...sel.options].map((o) => o.textContent)).toEqual(['Last Pay Week', 'This Pay Week', 'Custom']);
    expect(sel.value).toBe('thisPayWeek');
    expect(screen.getByLabelText('From').value).toBe('2026-12-06');
    expect(screen.getByLabelText('To').value).toBe('2026-12-12');
    fireEvent.change(sel, { target: { value: 'lastPayWeek' } });
    expect(screen.getByLabelText('From').value).toBe('2026-11-29');
  });
  it('Jobs: Active (default) / By Job Tags / Custom', () => {
    wrap(<PinnedList {...listProps({ view: 'filter' })} />);
    const g = screen.getByRole('radiogroup', { name: 'Jobs' });
    expect(within(g).getAllByRole('radio').map((r) => r.parentElement.textContent)).toEqual(['Active', 'By Job Tags', 'Custom']);
    expect(within(g).getByRole('radio', { name: 'Active' }).checked).toBe(true);
    fireEvent.click(within(g).getByRole('radio', { name: 'By Job Tags' }));
    expect(screen.getByRole('checkbox', { name: 'Paving' })).toBeTruthy();
  });
  it('Status: Submitted, Approved, Reviewed, Sent to Payroll, then Include Rejected; Options: Max Results and Sort', () => {
    const p = listProps({ view: 'filter' });
    const { container } = wrap(<PinnedList {...p} />);
    expect([...container.querySelectorAll('.hj-tristate-label')].map((x) => x.textContent)).toEqual(['Submitted', 'Approved', 'Reviewed', 'Sent to Payroll']);
    const rej = screen.getByRole('checkbox', { name: 'Include Rejected' });
    expect(rej.checked).toBe(true);
    expect(rej.closest('.hj-tristate')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Approved' })).getByRole('radio', { name: 'Yes' }));
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Reviewed' })).getByRole('radio', { name: 'No' }));
    fireEvent.click(rej);
    expect(screen.getByLabelText('Max Results').value).toBe('100');
    fireEvent.change(screen.getByLabelText('Max Results'), { target: { value: '25' } });
    const sort = screen.getByRole('radiogroup', { name: 'Time Cards Sort Order' });
    expect(within(sort).getByRole('radio', { name: 'Date' }).checked).toBe(true);
    fireEvent.click(within(sort).getByRole('radio', { name: 'Job' }));
    fireEvent.click(screen.getByRole('button', { name: /Apply/ }));
    const v = p.onApplyFilter.mock.calls[0][0];
    expect(v.status).toEqual({ submitted: 'both', approved: 'yes', reviewed: 'no', sent: 'both' });
    expect(v.rejected).toBe(false);
    expect(v.max).toBe(25);
    expect(v.sort).toBe('job');
    expect(p.onView).toHaveBeenCalledWith('list');
  });
  it('custom foreman lists "employee_no: name"', () => {
    wrap(<PinnedList {...listProps({ view: 'filter' })} />);
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Foremen' })).getByRole('radio', { name: 'Custom' }));
    expect([...screen.getByRole('combobox', { name: 'Foreman' }).options].map((o) => o.textContent)).toContain('6333: Tom Reed');
  });
  it('foremen get no Foremen section', () => {
    const s = filterSections({ isOffice: false, foremen: [] });
    expect(s.map((x) => x.key)).toEqual(['date', 'jobs', 'status', 'options']);
  });
});

describe('fetchCards (B7, C3, C5, C6)', () => {
  const opsOf = () => db.calls.find((c) => c.table === 'time_card').ops;
  it('applies Max Results, the sort order, Reviewed and the date range', async () => {
    const f = { ...defaultListFilter('all', TODAY, 0), jobs: 'all', max: 25, sort: 'job', status: { reviewed: 'yes' } };
    await fetchCards(f, 'all', session.profile, []);
    const ops = opsOf();
    expect(ops).toContainEqual(['limit', 25]);
    expect(ops.filter(([o]) => o === 'order').map(([, c]) => c)).toEqual(['job_number', 'work_date', 'foreman_name']);
    expect(ops).toContainEqual(['not', 'accounting_reviewed_at', 'is', null]);
    expect(ops).toContainEqual(['gte', 'work_date', '2026-12-06']);
    expect(ops).toContainEqual(['lte', 'work_date', '2026-12-12']);
    // Reviewed = Yes: a draft can never be reviewed.
    expect(ops.find(([o, c]) => o === 'in' && c === 'status')[2]).not.toContain('draft');
  });
  it('By Job Tags limits to the tagged jobs; Active uses the active job list', async () => {
    await fetchCards({ ...defaultListFilter('all', TODAY, 0), jobs: 'tags', tags: ['t1'] }, 'all', session.profile, []);
    expect(opsOf()).toContainEqual(['in', 'job_number', ['226436', '225901']]);
    db.calls.length = 0;
    await fetchCards(defaultListFilter('all', TODAY, 0), 'all', session.profile, []);
    expect(db.calls.some((c) => c.table === 'v_jobs')).toBe(true);
    expect(opsOf()).toContainEqual(['in', 'job_number', ['226436']]);
  });
  it('the table view asks for hours too', async () => {
    await fetchCards({ ...defaultListFilter('all', TODAY, 0), jobs: 'all' }, 'all', session.profile, [], { withHours: true });
    expect(opsOf()[0][1]).toContain('card_hours(hours,card_employee_id)');
  });
});
