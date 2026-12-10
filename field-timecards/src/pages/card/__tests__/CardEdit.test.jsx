import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { makeFull, refs } from './fixtures.js';

const state = { full: null, session: null, rpc: vi.fn(async () => null) };

vi.mock('../../../lib/session.jsx', () => ({ useSession: () => state.session }));
vi.mock('../../../lib/cards.js', async (orig) => ({ ...(await orig()), loadCard: async () => state.full }));
vi.mock('../../../lib/capabilities.js', () => ({ useMyCapabilities: () => ({ caps: [], isOffice: state.session.isOffice, isAdmin: state.session.isAdmin, email: state.session.profile.email }) }));
vi.mock('../../JobSetup.jsx', () => ({ JobNotesBanner: () => null }));

// loadRefs runs real queries against the fake db; give it the fixture lists.
vi.mock('../../../lib/supabase.js', async () => {
  const { fakeDb: f, refs: r } = await import('./fixtures.js');
  const db = f({
    app_user: [{ email: 'office@x.com', display_name: 'Chris Frazier' }],
    employee: r.employees, pay_class: r.payClasses,
    signoff_question: [{ id: 'q1', prompt: 'Injured today?', sort: 1 }],
  });
  return {
    db, must: ({ data }) => data, friendly: (e) => String(e), configured: true,
    rpc: (...a) => state.rpc(...a),
  };
});

const { default: CardEdit, cardEditable } = await import('../../CardEdit.jsx');

const officeSession = { profile: { email: 'office@x.com', display_name: 'Chris Frazier' }, isOffice: true, isAdmin: false, settings: {} };
const foremanSession = { profile: { email: 'reed@x.com', display_name: 'Tom Reed' }, isOffice: false, isAdmin: false, settings: {} };

