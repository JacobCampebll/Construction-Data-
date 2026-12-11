import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { makeFull, refs } from './fixtures.js';

vi.mock('../../../lib/supabase.js', async () => {
  const { fakeDb: f } = await import('./fixtures.js');
  return { db: f({ v_hours_detail: [
    { employee_id: 'E1', hours: 34, is_hour_code: false },
    { employee_id: 'E1', hours: 4, is_hour_code: true },
    { equipment_id: 'Q1', hours: 5, is_hour_code: false },
  ] }), must: ({ data }) => data, friendly: (e) => String(e), configured: true };
});
vi.mock('../../../lib/session.jsx', () => ({ useSession: () => ({ weekStart: 1, isOffice: true }) }));

const { default: HoursTab } = await import('../HoursTab.jsx');

const grid = (editable = false, full = makeFull()) => render(
  <MemoryRouter>
    <HoursTab full={full} refs={refs} editable={editable} reload={vi.fn()} reloadHeader={vi.fn()} setErr={vi.fn()} />
  </MemoryRouter>,
);
const tableText = (el) => [...el.querySelectorAll('tr')].map((r) => [...r.children].map((c) => c.textContent.trim()));

describe('Hours & Production grid', () => {
  it('foreman block with avatar, name and shift (C7)', () => {
    const { container } = grid();
    const cell = container.querySelector('.tc-foreman-cell');
    expect(cell.textContent).toContain('Tom Reed');
    expect(cell.textContent).toContain('Shift 1');
    // D7: dark gray people avatar stacked over the name, then a clock + Shift link.
    expect(cell.querySelector('.tc-foreman-avatar svg')).toBeTruthy();
    expect(cell.querySelector('.hj-avatar')).toBeNull();
    expect(cell.querySelector('.tc-foreman-name').textContent).toBe('Tom Reed');
    expect(cell.querySelector('.tc-shift-link svg')).toBeTruthy();
  });

  it('black job bar spans the cost code columns, full name in the title (C5, E7)', () => {
    const { container } = grid();
    const bar = container.querySelector('.tc-jobbar');
    expect(bar.textContent).toBe('226436: US 60 RESURFACING');
    expect(bar.getAttribute('colspan')).toBe('3');
    expect(bar.getAttribute('title')).toBe('226436: US 60 Resurfacing');
  });

  it('cost code headers with description and N / M badges only where they apply (C5)', () => {
    const { container } = grid();
    const heads = [...container.querySelectorAll('.tc-code-row th')];
    expect(heads.map((h) => h.querySelector('.col-code').textContent)).toEqual(['572100.01.10', '572200.02.00', 'WX']);
    expect(heads[0].querySelector('.col-desc').textContent).toBe('Asphalt surface');
    expect([...heads[0].querySelectorAll('.tc-badge')].map((b) => b.textContent)).toEqual(['N']);
    expect([...heads[1].querySelectorAll('.tc-badge')].map((b) => b.textContent)).toEqual(['M']);
    expect(heads[2].querySelector('.tc-badges')).toBeNull();
  });

  it('read-only cost code header: code, description, badges, then the quantity strip last (E6)', () => {
    const { container } = grid();
    const heads = [...container.querySelectorAll('.tc-code-row th')];
    expect(heads.map((h) => h.querySelector('.tc-col-qtybar').textContent.trim())).toEqual(['372.13 TON', '', '']);
    expect(heads[0].lastElementChild.className).toBe('tc-col-qtybar');
    const order = [...heads[0].querySelector('.tc-col-head').children].map((x) => x.className);
    expect(order).toEqual(['col-code', 'col-desc', 'tc-badges']);
    expect(container.querySelector('.tc-col-qty')).toBeNull();
    expect(container.querySelector('.tc-qty-row')).toBeNull();
    expect(container.querySelector('.tc-sheet')).toBeTruthy();
  });

  it('editable cards get quantity and unit inputs in the footer', () => {
    grid(true);
    expect(screen.getByLabelText('572100.01.10 quantity').value).toBe('372.13');
    expect(screen.getByLabelText('572100.01.10 unit').value).toBe('ton');
    expect(screen.queryByLabelText('WX quantity')).toBeNull();
  });

  it('interleaves equipment under its operator; read-only has no Unassigned divider (C6, E9)', () => {
    const { container } = grid();
    const rows = [...container.querySelectorAll('tbody tr')].map((r) => r.className.split(' ')[0] + ':' + r.querySelector('th').textContent.replace(/\s+/g, ' ').trim());
    expect(rows).toEqual([
      'tc-emp-row:1001Reed, TomOP1Operator',
      'tc-emp-row:1002Lopez, AnaLABLaborer',
      'tc-eq-row:└EX-210Excavator',
      'tc-eq-row:RL-3Roller',
    ]);
    const eq = container.querySelectorAll('tr.tc-eq-row');
    expect(eq[0].className).toContain('linked');
    expect(eq[1].className).toContain('unassigned');
  });

  it('drafts keep the Unassigned Equipment divider', () => {
    const { container } = grid(true);
    expect(container.querySelector('tr.tc-group-row').textContent).toBe('Unassigned Equipment');
  });

  it('equipment: bold unit id stacked over the description, no "/", no Operator line (E4)', () => {
    const { container } = grid();
    const th = container.querySelector('tr.tc-eq-row th');
    expect(th.querySelector('b.tc-eq-no').textContent).toBe('EX-210');
    expect(th.querySelector('.tc-eq-desc').textContent).toBe('Excavator');
    expect(th.textContent).not.toContain('/');
    expect(th.textContent).not.toContain('Operator');
  });

  it('read-only employee cell: number (bold) / name / pay class / description (P1-03)', () => {
    const { container } = grid();
    const tom = container.querySelector('tr.tc-emp-row th');
    expect(tom.querySelector('.tc-person-no').tagName).toBe('B');
    expect([...tom.querySelectorAll('.tc-person > *')].map((x) => x.textContent)).toEqual(['1001', 'Reed, Tom', 'OP1', 'Operator']);
    expect(tom.querySelector('select')).toBeNull();
  });

  it('Start/End stays blank; Total is the bold day over a week pill; equipment shows the day only (E4, E5)', async () => {
    const { container } = grid();
    expect(screen.getByRole('columnheader', { name: 'Start/End' })).toBeTruthy();
    const tom = container.querySelector('tr.tc-emp-row');
    const tot = tom.querySelector('.tc-tot');
    expect(tot.querySelector('b').textContent).toBe('10');
    // 34 worked + 4 other on other cards this week, plus today's 10, over 40: red.
    await waitFor(() => expect(tot.querySelector('span.tc-wk-pill').textContent).toBe('48'));
    expect(tot.className).toContain('over');
    expect(tom.querySelector('td.tc-se-col').textContent).toBe('');
    expect(tom.querySelector('td.tc-se-col').getAttribute('title')).toBeNull();
    const ex = container.querySelector('tr.tc-eq-row .tc-tot');
    expect(ex.querySelector('b').textContent).toBe('7');
    expect(ex.querySelector('span')).toBeNull();
    expect(screen.getByRole('button', { name: 'Weekly Hours' })).toBeTruthy();
  });

  it('read-only cells are plain bold text with 0 for empty; no inputs or selects in the grid (E1, E2)', () => {
    const { container } = grid(false);
    expect(container.querySelectorAll('.tc-grid input, .tc-grid select, .tc-grid textarea').length).toBe(0);
    const tom = [...container.querySelector('tr.tc-emp-row').querySelectorAll('td.tc-hrs')].map((c) => c.textContent);
    expect(tom).toEqual(['8', '2', '0']);
    const ex = [...container.querySelector('tr.tc-eq-row').querySelectorAll('td.tc-hrs b')].map((c) => c.textContent);
    expect(ex).toEqual(['7', '0', '0']);
  });

  it('no Labor / Equipment subtotal rows on read-only cards; drafts keep them (E8)', () => {
    const { container, unmount } = grid(false);
    expect(container.querySelectorAll('tr.subtotal').length).toBe(0);
    unmount();
    const d = grid(true);
    expect([...d.container.querySelectorAll('tr.subtotal th')].map((t) => t.textContent)).toEqual(['Labor', 'Equipment']);
  });

  it('Weekly Hours opens a modal: two tabs, Worked/Other split and a Total row equal to the sum (G1–G4)', async () => {
    const full = makeFull({ rest: { hours: [...makeFull().hours, { id: 'H4', card_cost_code_id: 'K3', card_employee_id: 'CE2', hours: 3 }] } });
    grid(false, full);
    await waitFor(() => expect(document.querySelector('.tc-wk-pill')?.textContent).toBe('48'));
    fireEvent.click(screen.getByRole('button', { name: 'Weekly Hours' }));
    const dlg = screen.getByRole('dialog', { name: 'Total Hours for Time Card(s)' });
    expect(within(dlg).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Employees', 'Equipment']);
    const t = dlg.querySelector('table');
    const rows = tableText(t);
    // Two header rows: day label over Worked/Other, WEEK OF MM/DD over Worked/Other/Total.
    expect(rows[0]).toEqual(['', 'SATURDAY', 'WEEK OF 11/30']);
    expect(rows[1]).toEqual(['Worked', 'Other', 'Worked', 'Other', 'Total']);
    expect(rows[2]).toEqual(['Reed, Tom', '10', '', '44', '4', '48']);
    expect(rows[3]).toEqual(['Lopez, Ana', '0', '3', '0', '3', '3']);
    expect(rows[4]).toEqual(['Total', '10', '3', '44', '7', '51']);
    expect(t.querySelector('tfoot tr').className).toBe('tc-wk-total');
    // Names link to Employee Detail for the pay week.
    expect(within(dlg).getByRole('link', { name: 'Reed, Tom' }).getAttribute('href')).toBe('/reports/employee-detail?employee=1001&from=2026-11-30&to=2026-12-06');
    fireEvent.click(within(dlg).getByRole('tab', { name: 'Equipment' }));
    const eq = tableText(dlg.querySelector('table'));
    expect(eq[2]).toEqual(['EX-210 Excavator', '7', '', '12', '', '12']);
    expect(eq[3]).toEqual(['RL-3 Roller', '0', '', '0', '', '0']);
    expect(eq[4]).toEqual(['Total', '7', '', '12', '', '12']);
    // Close, ✕ and Esc all close it.
    const foot = dlg.querySelector('.tc-wk-foot button');
    expect(foot.textContent).toBe('Close');
    fireEvent.click(foot);
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Weekly Hours' }));
    fireEvent.click(screen.getByRole('dialog').querySelector('.modal-head button'));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Weekly Hours' }));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Enter and arrows move down and up the same cost code (P2-12)', () => {
    grid(true);
    const tom = screen.getByLabelText('572100.01.10 hours for Reed, Tom');
    const ana = screen.getByLabelText('572100.01.10 hours for Lopez, Ana');
    tom.focus();
    fireEvent.keyDown(tom, { key: 'Enter' });
    expect(document.activeElement).toBe(ana);
    fireEvent.keyDown(ana, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(tom);
    fireEvent.keyDown(tom, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(ana);
  });

  it('editable cards: add links in place, borderless inputs in the same cells (F1, F3)', () => {
    const { container } = grid(true);
    for (const n of ['Add Cost Code', 'Add Employee', 'Add Equipment']) {
      const b = screen.getByRole('button', { name: n });
      expect(b.className).toContain('hj-link-btn');
      expect(b.querySelector('svg')).toBeTruthy();
    }
    expect(screen.getByRole('button', { name: 'Add Cost Code' }).closest('th').className).toContain('tc-addcol-head');
    expect(screen.getByRole('button', { name: 'Add Employee' }).closest('tr').className).toBe('tc-add-row');
    expect(screen.queryByRole('button', { name: '+ Employee' })).toBeNull();
    const tom = screen.getByLabelText('572100.01.10 hours for Reed, Tom');
    expect(tom.disabled).toBe(false);
    expect(tom.closest('td').className).toBe('cell tc-hrs');
    expect(container.querySelector('.tc-grid-actions')).toBeNull();
    expect(screen.getByRole('button', { name: 'Shift 1' })).toBeTruthy();
  });

  it('Add Employee opens the existing picker', () => {
    grid(true);
    fireEvent.click(screen.getByRole('button', { name: 'Add Employee' }));
    expect(screen.getByRole('dialog', { name: 'Add employees' })).toBeTruthy();
  });
});

describe('Field App variant (B2)', () => {
  it('variant="field" puts the date badge in the corner and drops the add links', () => {
    const { container } = render(
      <MemoryRouter>
        <HoursTab full={makeFull()} refs={refs} editable reload={vi.fn()} reloadHeader={vi.fn()} setErr={vi.fn()} variant="field" />
      </MemoryRouter>,
    );
    const corner = container.querySelector('.tc-foreman-cell');
    expect(corner.querySelector('.fa-date-badge')).toBeTruthy();
    expect(corner.querySelector('.tc-foreman-avatar')).toBeNull();
    expect(screen.queryByRole('button', { name: /Add Employee/ })).toBeNull();
    expect(container.querySelector('.tc-sheet').classList.contains('fa-sheet')).toBe(true);
  });

  it('default render keeps the add links', () => {
    render(
      <MemoryRouter>
        <HoursTab full={makeFull()} refs={refs} editable reload={vi.fn()} reloadHeader={vi.fn()} setErr={vi.fn()} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: /Add Employee/ })).toBeTruthy();
    expect(document.querySelector('.fa-date-badge')).toBeNull();
  });
});
