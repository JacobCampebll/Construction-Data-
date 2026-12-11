import { describe, it, expect } from 'vitest';
import { makeFakeDb } from '../../test/fakeDb.js';
import { txnTagOptions, tagsByLine, txnTagRow, loadTxnTags, addTxnTag, removeTxnTag, TXN_TABLE, TXN_APPLIES } from '../txnTags.js';
import { USED_ON } from '../../pages/admin/Tags.jsx';

describe('transaction tags (card_cost_code_tag)', () => {
  it('only active tags used on transactions or anything can go on a line, by name', () => {
    const tags = [
      { id: 'a', name: 'Rework', applies_to: 'transaction', active: true },
      { id: 'b', name: 'Paving', applies_to: 'any', active: true },
      { id: 'c', name: 'Job only', applies_to: 'job', active: true },
      { id: 'd', name: 'Code only', applies_to: 'cost_code', active: true },
      { id: 'e', name: 'Old', applies_to: 'transaction', active: false },
    ];
    expect(TXN_APPLIES).toEqual(['any', 'transaction']);
    expect(txnTagOptions(tags).map((t) => t.id)).toEqual(['b', 'a']);
  });

  it('Setup tags offer "transaction" as a Used on choice', () => {
    expect(USED_ON.map(([k]) => k)).toContain('transaction');
  });

  it('groups tag names per cost code line, sorted, without repeats or unknown tags', () => {
    const m = tagsByLine(
      [{ card_cost_code_id: 'L1', tag_id: 'b' }, { card_cost_code_id: 'L1', tag_id: 'a' }, { card_cost_code_id: 'L1', tag_id: 'a' }, { card_cost_code_id: 'L2', tag_id: 'zz' }],
      [{ id: 'a', name: 'Rework' }, { id: 'b', name: 'Night' }],
    );
    expect(m.get('L1')).toEqual(['Night', 'Rework']);
    expect(m.has('L2')).toBe(false);
  });

  it('insert carries only the line and the tag (card_id is filled by the database)', async () => {
    expect(txnTagRow('L1', 'a')).toEqual({ card_cost_code_id: 'L1', tag_id: 'a' });
    const c = makeFakeDb({});
    await addTxnTag('L1', 'a', c);
    await removeTxnTag('L1', 'a', c);
    const [ins, del] = c.calls.filter((x) => x.table === TXN_TABLE);
    expect(ins.ops).toEqual([['insert', { card_cost_code_id: 'L1', tag_id: 'a' }]]);
    expect(del.ops).toEqual([['delete'], ['eq', 'card_cost_code_id', 'L1'], ['eq', 'tag_id', 'a']]);
  });

  it('loads names for lines; a refused read is an empty map', async () => {
    const c = makeFakeDb({ [TXN_TABLE]: [{ card_cost_code_id: 'L1', tag_id: 'a' }], tag: [{ id: 'a', name: 'Rework' }] });
    expect((await loadTxnTags(['L1'], c)).get('L1')).toEqual(['Rework']);
    const refused = makeFakeDb({ [TXN_TABLE]: new Error('permission denied') });
    expect((await loadTxnTags(['L1'], refused)).size).toBe(0);
    expect((await loadTxnTags([], c)).size).toBe(0);
  });

  it('a refused insert throws so the card shows the error', async () => {
    const c = makeFakeDb({ [TXN_TABLE]: new Error('new row violates row-level security policy') });
    await expect(addTxnTag('L1', 'a', c)).rejects.toThrow(/row-level security/);
  });
});
