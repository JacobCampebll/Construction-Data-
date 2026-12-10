import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const jobs = Array.from({ length: 23 }, (_, i) => ({ job_number: String(1000 + i), job_name: `Job ${String.fromCharCode(65 + (i % 26))}${i}` }));
const data = { v_jobs: jobs, employee: [] };
vi.mock('../../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../../test/fakeDb.js');
  return { db: makeFakeDb(data), must: ({ data: d }) => d, friendly: String };
});
vi.mock('../../../lib/session.jsx', () => ({ useSession: () => ({ isOffice: true, profile: {} }) }));
vi.mock('../../../lib/files.js', () => ({ callFn: vi.fn(async () => ({ photos: [] })) }));

const { default: SelectJobModal, jobStatus, resetAllJobs } = await import('../../../components/hj/SelectJobModal.jsx');
const { foremanRows } = await import('../../../components/hj/SelectForemanModal.jsx');
const { default: DigestEntry, foremanSafety } = await import('../DigestEntry.jsx');
const { default: DigestSection } = await import('../DigestSection.jsx');
const { emptyExtras } = await import('../data.js');
const { CC_DEFAULTS } = await import('../../../lib/digest.js');

afterEach(() => { sessionStorage.clear(); resetAllJobs(); });

describe('Select Job modal (A4, A5)', () => {
  it('shows 10 rows a page with the entries text, a page jump and search anywhere', async () => {
    const onPick = vi.fn();
    render(<SelectJobModal onPick={onPick} onClose={() => {}} />);
    expect(screen.getByRole('status', { name: 'Loading' })).toBeTruthy();
    await screen.findByText('Showing 1 to 10 of 23 entries');
    expect(screen.getAllByRole('row')).toHaveLength(11);
    expect(screen.getByText('of 3')).toBeTruthy();
    const page = screen.getByRole('textbox', { name: 'Page' });
    fireEvent.change(page, { target: { value: '3' } });
    fireEvent.keyDown(page, { key: 'Enter' });
    expect(screen.getByText('Showing 21 to 23 of 23 entries')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'First page' }));
    // Sort Code descending.
    fireEvent.click(screen.getByRole('button', { name: /Code/ }));
    expect(screen.getAllByRole('row')[1].textContent).toContain('1022');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search' }), { target: { value: '01' } });
    expect(screen.getByText(/Showing 1 to \d+ of \d+ entries/).textContent).toMatch(/of [1-9]\d* entries/);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search' }), { target: { value: 'b1' } });
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows.map((r) => r.textContent)).toEqual(['1001Job B1']);
    expect(screen.getByRole('button', { name: /OK/ }).disabled).toBe(true);
    fireEvent.click(rows[0]);
    expect(rows[0].getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: /OK/ }));
    expect(onPick).toHaveBeenCalledWith({ job_number: '1001', job_name: 'Job B1' });
  });

  it('job status comes from the completion date', () => {
    expect(jobStatus({ completion_date: '2026-01-01' }, '2026-12-10')).toBe('Completed');
    expect(jobStatus({ completion_date: null }, '2026-12-10')).toBe('Active');
  });
});

describe('Select Foreman rows (A7)', () => {
  it('merges schedule foremen without an employee row, code blank', () => {
    const rows = foremanRows([{ id: 'e1', employee_no: '42980', first_name: 'Tom', last_name: 'Reed', active: true }], ['Tom Reed', 'Ann Cole']);
    expect(rows.map((r) => [r.code, r.first_name, r.last_name])).toEqual([['42980', 'Tom', 'Reed'], ['', 'Ann', 'Cole']]);
  });
});

describe('DigestSection (C18)', () => {
  it('collapses every section of one type together', () => {
    render(<><DigestSection type="safety" icon="cone" title="Safety">A body</DigestSection><DigestSection type="safety" icon="cone" title="Safety">B body</DigestSection></>);
    fireEvent.click(screen.getAllByRole('button', { name: 'Collapse Safety' })[0]);
    expect(screen.queryByText('A body')).toBeNull();
    expect(screen.queryByText('B body')).toBeNull();
    expect(JSON.parse(sessionStorage.getItem('hj:digest-collapsed'))).toEqual({ safety: true });
    fireEvent.click(screen.getAllByRole('button', { name: 'Expand Safety' })[1]);
    expect(screen.getByText('A body')).toBeTruthy();
  });
});

