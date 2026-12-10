import { describe, it, expect } from 'vitest';
import { coBucket, coTab, coStatusTotals, CO_LEGEND } from './changeOrders.js';
import { quantitySeries, quantityDetails, dayRange, isWeekend, shiftRange, rememberJob, lastJob } from './quantities.js';
import { feedDays, dayBadge, stepJob, feedByDay, appendDiary, entryMeta } from './digest.js';
import {
  groupColumns, addFields, addFixed, removeColumn, moveColumn, updateColumn, checkPayrollFormat, withColumns, describeColumn,
  PAYROLL_FIELDS, COST_FIELD_DEFS, COST_GROUPS,
} from './exportMap.js';

describe('change order buckets (D1, D2)', () => {
  it('maps stored statuses to tabs and legend buckets', () => {
    expect(coTab('closed')).toBe('executed');
    expect(coTab('approved')).toBe('executed');
    for (const s of ['open', 'pending', 'draft', 'rejected', 'void']) expect(coTab(s)).toBe('potential');
    expect(coBucket('void')).toBe('rejected');
    expect(coBucket('open')).toBe('pending');
    expect(coBucket('internal')).toBe('internal');
    expect(CO_LEGEND.map((l) => l.label)).toEqual(['Rejected', 'Internal', 'Pending', 'Approved']);
  });
  it('totals dollars per bucket and the original value', () => {
    const t = coStatusTotals([
      { status: 'open', amount: 100.1 }, { status: 'open', amount: 50 }, { status: 'closed', amount: 400 }, { status: 'void', amount: 25 },
    ]);
    expect(t).toMatchObject({ pending: 150.1, approved: 400, rejected: 25, internal: 0, original: 575.1 });
    expect(t.count.pending).toBe(2);
  });
});

describe('quantities (G2, G3, G4)', () => {
  const prod = [
    { code: '100', work_date: '2026-12-01', quantity: 10, unit: 'TON' },
    { code: '100', work_date: '2026-12-05', quantity: 20 },
    { code: '100', work_date: '2026-12-07', quantity: 30 },
    { code: '200', work_date: '2026-12-06', quantity: 5 },
    { code: '300', work_date: '2026-12-06', quantity: 7 },
  ];
  const budgets = [{ code: '100', description: 'Surface', unit: 'TON', budget_qty: 200 }, { code: '200', budget_qty: 0 }];

  it('lists days and weekends', () => {
    expect(dayRange('2026-12-04', '2026-12-07')).toEqual(['2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07']);
    expect(isWeekend('2026-12-05')).toBe(true);
    expect(isWeekend('2026-12-07')).toBe(false);
    expect(shiftRange('2026-12-01', '2026-12-07', -1)).toEqual({ from: '2026-11-24', to: '2026-11-30' });
  });
  it('builds cumulative percent-complete lines including work before the range', () => {
    const s = quantitySeries(prod, budgets, { from: '2026-12-04', to: '2026-12-07', show: 'percent', cumulative: true });
    expect(s.map((x) => x.code)).toEqual(['100']); // 200 has no budget, 300 none at all
    expect(s[0].points.map((p) => p.value)).toEqual([5, 15, 15, 30]);
  });
  it('builds daily lines with gaps on days without production (F3)', () => {
    const s = quantitySeries(prod, budgets, { from: '2026-12-05', to: '2026-12-06', show: 'quantity', cumulative: false });
    expect(s.map((x) => [x.code, x.points.map((p) => p.value)])).toEqual([['100', [20, null]], ['200', [null, 5]], ['300', [null, 7]]]);
  });
  it('computes the Details rows', () => {
    const rows = quantityDetails([
      { code: '200', description: 'Base', unit: 'TON', budget_qty: null, qty_to_date: 4 },
      { code: '100', description: 'Surface', unit: 'TON', budget_qty: 200, qty_to_date: 60 },
    ]);
    expect(rows[0]).toEqual({
      code: '100', description: 'Surface', unit: 'TON', budget_qty: 200, qty_to_date: 60, remaining: 140, pct: 30, budget_hours: null, hours_to_date: 0,
      remaining_hours: null, budget_hpu: null, todate_hpu: 0, budget_uph: null, todate_uph: null,
    });
    expect(rows[1]).toMatchObject({ code: '200', remaining: null, pct: null });
  });
});

