import { describe, it, expect } from 'vitest';
import {
  quantitySeries, quantityDetails, quantityDayRows, activeCodes, dayAxisLines, labelEvery, atLatest, scaleTicks,
  SHOW_MODES, showMode, resolveCodes, readCodeFilter, writeCodeFilter, sameCodeFilter, shiftRange,
} from './quantities.js';

// Two codes on one job. 100 has work before the range (12-01) and inside it; 400 only before it.
const prod = [
  { code: '100', description: 'Surface', unit: 'TON', work_date: '2026-12-01', quantity: 10, labor_hours: 5 },
  { code: '100', description: 'Surface', unit: 'TON', work_date: '2026-12-04', quantity: 20, labor_hours: 8, card_id: 'c1' },
  { code: '100', description: 'Surface', unit: 'TON', work_date: '2026-12-04', quantity: 5, labor_hours: 2, card_id: 'c2' },
  { code: '100', description: 'Surface', unit: 'TON', work_date: '2026-12-07', quantity: 15, labor_hours: 10, card_id: 'c3' },
  { code: '200', description: 'Base', unit: 'TON', work_date: '2026-12-05', quantity: 0, labor_hours: 4, card_id: 'c4' },
  { code: '400', description: 'Old', unit: 'LF', work_date: '2026-12-01', quantity: 9, labor_hours: 3 },
];
const budgets = [
  { code: '100', budget_qty: 100, budget_hours: 50 },
  { code: '200', budget_qty: 0, budget_hours: 40 },
  { code: '400', budget_qty: 10, budget_hours: 10 },
];
const R = { from: '2026-12-04', to: '2026-12-07' }; // Fri … Mon
const vals = (s, code) => s.find((x) => x.code === code)?.points.map((p) => p.value);

describe('Show modes (E6)', () => {
  it('lists the six HeavyJob modes and maps the old ?show=percent', () => {
    expect(SHOW_MODES.map((m) => m.label)).toEqual([
      'Quantity Percent Complete', 'Labor Hour Percent Complete', 'Labor Hours', 'Labor Hours / Unit', 'Units / Labor Hour', 'Actual vs Targets',
    ]);
    expect(SHOW_MODES.map((m) => m.key)).toEqual(['qty_pct', 'hrs_pct', 'hrs', 'hrs_per_unit', 'units_per_hr', 'targets']);
    expect(showMode('percent')).toBe('qty_pct');
    expect(showMode(null)).toBe('qty_pct');
    expect(showMode('nonsense')).toBe('qty_pct');
    expect(showMode('hrs')).toBe('hrs');
    expect(SHOW_MODES[0].axis).toBe('Actual Qty / Budgeted Qty');
  });

  it('Quantity Percent Complete: daily and cumulative; codes without a budget are skipped', () => {
    const d = quantitySeries(prod, budgets, { ...R, show: 'qty_pct' });
    expect(d.map((x) => x.code)).toEqual(['100']);
    expect(vals(d, '100')).toEqual([25, null, null, 15]);
    const c = quantitySeries(prod, budgets, { ...R, show: 'qty_pct', cumulative: true });
    expect(vals(c, '100')).toEqual([35, 35, 35, 50]); // 10 before the range counts
  });

  it('Labor Hour Percent Complete uses budget_hours', () => {
    const d = quantitySeries(prod, budgets, { ...R, show: 'hrs_pct' });
    expect(d.map((x) => x.code)).toEqual(['100', '200']);
    expect(vals(d, '100')).toEqual([20, null, null, 20]);
    expect(vals(d, '200')).toEqual([null, 10, null, null]);
    const c = quantitySeries(prod, budgets, { ...R, show: 'hrs_pct', cumulative: true });
    expect(vals(c, '100')).toEqual([30, 30, 30, 50]);
    expect(vals(c, '200')).toEqual([null, 10, 10, 10]); // starts on its first day with activity
  });

  it('Labor Hours', () => {
    expect(vals(quantitySeries(prod, budgets, { ...R, show: 'hrs' }), '100')).toEqual([10, null, null, 10]);
    expect(vals(quantitySeries(prod, budgets, { ...R, show: 'hrs', cumulative: true }), '100')).toEqual([15, 15, 15, 25]);
  });

  it('Labor Hours / Unit (null when quantity is 0)', () => {
    const d = quantitySeries(prod, budgets, { ...R, show: 'hrs_per_unit' });
    expect(vals(d, '100')).toEqual([0.4, null, null, 0.667]);
    expect(vals(d, '200')).toEqual([null, null, null, null]);
    expect(vals(quantitySeries(prod, budgets, { ...R, show: 'hrs_per_unit', cumulative: true }), '100')).toEqual([0.429, 0.429, 0.429, 0.5]);
  });

  it('Units / Labor Hour (null when hours are 0)', () => {
    const d = quantitySeries(prod, budgets, { ...R, show: 'units_per_hr' });
    expect(vals(d, '100')).toEqual([2.5, null, null, 1.5]);
    expect(vals(d, '200')).toEqual([null, 0, null, null]);
    expect(vals(quantitySeries(prod, budgets, { ...R, show: 'units_per_hr', cumulative: true }), '100')).toEqual([2.333, 2.333, 2.333, 2]);
  });
});

