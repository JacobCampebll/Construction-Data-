import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const tables = {};
vi.mock('../supabase.js', async () => {
  const { makeFakeDb } = await import('../../test/fakeDb.js');
  return { db: makeFakeDb(tables), friendly: (e) => String(e?.message || e) };
});
const { db } = await import('../supabase.js');
const { default: TxnTags } = await import('../../pages/card/TxnTags.jsx');

beforeEach(() => {
  for (const k of Object.keys(tables)) delete tables[k];
  db.calls.length = 0;
});

describe('TxnTags on a card cost code line', () => {
  it('lists the line\'s tags; + Tag adds one with only the line and tag ids', async () => {
    tables.card_cost_code_tag = [{ tag_id: 'a', tag: { id: 'a', name: 'Rework' } }];
    tables.tag = [{ id: 'a', name: 'Rework', applies_to: 'transaction', active: true }, { id: 'b', name: 'Night', applies_to: 'any', active: true }];
    render(<TxnTags lineId="L1" code="572100" editable />);
    expect(await screen.findByText('Rework')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add tag to 572100' }));
    const pick = await screen.findByRole('combobox', { name: 'Tag for 572100' });
    await waitFor(() => expect([...pick.options].map((o) => o.textContent)).toEqual(['Pick a tag…', 'Night']));
    fireEvent.change(pick, { target: { value: 'b' } });
    await waitFor(() => expect(db.calls.some((c) => c.table === 'card_cost_code_tag' && c.ops[0][0] === 'insert')).toBe(true));
    expect(db.calls.find((c) => c.ops[0][0] === 'insert').ops[0][1]).toEqual({ card_cost_code_id: 'L1', tag_id: 'b' });
    fireEvent.click(await screen.findByRole('button', { name: 'Remove tag Rework from 572100' }));
    await waitFor(() => expect(db.calls.some((c) => c.table === 'card_cost_code_tag' && c.ops[0][0] === 'delete')).toBe(true));
  });

  it('read-only: tags show without buttons; nothing shows when the line has none', async () => {
    tables.card_cost_code_tag = [{ tag_id: 'a', tag: { id: 'a', name: 'Rework' } }];
    const { unmount } = render(<TxnTags lineId="L1" code="572100" />);
    expect(await screen.findByText('Rework')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    unmount();
    tables.card_cost_code_tag = [];
    const { container } = render(<TxnTags lineId="L2" code="1001" />);
    await waitFor(() => expect(db.calls.filter((c) => c.table === 'card_cost_code_tag').length).toBeGreaterThan(1));
    expect(container.textContent).toBe('');
  });
});
