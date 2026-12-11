import { describe, it, expect } from 'vitest';
import {
  FIELD_RANGES, fieldRange, rangeLabel, monthDay, jobAnalysis, tcrFilter, TCR_STATUS_DEFAULT, groupCards, digestEntries, stepIndex, cardReviewed,
} from '../fieldApp.js';

describe('field date presets (C5)', () => {
  it("HeavyJob's eight presets in order", () => {
    expect(FIELD_RANGES.map(([, l]) => l)).toEqual(['Yesterday', 'Today', 'Last 7 Days', 'Last 30 Days', 'Last Week', 'This Week', 'To-Date', 'Custom']);
  });

  it.each([
    ['yesterday', '2026-12-09', '2026-12-09'],
    ['today', '2026-12-10', '2026-12-10'],
    ['last7', '2026-12-04', '2026-12-10'],
    ['last30', '2026-11-11', '2026-12-10'],
    ['lastWeek', '2026-11-30', '2026-12-06'],
    ['thisWeek', '2026-12-07', '2026-12-10'],
  ])('%s on Thu 2026-12-10', (key, from, to) => {
    expect(fieldRange(key, '2026-12-10', 1)).toEqual({ from, to });
  });

  it('To-Date starts at the job start; Custom uses the given days; the Photos keys still work', () => {
    expect(fieldRange('toDate', '2026-12-10', 1, { start: '2026-04-01' })).toEqual({ from: '2026-04-01', to: '2026-12-10' });
    expect(fieldRange('custom', '2026-12-10', 1, { custom: { from: '2026-12-01', to: '2026-12-03' } })).toEqual({ from: '2026-12-01', to: '2026-12-03' });
    expect(fieldRange('week', '2026-12-10', 1)).toEqual({ from: '2026-12-07', to: '2026-12-10' });
    expect(fieldRange('lastWeek', '2026-12-10', 0)).toEqual({ from: '2026-11-29', to: '2026-12-05' });
    expect(rangeLabel('last30')).toBe('Last 30 Days');
    expect(monthDay('2026-12-05')).toBe('Dec 5');
  });
});

const P = (code, bq, bh, qty, hrs, extra = {}) => ({ job_number: '100800', code, description: `Code ${code}`, unit: 'TN', budget_qty: bq, budget_hours: bh, qty_to_date: qty, hours_to_date: hrs, ...extra });
const R = (code, quantity, labor_hours, work_date = '2026-12-09') => ({ job_number: '100800', code, description: `Code ${code}`, unit: 'TN', quantity, labor_hours, work_date });

describe('jobAnalysis (C3, C4)', () => {
  it('budget 100 h, 50 h used, 40 of 100 done', () => {
    const a = jobAnalysis({ progress: [P('A', 100, 100, 40, 50)], prod: [R('A', 40, 50)] });
    expect(a).toMatchObject({ completed: 40, laborUsed: 50, performance: 0.8 });
    expect(a.budgetSpent).toBeNull();
    expect(a.codes).toHaveLength(1);
  });

  it('% of budget spent only for the office, from the derived budget cost', () => {
    const jtd = new Map([['100800|A', { total: 2500 }]]);
    const p = [P('A', 100, 100, 40, 50)];
    // rate = 2500 / 50 = 50 $/h; budget cost = 100 h × 50 = 5000; spent 2500 → 50 %.
    expect(jobAnalysis({ progress: p, prod: [R('A', 40, 50)], jtd, office: true }).budgetSpent).toBe(50);
    expect(jobAnalysis({ progress: p, prod: [R('A', 40, 50)], jtd, office: false }).budgetSpent).toBeNull();
  });

  it('weights completion by budget hours, caps a code at 100 %, keeps only codes with activity in range', () => {
    const progress = [P('A', 100, 100, 150, 120), P('B', 10, 300, 0, 0), P('C', 50, 100, 25, 40)];
    const prod = [R('A', 10, 10), R('C', 5, 8), R('C', 5, 8, '2026-11-01')];
    const a = jobAnalysis({ progress, prod, from: '2026-12-01', to: '2026-12-10' });
    expect(a.completed).toBe(r1((100 * (100 + 0 + 50)) / 500));
    expect(a.codes.map((c) => c.code)).toEqual(['A', 'C']);
    expect(a.codes[1]).toMatchObject({ code: 'C', completed: 50, laborUsed: 40, performance: 1.25 });
  });
});
const r1 = (v) => Math.round(v * 10) / 10;

const C = (id, status, extra = {}) => ({ id, status, work_date: '2026-12-05', foreman_name: 'Philip Hinkle', job_number: '100800', job_name: 'Allenco Trucking', ...extra });

describe('Time Card Review filters (C6)', () => {
  const cards = [C('a', 'approved'), C('s', 'submitted'), C('r', 'rejected'), C('d', 'draft'), C('v', 'submitted', { pm_approved_by: 'pm@allen.test' })];
  it('defaults hide drafts and rejected cards; Include Rejected adds them back', () => {
    expect(tcrFilter(cards, TCR_STATUS_DEFAULT).map((c) => c.id)).toEqual(['a', 's', 'v']);
    expect(tcrFilter(cards, { ...TCR_STATUS_DEFAULT, rejected: true }).map((c) => c.id)).toContain('r');
  });
  it('Reviewed keeps any card with a sign-off stage', () => {
    expect(tcrFilter(cards, { reviewed: true }).map((c) => c.id)).toEqual(['v']);
    expect(cardReviewed({ accounting_reviewed_at: 'x' })).toBe(true);
  });
  it('groups by foreman or job', () => {
    const list = [C('1', 'submitted', { foreman_name: 'Zed Ray' }), C('2', 'submitted'), C('3', 'submitted', { foreman_name: 'Zed Ray', job_number: '226436', job_name: 'US 60' })];
    expect(groupCards(list, 'foreman').map((g) => [g.label, g.cards.length])).toEqual([['PHILIP HINKLE', 1], ['ZED RAY', 2]]);
    expect(groupCards(list, 'job').map((g) => g.key)).toEqual(['100800', '226436']);
    expect(groupCards(list, 'date')[0].label).toBe('Dec 5');
  });
});

describe('Daily Digest entries (C9, C11)', () => {
  it('one entry per day and foreman, newest day first', () => {
    const cards = [
      { id: '1', work_date: '2026-12-04', foreman_name: 'A', job_number: '1', created_at: '1' },
      { id: '2', work_date: '2026-12-05', foreman_name: 'A', job_number: '1', created_at: '2' },
      { id: '3', work_date: '2026-12-05', foreman_name: 'B', job_number: '1', created_at: '3' },
    ];
    expect(digestEntries(cards).map((e) => `${e.date} ${e.foreman_name}`)).toEqual(['2026-12-05 A', '2026-12-05 B', '2026-12-04 A']);
  });
  it('stepIndex stops at the ends', () => {
    expect(stepIndex(0, 3, -1)).toBeNull();
    expect(stepIndex(0, 3, 1)).toBe(1);
    expect(stepIndex(2, 3, 1)).toBeNull();
  });
});