const group = {
  key: 'Derrick Vaught', foreman_name: 'Derrick Vaught', foreman_email: 'dv@theallen.com', job_number: '126425', job_name: 'TRIPLE CROWN',
  cards: [{ id: 'c1', shift: 1, status: 'submitted', foreman_name: 'Derrick Vaught', submitted_by: 'dv@theallen.com', submitted_at: '2026-12-09T22:18:52Z', job_number: '126425', work_date: '2026-12-09' }],
};
const extras = () => ({
  ...emptyExtras(),
  names: { 'dv@theallen.com': 'Derrick Vaught' },
  contacts: { 'dv@theallen.com': { phone: '6063790872', email: 'derrick_vaught@theallen.com' } },
  full: { c1: { diary: 'Working conditions: 6:37 AM, Partially cloudy\n\nSee daily notes for details\n\nTags: WETWORK', updated_at: '2026-12-10T11:38:00Z' } },
  audit: [{ row_id: 'c1', actor: 'dv@theallen.com', at: '2026-12-10T11:38:00Z', b: null, a: 'x' }],
  tags: { wetwork: 'Ground is Wet but Workable' },
  forms: [
    { id: 'f1', template_id: 't1', job_number: '126425', card_id: 'c1', work_date: '2026-12-09', answers: { a: 'yes', b: 'yes', c: 'no' }, submitted_by: 'dv@theallen.com' },
    { id: 'f2', template_id: 't1', job_number: '126425', card_id: null, work_date: '2026-12-09', answers: {}, submitted_by: 'someone@else.com' },
  ],
  templates: { t1: { name: 'Work Zone Checklist', fields: [{ key: 'a', type: 'yesno' }, { key: 'b', type: 'yesno' }, { key: 'c', type: 'yesno' }] } },
  meetings: [{ id: 'm1', job_number: '126425', card_id: 'c1', meeting_date: '2026-12-09', topic: 'Trenching', leader: 'Derrick Vaught' }],
  attendees: [{ meeting_id: 'm1', employee_id: 'e1', signed_at: 'x' }, { meeting_id: 'm1', employee_id: 'e2', signed_at: null }],
  cardEq: [
    { card_id: 'c1', equipment_id: 'q1', equipment: { equipment_no: 'LT-1479', description: '2026 Dodge Ram 2500' } },
    { card_id: 'c1', equipment_id: 'q2', equipment: { equipment_no: 'CH-1492', description: '2019 Komatsu PC360LC-11' } },
  ],
  trips: [{ id: 'p1', equipment_id: 'q2', work_date: '2026-12-09', card_id: 'c1', inspector: 'dv@theallen.com', items: { lights: 'ok', brakes: 'defect' } }],
});