function open() {
  return render(
    <MemoryRouter initialEntries={['/card/C1']}>
      <Routes><Route path="/card/:id" element={<CardEdit />} /></Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => { state.rpc = vi.fn(async () => null); });

describe('cardEditable (P0-01)', () => {
  it('only drafts and rejected cards are editable, by their foreman or the office', () => {
    for (const status of ['submitted', 'approved', 'sent_to_payroll']) {
      expect(cardEditable({ status }, { isOffice: true, mine: true })).toBe(false);
    }
    expect(cardEditable({ status: 'draft' }, { mine: true })).toBe(true);
    expect(cardEditable({ status: 'rejected' }, { isOffice: true })).toBe(true);
    expect(cardEditable({ status: 'draft' }, {})).toBe(false);
    expect(cardEditable(null, { isOffice: true })).toBe(false);
  });
});

describe('Approved card opens read-only (P0-01, P0-02)', () => {
  it('has no live inputs or add/remove controls, even for the office', async () => {
    state.session = officeSession;
    state.full = makeFull();
    const { container } = open();
    await screen.findByText('Hours & Production');
    expect(container.querySelector('.tc-card').className).toContain('tc-readonly');
    const live = [...container.querySelectorAll('input, select, textarea')].filter((el) => !el.disabled);
    expect(live).toHaveLength(0);
    for (const n of ['+ Cost code', '+ Employee', '+ Equipment', 'Pull plant tickets', '+ Material line', '+ Sub line']) {
      expect(screen.queryByRole('button', { name: n })).toBeNull();
    }
    expect(container.querySelectorAll('button.x')).toHaveLength(0);
    expect(container.textContent).not.toContain('Changing hours will send it back');
  });

  it('header shows the event lines with names and long dates; no "not yet" and no emails', async () => {
    state.session = officeSession;
    state.full = makeFull();
    const { container } = open();
    await screen.findByText('Hours & Production');
    const lines = [...container.querySelectorAll('.tc-status-lines li')].map((l) => l.textContent.replace(/\s+/g, ' ').trim());
    await waitFor(() => expect(container.querySelector('.tc-status-lines').textContent).toContain('Chris Frazier'));
    expect(lines.length).toBeLessThanOrEqual(3);
    const head = container.querySelector('.tc-head').textContent;
    expect(head).toContain('Approved by Chris Frazier');
    expect(head).toContain('Sunday, December 6, 2026 at 9:00 AM');
    expect(head).toContain('Submitted by Reed');
    expect(head).not.toMatch(/not yet|@/);
  });

  it('Revise asks first, then reopens the card through revise_card', async () => {
    state.session = officeSession;
    state.full = makeFull();
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Revise' }));
    expect(screen.getByText(/It goes back to the foreman as a draft and approvals are cleared/)).toBeTruthy();
    expect(state.rpc).not.toHaveBeenCalled();
    state.full = makeFull({ card: { status: 'draft' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Revise' }).at(-1));
    await waitFor(() => expect(state.rpc).toHaveBeenCalledWith('revise_card', { p_card: 'C1' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '+ Employee' })).toBeTruthy());
  });

  it("a foreman's own draft is still editable and shows a single Pending line", async () => {
    state.session = foremanSession;
    state.full = makeFull({ card: { status: 'draft', approved_at: null, approved_by: null } });
    const { container } = open();
    await screen.findByText('Hours & Production');
    expect(container.querySelector('.tc-card').className).not.toContain('tc-readonly');
    expect(screen.getByRole('button', { name: '+ Employee' })).toBeTruthy();
    expect(screen.getByLabelText('572100.01.10 hours for Reed, Tom').disabled).toBe(false);
    expect([...container.querySelectorAll('.tc-status-lines li')]).toHaveLength(1);
    expect(container.querySelector('.tc-status-lines li b').textContent).toBe('Pending');
  });
});

describe('Card lower page and action cluster (P1-04, P1-05, P1-06)', () => {
  it('materials are one table row per line, plain text when read-only', async () => {
    state.session = officeSession;
    state.full = makeFull({ rest: { mats: [
      { id: 'M1', card_cost_code_id: 'K2', item: 'Tack', quantity: 120, unit: 'GAL', vendor_name: 'Marathon', ticket_number: 'T-9' },
      { id: 'M2', card_cost_code_id: 'K1', item: 'Surface mix', quantity: 372.13, unit: 'TON', loads: 18, received_installed: 'installed' },
    ] } });
    const { container } = open();
    await screen.findByText('Hours & Production');
    const table = screen.getByRole('table', { name: 'Materials' });
    const heads = [...table.querySelectorAll('thead th')].map((h) => h.textContent);
    expect(heads.slice(0, 5)).toEqual(['Item', 'Cost Type', 'Qty', 'Unit', 'Cost Code']);
    const rows = [...table.querySelectorAll('tbody tr')];
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('Marathon');
    expect(rows[0].textContent).toContain('572200.02.00');
    expect(rows[1].textContent).toContain('Installed');
    expect(table.querySelectorAll('input, select')).toHaveLength(0);
    expect(container.querySelector('.mat-card')).toBeNull();
    expect(screen.getAllByText('No matching records found.').length).toBeGreaterThan(0);
  });

  it('editable materials get inputs, the Pick a material list and a remove ×', async () => {
    state.session = foremanSession;
    state.full = makeFull({ card: { status: 'draft' } });
    open();
    await screen.findByText('Hours & Production');
    const table = screen.getByRole('table', { name: 'Materials' });
    expect(table.querySelector('input[aria-label="Item for Tack"]').value).toBe('Tack');
    expect(screen.getByRole('button', { name: 'Remove line' })).toBeTruthy();
  });

  it('plain headings; Diary closed with Click to load; Sign-off opens when answers are missing', async () => {
    state.session = officeSession;
    state.full = makeFull();
    const { container } = open();
    await screen.findByText('Hours & Production');
    expect(container.querySelector('.tc-bar-title svg')).toBeNull();
    const diary = screen.getByRole('region', { name: 'Diary and Photos' });
    expect(diary.textContent).toContain('▾ Click to load');
    const sign = await screen.findByRole('region', { name: 'Sign-off' });
    await waitFor(() => expect(sign.querySelector('.tc-bar-badge')?.textContent).toBe('2 missing'));
  });

  it('Sign-off stays collapsed when every answer is in', async () => {
    state.session = officeSession;
    state.full = makeFull({ rest: { signs: [
      { id: 's1', card_employee_id: 'CE1', question_id: 'q1', answer: 'yes' },
      { id: 's2', card_employee_id: 'CE2', question_id: 'q1', answer: 'waived' },
    ] } });
    open();
    await screen.findByText('Hours & Production');
    const sign = screen.getByRole('region', { name: 'Sign-off' });
    expect(sign.querySelector('.tc-bar-toggle').getAttribute('aria-expanded')).toBe('false');
  });

  it('Activity and Contact sit side by side; the timeline uses names and long dates', async () => {
    state.session = officeSession;
    state.full = makeFull();
    const { container } = open();
    await screen.findByText('Hours & Production');
    const pair = container.querySelector('.tc-lower-pair');
    expect([...pair.children].map((c) => c.getAttribute('aria-label'))).toEqual(['Activity', 'Contact']);
    await waitFor(() => expect(pair.querySelector('.tc-timeline').textContent).toContain('Approved by Chris Frazier'));
    expect(pair.querySelector('.tc-timeline').textContent).toContain('Sunday, December 6, 2026');
    expect(screen.getByRole('button', { name: /Download Revision History/ })).toBeTruthy();
    expect(pair.textContent).not.toMatch(/@x\.com/);
  });

  it('More Actions, Reject, Revise in that order; More Actions is a link', async () => {
    state.session = officeSession;
    state.full = makeFull();
    const { container } = open();
    await screen.findByText('Hours & Production');
    const btns = [...container.querySelectorAll('.tc-head-actions > button, .tc-head-actions > .hj-menubutton > button')]
      .map((b) => b.textContent.trim()).filter((t) => /More Actions|Reject|Revise/.test(t));
    expect(btns).toEqual(['More Actions', 'Reject', 'Revise']);
    expect(screen.getByRole('button', { name: /More Actions/ }).className).toContain('hj-link-btn');
    expect(screen.getByRole('button', { name: 'Revise' }).querySelector('.hj-icon')).toBeTruthy();
  });
});
