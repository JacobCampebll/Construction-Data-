import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { makeFull, refs } from './fixtures.js';

vi.mock('../../../lib/supabase.js', async () => {
  const { fakeDb: f } = await import('./fixtures.js');
  return { db: f({ v_hours_detail: [{ employee_id: 'E1', hours: 34 }] }), must: ({ data }) => data, friendly: (e) => String(e), configured: true };
});
vi.mock('../../../lib/session.jsx', () => ({ useSession: () => ({ weekStart: 1, isOffice: true }) }));

const { default: HoursTab } = await import('../HoursTab.jsx');

const grid = (editable = false, full = makeFull()) => render(
  <HoursTab full={full} refs={refs} editable={editable} reload={vi.fn()} reloadHeader={vi.fn()} setErr={vi.fn()} />,
);

describe('Hours & Production grid', () => {
  it('foreman block with avatar, name and shift (C7)', () => {
    const { container } = grid();
    const cell = container.querySelector('.tc-foreman-cell');
    expect(cell.textContent).toContain('Tom Reed');
    expect(cell.textContent).toContain('Shift 1');
    expect(cell.querySelector('.hj-avatar').textContent).toBe('TR');
  });

  it('black job bar spans the cost code columns (C5)', () => {
    const { container } = grid();
    const bar = container.querySelector('.tc-jobbar');
    expect(bar.textContent).toBe('226436: US 60 RESURFACING');
    expect(bar.getAttribute('colspan')).toBe('3');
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

  it('quantity footer shows quantity and unit, blank for hour codes (C5)', () => {
    const { container } = grid();
    const cells = [...container.querySelectorAll('.tc-qty-row .tc-qty-cell')];
    expect(cells.map((c) => c.textContent)).toEqual(['372.13 TON', '', '']);
  });

  it('editable cards get quantity and unit inputs in the footer', () => {
    grid(true);
    expect(screen.getByLabelText('572100.01.10 quantity').value).toBe('372.13');
    expect(screen.getByLabelText('572100.01.10 unit').value).toBe('ton');
    expect(screen.queryByLabelText('WX quantity')).toBeNull();
  });

  it('interleaves equipment under its operator, unlinked equipment at the bottom (C6)', () => {
    const { container } = grid();
    const rows = [...container.querySelectorAll('tbody tr')].map((r) => r.className.split(' ')[0] + ':' + r.querySelector('th').textContent.replace(/\s+/g, ' ').trim());
    expect(rows.slice(0, 5)).toEqual([
      'tc-emp-row:1001Reed, Tom' + 'OP1 · Operator',
      'tc-emp-row:1002Lopez, Ana' + 'LAB · Laborer',
      'tc-eq-row:EX-210Excavator' + 'Operator: Lopez, Ana',
      'tc-group-row:Unassigned Equipment',
      'tc-eq-row:RL-3Roller',
    ]);
    const eq = container.querySelectorAll('tr.tc-eq-row');
    expect(eq[0].className).toContain('linked');
    expect(eq[1].className).toContain('unassigned');
  });

  it('Start/End column and a Total box with day over week (C7)', () => {
    const { container } = grid();
    expect(screen.getByRole('columnheader', { name: 'Start/End' })).toBeTruthy();
    const tom = container.querySelector('tr.tc-emp-row');
    const box = tom.querySelector('.tc-tot-box');
    expect(box.querySelector('b').textContent).toBe('10');
    expect(within(tom).getAllByText('—')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Weekly Hours' })).toBeTruthy();
  });

  it('shows hours in the cells and keeps them read-only when the card is locked', () => {
    grid(false);
    const cell = screen.getByLabelText('572100.01.10 hours for Reed, Tom');
    expect(cell.value).toBe('8');
    expect(cell.disabled).toBe(true);
    expect(screen.getByLabelText('572100.01.10 hours for EX-210').value).toBe('7');
  });

  it('editable cards keep add buttons and remove controls', () => {
    grid(true);
    for (const n of ['+ Cost code', '+ Employee', '+ Equipment']) expect(screen.getByRole('button', { name: n })).toBeTruthy();
    expect(screen.getByLabelText('572100.01.10 hours for Reed, Tom').disabled).toBe(false);
    expect(screen.getByRole('button', { name: 'Shift 1' })).toBeTruthy();
  });
});