describe('digest feed (F2, F3, F4)', () => {
  it('lists days newest first with orange badge text', () => {
    expect(feedDays('2026-12-08', 3)).toEqual(['2026-12-08', '2026-12-07', '2026-12-06']);
    expect(dayBadge('2026-12-08', '2026-12-08')).toBe('December 8, TODAY');
    expect(dayBadge('2026-12-07', '2026-12-08')).toBe('December 7, YESTERDAY');
    expect(dayBadge('2026-12-05', '2026-12-08')).toBe('December 5, SATURDAY');
  });
  it('steps between jobs', () => {
    const list = ['100', '200', '300'];
    expect(stepJob(list, '', 1)).toBe('100');
    expect(stepJob(list, '', -1)).toBe('300');
    expect(stepJob(list, '200', 1)).toBe('300');
    expect(stepJob(list, '200', -1)).toBe('100');
    expect(stepJob(list, '300', 1)).toBeNull();
    expect(stepJob(list, '100', -1)).toBeNull();
    expect(stepJob([], '1', 1)).toBeNull();
  });
  it('groups rows by day and appends diary entries', () => {
    const g = feedByDay({ cards: [{ id: 1, work_date: 'a' }, { id: 2, work_date: 'b' }], prod: [{ work_date: 'a' }] });
    expect(g.a.cards).toHaveLength(1);
    expect(g.a.prod).toHaveLength(1);
    expect(g.b.prod).toEqual([]);
    expect(appendDiary(null, ' Rain at 2 ')).toBe('Rain at 2');
    expect(appendDiary('Paved lane 1', 'Rain at 2')).toBe('Paved lane 1\n\nRain at 2');
    expect(appendDiary('Keep', '  ')).toBe('Keep');
  });
});

describe('export to accounting mapping (I17)', () => {
  const cols = [
    { header: 'Employee', field: 'employee_no' }, { header: 'Class', field: 'pay_class' },
    { header: 'GL', field: 'accounting_code' }, { header: 'Company', value: '1' }, { header: 'Hours', field: 'hours' },
  ];
  it('groups saved columns under Pay Classes, Labor and Fixed Values, keeping file order', () => {
    const g = groupColumns(cols);
    expect(g.map((x) => x.group)).toEqual(['Pay Classes', 'Labor', 'Fixed Values']);
    expect(g[0].rows.map((r) => r.index)).toEqual([1, 2]);
    expect(g[1].rows.map((r) => r.index)).toEqual([0, 4]);
    expect(describeColumn(cols[3], PAYROLL_FIELDS)).toBe('Fixed value: 1');
  });
  it('adds, edits, moves and removes columns without changing the saved shape', () => {
    let next = addFields(cols, ['hour_code', 'shift']);
    expect(next.slice(-2)).toEqual([{ header: 'Earn Code', field: 'hour_code' }, { header: 'Shift', field: 'shift' }]);
    next = addFixed(next, 'Department', '20');
    expect(next.at(-1)).toEqual({ header: 'Department', value: '20' });
    next = moveColumn(next, 1, -1);
    expect(next.slice(0, 2).map((c) => c.header)).toEqual(['Class', 'Employee']);
    expect(moveColumn(next, 0, -1)).toBe(next);
    next = updateColumn(removeColumn(next, 0), 0, { header: 'Emp' });
    expect(next[0]).toEqual({ header: 'Emp', field: 'employee_no' });
    const fmt = withColumns({ delimiter: '|', header: true, extra: 'kept' }, next);
    expect(fmt).toMatchObject({ delimiter: '|', extra: 'kept', columns: next });
    expect(checkPayrollFormat(fmt)).toBe('');
  });
  it('flags bad payroll layouts', () => {
    expect(checkPayrollFormat({ columns: [] })).toMatch(/at least one/);
    expect(checkPayrollFormat({ columns: [{ header: '', field: 'hours' }] })).toMatch(/name/);
    expect(checkPayrollFormat({ columns: [{ header: 'X', field: 'nope' }] })).toMatch(/Unknown/);
    expect(checkPayrollFormat({ columns: [{ header: 'X' }] })).toMatch(/field or a fixed value/);
  });
  it('covers every cost export field', () => {
    expect(COST_FIELD_DEFS.every((d) => COST_GROUPS.includes(d.group))).toBe(true);
  });
});

describe('digest entry meta (P0-08)', () => {
  it('splits into parts with plural sign-offs and a No-answer badge', () => {
    const m = entryMeta({ crew_count: 6, labor_hours: 54, equipment_hours: 22, signoffs_missing: 18, signoffs_no: 1 });
    expect(m.map((x) => x.text).join(' · ')).toBe("Crew 6 · 54 labor h · 22 equipment h · 1 'No' sign-off answer · 18 sign-offs missing");
    expect(entryMeta({ signoffs_missing: 1 }).at(-1).text).toBe('1 sign-off missing');
    expect(entryMeta({ photo_count: 2 }).find((x) => x.photos).text).toBe('2 photos');
  });
});

describe('last job (P0-09)', () => {
  it('remembers the last job in the given storage', () => {
    const m = new Map();
    const store = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
    expect(lastJob(store)).toBe('');
    rememberJob('226436', store);
    expect(lastJob(store)).toBe('226436');
    rememberJob('', store);
    expect(lastJob(store)).toBe('226436');
  });
});