describe('Foreman entry (C4-C17)', () => {
  it('safety rows: Allen forms by card or submitter, Equipment pre-trips, meetings, uninspected equipment', () => {
    const s = foremanSafety(group, '2026-12-09', extras(), (e) => e);
    expect(s.inspections.map((r) => [r.type, r.name, r.up, r.down])).toEqual([['Allen', 'Work Zone Checklist', 2, 1], ['Equipment', 'Pre-Trip Inspection', 1, 1]]);
    expect(s.meetings[0].attendance.pct).toBe(50);
    expect(s.uninspected.map((u) => u.text)).toEqual(['LT-1479: 2026 Dodge Ram 2500']);
  });

  it('renders contact, diary with conditions and tag, time card line, Photos & Docs and Safety', () => {
    const onEdit = vi.fn();
    const { container } = render(
      <MemoryRouter>
        <DigestEntry group={group} date="2026-12-09" day={{ prod: [], mats: [], subs: [] }} extras={extras()} ccOptions={CC_DEFAULTS} isOffice onEditDiary={onEdit} />
      </MemoryRouter>,
    );
    const contact = container.querySelector('.dg-contact');
    expect(contact.textContent).toContain('Mobile: (606) 379-0872');
    expect(contact.textContent).toContain('Other: 6063790872');
    expect(within(contact).getByRole('link', { name: 'derrick_vaught@theallen.com' }).getAttribute('href')).toBe('mailto:derrick_vaught@theallen.com');
    fireEvent.click(within(contact).getByRole('button', { name: 'More' }));
    expect(within(contact).getByRole('tooltip')).toBeTruthy();
    expect(screen.getByText('Last changed by Derrick Vaught on 12/10/2026 6:38 AM')).toBeTruthy();
    expect(container.querySelector('.dg-conditions').textContent).toBe('6:37 AM, Partially cloudy');
    expect(container.querySelector('.dg-diary').textContent).toBe('See daily notes for details');
    expect(container.querySelector('.dg-tags').textContent).toBe('WETWORK: Ground is Wet but Workable');
    expect(screen.getByText('Submitted by Derrick Vaught on 12/9/2026 5:18:52 PM')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /EDIT/ }));
    expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ id: 'c1' }));
    expect(screen.getByText('Photos & Docs (1)')).toBeTruthy();
    expect(screen.getByText('RecordedInspectionReport_f1.pdf')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Work Zone Checklist' }).getAttribute('href')).toBe('/safety/inspections/f1');
    expect(screen.getByRole('link', { name: 'Trenching' }).getAttribute('href')).toBe('/safety/meetings/m1');
    expect(screen.getByText('Attendance: 50%')).toBeTruthy();
    expect(screen.getByText('Time Card Equipment Without An Inspection')).toBeTruthy();
    expect(screen.queryByText('No Safety data available')).toBeNull();
  });

  it('hides the contact bar and Photos & Docs when there is nothing, and shows No Safety data', () => {
    const { container } = render(
      <MemoryRouter>
        <DigestEntry group={{ ...group, foreman_email: '' }} date="2026-12-09" day={{ prod: [] }} extras={emptyExtras()} ccOptions={CC_DEFAULTS} isOffice />
      </MemoryRouter>,
    );
    expect(container.querySelector('.dg-contact')).toBeNull();
    expect(screen.queryByText(/Photos & Docs/)).toBeNull();
    expect(screen.getByText('No Safety data available')).toBeTruthy();
  });

  it('hides EDIT on a Sent to Payroll card for field users', async () => {
    const g = { ...group, cards: [{ ...group.cards[0], status: 'sent_to_payroll' }] };
    render(<MemoryRouter><DigestEntry group={g} date="2026-12-09" day={{ prod: [] }} extras={extras()} ccOptions={CC_DEFAULTS} isOffice={false} /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('Sent to Payroll')).toBeTruthy());
    expect(screen.queryByRole('button', { name: /EDIT/ })).toBeNull();
  });
});

describe('Palette guardrail', () => {
  it('the digest styles use no blue or purple colors', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/pages/digest/digest.css'), 'utf8');
    expect(css).not.toMatch(/#1f6fb2|#0072c6|#337ab7|#2196f3|#1e88e5|#3f51b5|#673ab7|#9c27b0|\bblue\b|\bpurple\b/i);
    // Every hex color is a gray or an Allen token value.
    const allowed = new Set(['#166534', '#14532d', '#0f3f22', '#15803d', '#e7f2ea', '#ff9900', '#fff', '#ffffff']);
    for (const hex of css.match(/#[0-9a-f]{3,6}\b/gi) || []) {
      const h = hex.toLowerCase();
      const full = h.length === 4 ? `#${h[1]}${h[1]}${h[2]}${h[2]}${h[3]}${h[3]}` : h;
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(full.slice(i, i + 2), 16));
      expect(allowed.has(h) || (r === g && g === b), `${hex} is not a gray or an Allen color`).toBe(true);
    }
  });
});
