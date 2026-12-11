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

// The card has loaded once its lower sections are on the page.
const ready = () => screen.findByRole('region', { name: 'Materials and Subcontract Items' });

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
  it('has no inputs at all and no add/remove controls, even for the office (E1, H3)', async () => {
    state.session = officeSession;
    state.full = makeFull();
    const { container } = open();
    await ready();
    expect(container.querySelector('.tc-card').className).toContain('tc-readonly');
    expect(container.querySelectorAll('.tc-readonly input, .tc-readonly select, .tc-readonly textarea')).toHaveLength(0);
    // E10: no "Hours & Production" bar around the read-only grid.
    expect(screen.queryByText('Hours & Production')).toBeNull();
    expect(screen.getByRole('region', { name: 'Hours' }).querySelector('.tc-grid')).toBeTruthy();
    for (const n of ['Add Cost Code', 'Add Employee', 'Add Equipment', 'Pull plant tickets', '+ Material line', '+ Sub line']) {
      expect(screen.queryByRole('button', { name: n })).toBeNull();
    }
    expect(container.querySelectorAll('button.x')).toHaveLength(0);
    expect(container.textContent).not.toContain('Changing hours will send it back');
  });

  it('header shows the event lines with names and long dates; no "not yet" and no emails', async () => {
    state.session = officeSession;
    state.full = makeFull();
    const { container } = open();
    await ready();
    const lines = [...container.querySelectorAll('.tc-status-lines li')].map((l) => l.textContent.replace(/\s+/g, ' ').trim());
    await waitFor(() => expect(container.querySelector('.tc-status-lines').textContent).toContain('Chris Frazier'));
    // D2: an approved card has exactly one line, "Approved by …" with check + ring icons.
    expect(lines).toHaveLength(1);
    const head = container.querySelector('.tc-head').textContent;
    expect(head).toContain('Approved by Chris Frazier');
    expect(container.querySelector('.tc-status-lines .tc-status-when').textContent).toBe('Sunday, December 6, 2026 at 9:00 AM');
    expect(head).not.toContain('Submitted by');
    expect(head).not.toMatch(/not yet|@|by test/i);
    expect(container.querySelectorAll('.tc-status-lines li:first-child .tc-status-icons svg')).toHaveLength(2);
    // D1/D3: date title only; no job or foreman meta lines in the header.
    expect(container.querySelector('.tc-head-job')).toBeNull();
    expect(head).not.toContain('Shift 1');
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
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add Employee' })).toBeTruthy());
  });

  it("a foreman's own draft is still editable and shows a single Pending line", async () => {
    state.session = foremanSession;
    state.full = makeFull({ card: { status: 'draft', approved_at: null, approved_by: null } });
    const { container } = open();
    await ready();
    expect(container.querySelector('.tc-card').className).not.toContain('tc-readonly');
    expect(screen.getByRole('heading', { name: 'Hours & Production' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add Employee' })).toBeTruthy();
    expect(screen.getByLabelText('572100.01.10 hours for Reed, Tom').disabled).toBe(false);
    expect([...container.querySelectorAll('.tc-status-lines li')]).toHaveLength(1);
    expect(container.querySelector('.tc-status-lines li .tc-status-text').textContent).toBe('Pending');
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
    await ready();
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
    // H2: only one kind on the card, so no sub-table labels and no empty Subcontractors line.
    const box = screen.getByRole('region', { name: 'Materials and Subcontract Items' });
    expect(box.querySelector('h3')).toBeNull();
    expect(box.textContent).not.toContain('No matching records found.');
  });

  it('H2: read-only with no materials or subs is one italic "No matching records found." line', async () => {
    state.session = officeSession;
    state.full = makeFull({ rest: { mats: [], subs: [] } });
    open();
    const box = await ready();
    expect(box.querySelector('.tc-panel-body').textContent).toBe('No matching records found.');
    expect(box.querySelector('.tc-none')).toBeTruthy();
    expect(box.querySelectorAll('h3, table')).toHaveLength(0);
  });

  it('H2: both kinds on a read-only card keep their labels', async () => {
    state.session = officeSession;
    state.full = makeFull({ rest: { subs: [{ id: 'S1', sub_name: 'Acme Striping', card_cost_code_id: 'K1' }] } });
    open();
    const box = await ready();
    expect([...box.querySelectorAll('h3')].map((h) => h.textContent)).toEqual(['Materials', 'Subcontractors']);
  });

  it('editable materials get inputs, the Pick a material list and a remove ×', async () => {
    state.session = foremanSession;
    state.full = makeFull({ card: { status: 'draft' } });
    open();
    await ready();
    const table = screen.getByRole('table', { name: 'Materials' });
    expect(table.querySelector('input[aria-label="Item for Tack"]').value).toBe('Tack');
    expect(screen.getByRole('button', { name: 'Remove line' })).toBeTruthy();
  });

  it('headings sit above white boxes; Diary closed with Click to load; a draft opens Sign-off with the missing count', async () => {
    state.session = foremanSession;
    state.full = makeFull({ card: { status: 'draft', approved_at: null, approved_by: null } });
    const { container } = open();
    await ready();
    const diary = screen.getByRole('region', { name: 'Diary and Photos' });
    // H1: heading first, then the box; closed box holds only the centered link.
    expect(diary.firstElementChild.querySelector('h2.tc-sec-title').textContent).toBe('Diary and Photos');
    expect(diary.querySelector('.tc-panel-closed').textContent).toBe('▾ Click to load');
    expect(diary.querySelector('.tc-panel-closed svg')).toBeNull();
    expect(container.querySelector('.tc-bar')).toBeNull();
    const sign = await screen.findByRole('region', { name: 'Sign-off' });
    await waitFor(() => expect(sign.querySelector('.tc-sec-badge')?.textContent).toBe('2 missing'));
    expect(sign.textContent).toContain('still needed before submitting');
  });

  it('H4: an approved card keeps Sign-off collapsed and quiet; opened, answers are plain text', async () => {
    state.session = officeSession;
    state.full = makeFull({ rest: { signs: [{ id: 's1', card_employee_id: 'CE1', question_id: 'q1', answer: 'yes' }] } });
    open();
    await ready();
    const sign = await screen.findByRole('region', { name: 'Sign-off' });
    expect(sign.querySelector('.tc-sec-badge')).toBeNull();
    expect(sign.textContent).not.toMatch(/missing|still needed/);
    expect([...sign.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['▾ Click to load']);
    fireEvent.click(sign.querySelector('.tc-bar-load'));
    const body = sign.querySelector('.tc-panel-body');
    expect(body.querySelectorAll('button')).toHaveLength(0);
    expect([...body.querySelectorAll('.tc-sign-answer')].map((a) => a.textContent)).toEqual(['Yes', '—']);
    expect(body.textContent).not.toContain('still needed');
  });

  it('H9: Sign-off stays collapsed when every answer is in, with a gray summary', async () => {
    state.session = officeSession;
    state.full = makeFull({ rest: { signs: [
      { id: 's1', card_employee_id: 'CE1', question_id: 'q1', answer: 'yes' },
      { id: 's2', card_employee_id: 'CE2', question_id: 'q1', answer: 'waived' },
    ] } });
    open();
    await ready();
    const sign = screen.getByRole('region', { name: 'Sign-off' });
    expect(sign.querySelector('.tc-bar-load').getAttribute('aria-expanded')).toBe('false');
    expect(sign.querySelector('.tc-sec-summary').textContent).toBe('All sign-offs answered');
  });

  it('H3: read-only Diary is plain text, no textarea', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ photos: [] }) })));
    state.session = officeSession;
    state.full = makeFull({ card: { diary: 'Paved 2 lanes.\nRain at 3.' } });
    const { container } = open();
    await ready();
    const diary = screen.getByRole('region', { name: 'Diary and Photos' });
    fireEvent.click(diary.querySelector('.tc-bar-load'));
    expect(diary.querySelector('.tc-diary-text').textContent).toBe('Paved 2 lanes.\nRain at 3.');
    expect(container.querySelectorAll('textarea')).toHaveLength(0);
    vi.unstubAllGlobals();
  });

  it('E10: cost code notes moved to More Actions → Cost code notes (a modal)', async () => {
    state.session = officeSession;
    state.full = makeFull();
    const { container } = open();
    await ready();
    expect(container.querySelector('.tc-prod-notes')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /More Actions/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Cost code notes' }));
    expect(screen.getByRole('dialog', { name: 'Cost code notes' })).toBeTruthy();
  });

  it('Activity and Contact sit side by side; the timeline uses names and long dates', async () => {
    state.session = officeSession;
    state.full = makeFull();
    const { container } = open();
    await ready();
    const pair = container.querySelector('.tc-lower-pair');
    expect([...pair.children].map((c) => c.getAttribute('aria-label'))).toEqual(['Activity', 'Contact']);
    await waitFor(() => expect(pair.querySelector('.tc-timeline').textContent).toContain('Approved by Chris Frazier'));
    expect(pair.querySelector('.tc-timeline').textContent).toContain('Sunday, December 6, 2026');
    // H5: bold verb, smaller "by Name"; the download link sits on the heading line.
    const first = pair.querySelector('.tc-timeline li');
    expect(first.querySelector('b').textContent).toBe('Approved');
    expect(first.querySelector('small').textContent).toBe(' by Chris Frazier');
    const dl = screen.getByRole('button', { name: 'Download Revision History' });
    expect(dl.closest('.tc-sec-head')).toBeTruthy();
    expect(pair.querySelector('.tc-timeline').textContent).not.toMatch(/@|test data/i);
    expect(screen.getByRole('button', { name: /Show all changes/ })).toBeTruthy();
  });

  it('H5: foremen do not get the raw change log toggle', async () => {
    state.session = foremanSession;
    state.full = makeFull();
    open();
    await ready();
    expect(screen.queryByRole('button', { name: /Show all changes|Show every change/ })).toBeNull();
  });

  it('H6: Contact shows a dark avatar, the name in caps and an em dash for empty fields; real addresses are links', async () => {
    state.session = officeSession;
    state.full = makeFull();
    const { container } = open();
    await ready();
    const contact = screen.getByRole('region', { name: 'Contact' });
    await waitFor(() => expect(contact.querySelector('.tc-contact-row')).toBeTruthy());
    expect(contact.querySelector('.tc-contact-avatar svg')).toBeTruthy();
    expect(contact.querySelector('.tc-contact-name').textContent).toBe('TOM REED');
    expect(contact.textContent).not.toContain('[Mobile Phone]');
    expect(contact.querySelector('.tc-ph[aria-label="No mobile phone"]').textContent).toBe('—');
    const mail = contact.querySelector('a[href^="mailto:"]');
    expect(mail.getAttribute('href')).toBe('mailto:reed@x.com');
    expect(mail.textContent).toBe('reed@x.com');
    expect(container.textContent).not.toContain('Send email');
  });

  it('H6: a test address (.invalid) never becomes a mailto: link', async () => {
    state.session = officeSession;
    state.full = makeFull({ card: { foreman_email: 'test.foreman@example.invalid' } });
    const { container } = open();
    await ready();
    const contact = screen.getByRole('region', { name: 'Contact' });
    await waitFor(() => expect(contact.querySelector('.tc-contact-row')).toBeTruthy());
    expect(container.querySelector('a[href^="mailto:"]')).toBeNull();
    expect(container.innerHTML).not.toContain('.invalid');
    expect(contact.textContent).not.toMatch(/\[(E-mail|Phone|Mobile Phone)\]/);
    expect(contact.querySelector('.tc-ph[aria-label="No e-mail"]').textContent).toBe('—');
  });

  it('More Actions, Reject, Revise in that order; More Actions is a link', async () => {
    state.session = officeSession;
    state.full = makeFull();
    const { container } = open();
    await ready();
    const btns = [...container.querySelectorAll('.tc-head-actions > button, .tc-head-actions > .hj-menubutton > button')]
      .map((b) => b.textContent.trim()).filter((t) => /More Actions|Reject|Revise/.test(t));
    expect(btns).toEqual(['More Actions', 'Reject', 'Revise']);
    expect(screen.getByRole('button', { name: /More Actions/ }).className).toContain('hj-link-btn');
    expect(screen.getByRole('button', { name: 'Revise' }).querySelector('.hj-icon')).toBeTruthy();
  });

  it('D5: an approved card\'s More Actions holds Analyze Production, then the Allen extras; no disabled Delete', async () => {
    state.session = officeSession;
    state.full = makeFull();
    open();
    fireEvent.click(await screen.findByRole('button', { name: /More Actions/ }));
    const items = screen.getAllByRole('menuitem').map((m) => m.textContent.trim());
    expect(items).toEqual(['Analyze Production', 'Cost code notes', 'Daily report PDF', 'Copy to another day']);
    expect(document.querySelector('.hj-menu .hj-menu-sep')).toBeTruthy();
  });

  it('D4: a submitted card shows More Actions, a green Approve split button, Reject, Revise', async () => {
    state.session = officeSession;
    state.full = makeFull({ card: { status: 'submitted', approved_at: null, approved_by: null } });
    const { container } = open();
    await ready();
    const order = [...container.querySelectorAll('.tc-head-actions button')].map((b) => b.getAttribute('aria-label') || b.textContent.trim());
    expect(order).toEqual(['More Actions', 'Approve', 'Approve options', 'Reject', 'Revise']);
    const approve = screen.getByRole('button', { name: 'Approve' });
    expect(approve.className).toContain('approve');
    fireEvent.click(screen.getByRole('button', { name: 'Approve options' }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent.trim())).toEqual(['Approve', 'Approve & open next submitted card']);
    fireEvent.click(approve);
    await waitFor(() => expect(state.rpc).toHaveBeenCalledWith('approve_card', { p_card: 'C1' }));
    // Exactly one status line for a submitted card.
    expect(container.querySelectorAll('.tc-status-lines li')).toHaveLength(1);
  });

  it('D4: Reject is not rendered on a draft (no disabled button, no explanation)', async () => {
    state.session = officeSession;
    state.full = makeFull({ card: { status: 'draft', approved_at: null, approved_by: null } });
    const { container } = open();
    await ready();
    expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull();
    expect(container.textContent).not.toMatch(/Reject:/);
    // Delete is hidden (not disabled) for someone who cannot delete this draft.
    fireEvent.click(screen.getByRole('button', { name: /More Actions/ }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent.trim())).not.toContain('Delete');
  });

  it('D5: the foreman sees Delete on their own draft', async () => {
    state.session = foremanSession;
    state.full = makeFull({ card: { status: 'draft', approved_at: null, approved_by: null } });
    open();
    fireEvent.click(await screen.findByRole('button', { name: /More Actions/ }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent.trim())).toContain('Delete');
  });
});

