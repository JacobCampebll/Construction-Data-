import { describe, it, expect, vi } from 'vitest';
import {
  targetsKey, targetDates, targetRows, mergeTargets, twoWeekTotals, targetSeries, targetSummary, validTarget, loadTargets, saveTargets,
} from './productionTargets.js';

const saved = {
  '511300.01.410': {
    '2026-12-09': { qty: 9, hours: 9 }, // yesterday: outside the two weeks
    '2026-12-11': { qty: 5, hours: 40, note: 'Crew of 5' },
    '2026-12-23': { qty: 1.5, hours: 8 }, // today + 13: last day counted
    '2026-12-24': { qty: 7, hours: 7 }, // today + 14: outside
  },
};

describe('production targets (H7, H11)', () => {
  it('keys the setting per job and lists 14 days from today', () => {
    expect(targetsKey('126425')).toBe('production_targets:126425');
    const d = targetDates('2026-12-10');
    expect(d).toHaveLength(14);
    expect(d[0]).toBe('2026-12-10');
    expect(d[13]).toBe('2026-12-23');
  });

  it('two-week totals sum today … today+13', () => {
    expect(twoWeekTotals(saved, '511300.01.410', '2026-12-10')).toEqual({ qty: 6.5, hours: 48 });
    expect(twoWeekTotals(saved, 'nope', '2026-12-10')).toEqual({ qty: 0, hours: 0 });
    expect(twoWeekTotals({}, '511300.01.410', '2026-12-10')).toEqual({ qty: 0, hours: 0 });
  });

  it('prefills the sheet and merges edits into the saved value', () => {
    const rows = targetRows(saved, '511300.01.410', '2026-12-10');
    expect(rows[1]).toEqual({ date: '2026-12-11', qty: 5, hours: 40, note: 'Crew of 5' });
    expect(rows[0]).toEqual({ date: '2026-12-10', qty: 0, hours: 0, note: '' });
    const edited = rows.map((r) => (r.date === '2026-12-10' ? { ...r, qty: '2.5', hours: '16.00' } : r.date === '2026-12-11' ? { ...r, qty: '0', hours: '0', note: '' } : r));
    const next = mergeTargets({ ...saved, other: { '2026-12-12': { qty: 1, hours: 1 } } }, '511300.01.410', edited);
    expect(next['511300.01.410']).toEqual({
      '2026-12-09': { qty: 9, hours: 9 },
      '2026-12-10': { qty: 2.5, hours: 16 },
      '2026-12-23': { qty: 1.5, hours: 8 },
      '2026-12-24': { qty: 7, hours: 7 },
    });
    expect(next.other).toEqual({ '2026-12-12': { qty: 1, hours: 1 } });
    expect(mergeTargets({}, 'x', [{ date: '2026-12-10', qty: 0, hours: 0, note: '' }])).toEqual({});
  });

  it('accepts blank or non-negative numbers only', () => {
    expect(validTarget({ qty: '1.5', hours: '' })).toBe(true);
    expect(validTarget({ qty: '-1', hours: '0' })).toBe(false);
    expect(validTarget({ qty: 'abc', hours: '0' })).toBe(false);
  });

  it('gives daily target series for chart dates', () => {
    expect(targetSeries(saved, '511300.01.410', ['2026-12-10', '2026-12-11'])).toEqual({ qty: [0, 5], hours: [0, 40] });
  });

  it('summary grid matches the HeavyJob example', () => {
    const s = targetSummary({ budget_qty: 9.97, qty_to_date: 6, budget_hours: 460, hours_to_date: 136 });
    expect(s.qty.remaining).toBeCloseTo(3.97, 6);
    expect(s.qty.pct.toFixed(1)).toBe('60.2');
    expect(s.hours).toMatchObject({ budget: 460, toDate: 136, remaining: 324 });
    expect(s.hours.pct.toFixed(1)).toBe('29.6');
    expect([s.rate.budget, s.rate.toDate, s.rate.remaining].map((v) => v.toFixed(3))).toEqual(['0.022', '0.044', '0.012']);
    const none = targetSummary({ budget_qty: null, qty_to_date: 0, budget_hours: null, hours_to_date: 0 });
    expect([none.qty.budget, none.qty.pct, none.hours.pct, none.rate.budget, none.rate.toDate]).toEqual([null, null, null, null, null]);
  });

  it('loads only its own setting row and saves with an upsert on key', async () => {
    const eq = vi.fn(() => ({ maybeSingle: async () => ({ data: { key: 'payroll_format', value: { a: 1 } }, error: null }) }));
    const db = { from: () => ({ select: () => ({ eq }) }) };
    expect(await loadTargets(db, '1')).toEqual({});
    expect(eq).toHaveBeenCalledWith('key', 'production_targets:1');
    const upsert = vi.fn(async () => ({ error: null }));
    await saveTargets({ from: () => ({ upsert }) }, '1', { a: {} });
    expect(upsert).toHaveBeenCalledWith({ key: 'production_targets:1', value: { a: {} } }, { onConflict: 'key' });
  });
});