describe('chart code set and points (F3, F6)', () => {
  it('leaves out a code whose only work is before the range', () => {
    const s = quantitySeries(prod, budgets, { ...R, show: 'hrs' });
    expect(s.map((x) => x.code)).toEqual(['100', '200']);
    expect(activeCodes(prod, R.from, R.to)).toEqual(['100', '200']);
    expect(activeCodes(prod, R.from, R.to, ['200', '400'])).toEqual(['200']);
  });
  it('non-cumulative points are null on days without production', () => {
    const s = quantitySeries(prod, budgets, { ...R, show: 'hrs' });
    expect(s[0].points.map((p) => p.date)).toEqual(['2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07']);
    expect(s[0].points.filter((p) => p.value != null).map((p) => p.date)).toEqual(['2026-12-04', '2026-12-07']);
  });
  it('respects the applied code set', () => {
    expect(quantitySeries(prod, budgets, { ...R, show: 'hrs', codes: ['200'] }).map((x) => x.code)).toEqual(['200']);
  });
});

describe('x-axis labels and date range (F4, E5)', () => {
  it('uses the full weekday over mm/dd/yyyy', () => {
    expect(dayAxisLines('2026-12-02')).toEqual(['Wednesday', '12/02/2026']);
    expect(dayAxisLines('2026-12-06')).toEqual(['Sunday', '12/06/2026']);
  });
  it('labels every day up to 21 days', () => {
    expect(labelEvery(14, 300)).toBe(1);
    expect(labelEvery(21, 100)).toBe(1);
    expect(labelEvery(60, 640)).toBeGreaterThan(1);
  });
  it('turns ▶ off while the range ends today; one ◀ moves 14 days', () => {
    expect(atLatest('2026-12-10', '2026-12-10')).toBe(true);
    const back = shiftRange('2026-11-27', '2026-12-10', -1);
    expect(back).toEqual({ from: '2026-11-13', to: '2026-11-26' });
    expect(atLatest(back.to, '2026-12-10')).toBe(false);
  });
});

describe('y-axis scales to the data (F2)', () => {
  it('puts one nice step above the top value, no 100% floor', () => {
    const t = scaleTicks(20);
    expect(t[1]).toBe(2.5);
    expect(t[t.length - 1]).toBe(22.5);
    expect(t).not.toContain(100);
    expect(scaleTicks(0)[scaleTicks(0).length - 1]).toBeGreaterThan(0);
    expect(scaleTicks(38, 4).at(-1)).toBe(40);
  });
});

describe('Details rows (G1)', () => {
  it('one row per date with production, newest first, cards kept for the link', () => {
    const [g100, g200] = quantityDayRows(prod, ['100', '200'], R.from, R.to);
    expect(g100).toMatchObject({ code: '100', description: 'Surface', unit: 'TON' });
    expect(g100.rows).toEqual([
      { date: '2026-12-07', quantity: 15, unit: 'TON', labor_hours: 10, cards: ['c3'] },
      { date: '2026-12-04', quantity: 25, unit: 'TON', labor_hours: 10, cards: ['c1', 'c2'] },
    ]);
    expect(g200.rows.map((r) => r.date)).toEqual(['2026-12-05']);
  });
});

describe('cost code table hours and rate columns (H6)', () => {
  it('computes budgets, to-date, remaining and the four rates; divide by zero is blank', () => {
    const [none, row] = quantityDetails([
      { code: '511300.01.410', description: 'CLEARING & GRUBBING', unit: 'ACR', budget_qty: 9.97, qty_to_date: 6, budget_hours: 460, hours_to_date: 136 },
      { code: '600', description: 'No budget', unit: 'EA', budget_qty: null, qty_to_date: 0, budget_hours: 0, hours_to_date: 0 },
    ]);
    expect(row).toMatchObject({
      budget_qty: 9.97, qty_to_date: 6, remaining: 3.97, pct: 60.18,
      budget_hours: 460, hours_to_date: 136, remaining_hours: 324,
      budget_hpu: 46.138, todate_hpu: 22.667, budget_uph: 0.022, todate_uph: 0.044,
    });
    expect(none).toMatchObject({ remaining: null, pct: null, budget_hpu: null, todate_hpu: null, budget_uph: null, todate_uph: null });
  });
});

describe('cost code filter (E4)', () => {
  it('resolves all / custom / tags to a code set', () => {
    expect(resolveCodes({ mode: 'all' })).toBeNull();
    expect(resolveCodes({ mode: 'custom', codes: ['100', '200'] })).toEqual(['100', '200']);
    expect(resolveCodes({ mode: 'tags', tags: ['t1', 't2'] }, { t1: ['100'], t2: ['100', '300'] })).toEqual(['100', '300']);
  });
  it('reads and writes ?codes= / ?ctags=, keeping old ?code= links', () => {
    expect(readCodeFilter(new URLSearchParams('code=100'))).toEqual({ mode: 'custom', codes: ['100'], tags: [] });
    expect(readCodeFilter(new URLSearchParams('codes=1,2'))).toEqual({ mode: 'custom', codes: ['1', '2'], tags: [] });
    expect(readCodeFilter(new URLSearchParams('ctags=a'))).toEqual({ mode: 'tags', codes: [], tags: ['a'] });
    expect(readCodeFilter(new URLSearchParams(''))).toEqual({ mode: 'all', codes: [], tags: [] });
    const p = writeCodeFilter({ mode: 'custom', codes: ['1', '2'], tags: [] }, new URLSearchParams('job=9&code=100'));
    expect(p.toString()).toBe('job=9&codes=1%2C2');
    expect(sameCodeFilter({ mode: 'all', codes: [], tags: [] }, readCodeFilter(new URLSearchParams()))).toBe(true);
    expect(sameCodeFilter({ mode: 'custom', codes: ['1'], tags: [] }, { mode: 'custom', codes: ['2'], tags: [] })).toBe(false);
  });
});