describe('Setup Pass C: payroll lock and Time Card Warnings on the card (I4, I6)', () => {
  const draft = { card: { status: 'draft', submitted_at: null, submitted_by: null, approved_at: null, approved_by: null, diary: 'Paved lane 1.' } };

  it('a payroll-locked date shows the banner, keeps the card read-only and disables Submit', async () => {
    state.session = { ...foremanSession, settings: { payroll_lock: { enabled: true, from: '2026-12-01', to: '2026-12-07' } } };
    state.full = makeFull(draft);
    const { container } = open();
    await ready();
    expect(screen.getByText('This date is payroll-locked (Preferences)')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Submit' }).disabled).toBe(true);
    expect(container.querySelector('.tc-card').className).toContain('tc-readonly');
  });

  it('an open date has no banner and Submit works', async () => {
    state.session = { ...foremanSession, settings: { payroll_lock: { enabled: true, from: '2026-11-01', to: '2026-11-30' } } };
    state.full = makeFull({ ...draft, rest: { hours: [{ id: 'H1', card_cost_code_id: 'K1', card_employee_id: 'CE1', hours: 8 }] } });
    open();
    await ready();
    expect(screen.queryByText('This date is payroll-locked (Preferences)')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    await waitFor(() => expect(state.rpc).toHaveBeenCalledWith('submit_card', { p_card: 'C1' }));
  });

  it('a cost code with hours and no quantity asks "Submit anyway?" (default template warns)', async () => {
    state.session = { ...foremanSession, settings: {} };
    state.full = makeFull(draft);
    open();
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    const list = await screen.findByRole('list', { name: 'Time card warnings' });
    expect(list.textContent).toContain('Cost code missing production quantities: 572200.02.00');
    expect(list.textContent).not.toContain('Diary not sent');
    expect(screen.getByText('Submit anyway?')).toBeTruthy();
    expect(state.rpc).not.toHaveBeenCalledWith('submit_card', expect.anything());
    fireEvent.click(screen.getByRole('button', { name: 'Submit anyway' }));
    await waitFor(() => expect(state.rpc).toHaveBeenCalledWith('submit_card', { p_card: 'C1' }));
  });

  it('a template with that rule set to Ignore submits straight away', async () => {
    const t = [{ id: 'wt-001', name: 'Warning Template 001', is_default: true, rules: { missing_qty: { level: 'ignore' }, diary: { level: 'ignore' } } }];
    state.session = { ...foremanSession, settings: { timecard_warning_templates: t } };
    state.full = makeFull(draft);
    open();
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    await waitFor(() => expect(state.rpc).toHaveBeenCalledWith('submit_card', { p_card: 'C1' }));
    expect(screen.queryByText('Submit anyway?')).toBeNull();
  });
});

describe('Database Pass: server payroll lock, admin override, OT / 2nd OT', () => {
  const draft = { card: { status: 'draft', submitted_at: null, submitted_by: null, approved_at: null, approved_by: null, diary: 'Paved lane 1.' } };
  const lockedDec = { payroll_lock: { enabled: true, from: '2026-12-01', to: '2026-12-07' } };
  const adminSession = { profile: { email: 'admin@x.com', display_name: 'Pat Admin' }, isOffice: true, isAdmin: true, settings: lockedDec };

  it('an admin is never blocked in the browser on a locked date: banner says override, card stays editable, Submit calls the RPC', async () => {
    state.session = adminSession;
    state.full = makeFull({ ...draft, rest: { hours: [{ id: 'H1', card_cost_code_id: 'K1', card_employee_id: 'CE1', hours: 8 }] } });
    const { container } = open();
    await ready();
    expect(container.querySelector('.tc-locked').textContent).toMatch(/This date is payroll-locked \(Preferences\).*Admin override/);
    expect(container.querySelector('.tc-card').className).not.toContain('tc-readonly');
    const submit = screen.getByRole('button', { name: 'Submit' });
    expect(submit.disabled).toBe(false);
    fireEvent.click(submit);
    await waitFor(() => expect(state.rpc).toHaveBeenCalledWith('submit_card', { p_card: 'C1' }));
  });

  it('the database lock error from an RPC is shown as the lock message', async () => {
    state.session = { ...foremanSession, settings: {} };
    state.full = makeFull({ ...draft, rest: { hours: [{ id: 'H1', card_cost_code_id: 'K1', card_employee_id: 'CE1', hours: 8 }] } });
    state.rpc = vi.fn(async () => { throw Object.assign(new Error('This date is payroll-locked (Preferences)'), { code: 'P0001' }); });
    const { container } = open();
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    await waitFor(() => expect(container.querySelector('.error, .err, [role="alert"]')?.textContent || container.textContent).toContain('This date is payroll-locked (Preferences)'));
    expect(container.textContent).not.toContain('Error: This date');
  });

  it('OT / 2nd OT opens from the hours grid and shows Regular = Hours - OT - 2nd OT', async () => {
    state.session = { ...foremanSession, settings: {} };
    state.full = makeFull({ ...draft, rest: { hours: [{ id: 'H1', card_cost_code_id: 'K1', card_employee_id: 'CE1', hours: 10, ot_hours: 2, ot2_hours: 0.5 }] } });
    const { container } = open();
    await ready();
    expect(container.querySelector('.tc-ot-tag').textContent).toBe('OT 2 · 2nd 0.5');
    fireEvent.click(screen.getByRole('button', { name: /OT \/ 2nd OT/ }));
    const table = screen.getByRole('table', { name: 'Overtime split' });
    const cells = [...table.querySelectorAll('tbody td')].map((td) => td.querySelector('input')?.value ?? td.textContent);
    expect(cells).toEqual(['Reed, Tom', '572100.01.10', '10', '7.5', '2', '0.5']);
    fireEvent.change(screen.getByRole('textbox', { name: 'OT for Reed, Tom 572100.01.10' }), { target: { value: '9.75' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/OT plus 2nd OT cannot be more than the hours/)).toBeTruthy();
  });
});
