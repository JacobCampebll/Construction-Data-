import { describe, it, expect } from 'vitest';
import {
  dayBlock, dayBadge, shortDay, weatherSlots, variance, expectedLaborHours, parseDiary, formatDiary, appendDiary,
  groupByForeman, uninspectedEquipment, contactInfo, stamp, diaryChangedBy, timeCardLine,
  metricRows, CC_DEFAULTS, CC_OPTIONS, loadCcOptions, saveCcOptions, DIGEST_START_DAYS, DIGEST_MORE_DAYS,
} from './digest.js';
import { isRealEmail } from './people.js';

const memory = () => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; };

describe('dayBlock (B1)', () => {
  it('reads TODAY for today and the full weekday otherwise, never YESTERDAY', () => {
    expect(dayBlock('2026-12-10', '2026-12-10')).toEqual({ month: 'December', day: 10, label: 'TODAY' });
    expect(dayBlock('2026-12-09', '2026-12-10')).toEqual({ month: 'December', day: 9, label: 'WEDNESDAY' });
    expect(dayBlock('2026-11-30', '2026-12-10').month).toBe('November');
    // The PDF / email badge keeps its wording.
    expect(dayBadge('2026-12-09', '2026-12-10')).toBe('December 9, YESTERDAY');
  });
  it('short band date and the feed paging sizes', () => {
    expect(shortDay('2026-12-10')).toBe('Dec 10, 2026');
    expect(DIGEST_START_DAYS).toBe(2);
    expect(DIGEST_MORE_DAYS).toBe(2);
  });
});

describe('weatherSlots (B3)', () => {
  it('has the prior evening, the day every 4 hours and the next morning, edges faded, no readings', () => {
    const s = weatherSlots('2026-12-10');
    expect(s.map((x) => x.label)).toEqual(['6 PM', '10 PM', '2 AM', '6 AM', '10 AM', '2 PM', '6 PM', '10 PM', '2 AM', '6 AM']);
    expect(s.map((x) => x.date)).toEqual(['2026-12-09', '2026-12-09', ...Array(6).fill('2026-12-10'), '2026-12-11', '2026-12-11']);
    expect(s.filter((x) => x.faded).map((x) => x.group)).toEqual(['prev', 'prev', 'next', 'next']);
    expect(s.every((x) => x.temp === null && x.icon === 'unknown')).toBe(true);
  });
});

describe('variance (C10)', () => {
  it('under expected -> green down', () => expect(variance(82, 164.3)).toEqual({ value: 82.30000000000001, dir: 'down' }));
  it('over expected -> red up', () => expect(variance(29, 20)).toEqual({ value: 9, dir: 'up' }));
  it('quantity 0 -> expected 0 -> red up equal to the actual', () => {
    const exp = expectedLaborHours(0, { budget_qty: 100, budget_hours: 50 });
    expect(exp).toBe(0);
    expect(variance(20, exp)).toEqual({ value: 20, dir: 'up' });
  });
  it('no budget -> no arrow', () => {
    expect(expectedLaborHours(5, { budget_qty: 0, budget_hours: 10 })).toBeNull();
    expect(expectedLaborHours(5, { budget_qty: 10, budget_hours: null })).toBeNull();
    expect(expectedLaborHours(5, null)).toBeNull();
    expect(variance(10, null)).toBeNull();
  });
  it('expected labor hours = quantity x budget_hours / budget_qty', () => {
    expect(expectedLaborHours(2, { budget_qty: 10, budget_hours: 50 })).toBe(10);
  });
});

describe('parseDiary / formatDiary (C6, C7, D4-D7)', () => {
  it('round-trips conditions, notes and tags', () => {
    const v = { conditions: '6:37 AM, Partially cloudy, 31.4°F', notes: 'See daily notes for details\nSecond line', tags: ['WETWORK', 'DELAY'] };
    const text = formatDiary(v);
    expect(text).toBe('Working conditions: 6:37 AM, Partially cloudy, 31.4°F\n\nSee daily notes for details\nSecond line\n\nTags: WETWORK, DELAY');
    expect(parseDiary(text)).toEqual(v);
  });
  it('reads text with no prefix as notes (diaries written before)', () => {
    expect(parseDiary('Paved lane 1\n\nRain at 2 pm')).toEqual({ conditions: '', notes: 'Paved lane 1\n\nRain at 2 pm', tags: [] });
    expect(parseDiary(null)).toEqual({ conditions: '', notes: '', tags: [] });
  });
  it('handles only conditions, only tags, and empty', () => {
    expect(parseDiary(formatDiary({ conditions: 'Windy' }))).toEqual({ conditions: 'Windy', notes: '', tags: [] });
    expect(parseDiary(formatDiary({ tags: ['A'] }))).toEqual({ conditions: '', notes: '', tags: ['A'] });
    expect(formatDiary({})).toBeNull();
  });
  it('keeps conditions on one line', () => {
    expect(formatDiary({ conditions: 'a\nb' })).toBe('Working conditions: a b');
  });
  it('appendDiary still works for older callers', () => {
    expect(appendDiary('Old note', 'Rain')).toBe('Old note\n\nRain');
  });
});

describe('groupByForeman (C1, C20)', () => {
  const cards = [
    { id: 'k2', foreman_name: 'KEITH BURTON', shift: 1, created_at: '2026-12-09T13:00:00Z', job_number: '1' },
    { id: 'd2', foreman_name: 'Derrick Vaught', shift: 2, created_at: '2026-12-09T15:00:00Z', job_number: '1' },
    { id: 'r1', foreman_name: 'Rickey Losh', shift: 1, created_at: '2026-12-09T14:00:00Z', job_number: '1' },
    { id: 'd1', foreman_name: 'Derrick Vaught', shift: 1, created_at: '2026-12-09T12:00:00Z', job_number: '1' },
  ];
  it('puts both shifts of a foreman under one group, ordered by first card created', () => {
    const g = groupByForeman(cards);
    expect(g.map((x) => x.foreman_name)).toEqual(['Derrick Vaught', 'KEITH BURTON', 'Rickey Losh']);
    expect(g[0].cards.map((c) => c.id)).toEqual(['d1', 'd2']);
  });
  it('is stable without created_at and splits by job in the All jobs view', () => {
    const g = groupByForeman([{ id: 'a', foreman_name: 'B' }, { id: 'b', foreman_name: 'A' }]);
    expect(g.map((x) => x.foreman_name)).toEqual(['A', 'B']);
    const j = groupByForeman([{ id: 'a', foreman_name: 'A', job_number: '1' }, { id: 'b', foreman_name: 'A', job_number: '2' }], { byJob: true });
    expect(j).toHaveLength(2);
  });
});

describe('uninspectedEquipment (C16)', () => {
  it('lists card equipment with no pre-trip that day', () => {
    const eq = [
      { equipment_id: 'e1', equipment: { equipment_no: 'LT-1479', description: '2026 Dodge Ram 2500' } },
      { equipment_id: 'e2', equipment: { equipment_no: 'CH-1492', description: '2019 Komatsu PC360LC-11' } },
      { equipment_id: 'e3', equipment: { equipment_no: 'RL-1', description: 'Roller' } },
    ];
    const trips = [{ equipment_id: 'e3', work_date: '2026-12-09' }, { equipment_id: 'e2', work_date: '2026-12-08' }];
    expect(uninspectedEquipment(eq, trips, '2026-12-09').map((x) => x.text)).toEqual(['LT-1479: 2026 Dodge Ram 2500', 'CH-1492: 2019 Komatsu PC360LC-11']);
  });
});

describe('contactInfo (C4)', () => {
  it('formats Mobile and keeps Other as digits from the one phone', () => {
    expect(contactInfo({ phone: '606-379-0872', email: 'derrick_vaught@theallen.com' }, isRealEmail))
      .toEqual({ mobile: '(606) 379-0872', other: '6063790872', email: 'derrick_vaught@theallen.com' });
  });
  it('hides test emails and the bar when nothing is left', () => {
    expect(contactInfo({ phone: '', email: 'x@example.invalid' }, isRealEmail)).toBeNull();
    expect(contactInfo(null)).toBeNull();
  });
});

describe('stamps and status lines (C6, C8)', () => {
  it('formats Eastern time with and without seconds', () => {
    expect(stamp('2026-12-10T11:38:00Z')).toBe('12/10/2026 6:38 AM');
    expect(stamp('2026-12-09T22:18:52Z', { seconds: true })).toBe('12/9/2026 5:18:52 PM');
  });
  it('time card line by status', () => {
    const nameOf = (e) => ({ 'dv@x.com': 'Derrick Vaught' }[e] || '');
    expect(timeCardLine({ status: 'submitted', submitted_by: 'dv@x.com', submitted_at: '2026-12-09T22:18:52Z' }, nameOf))
      .toEqual({ kind: 'submitted', icon: 'plane', text: 'Submitted by Derrick Vaught on 12/9/2026 5:18:52 PM' });
    expect(timeCardLine({ status: 'draft' }).text).toBe('Not submitted');
    expect(timeCardLine({ status: 'sent_to_payroll' }).text).toBe('Sent to Payroll');
    expect(timeCardLine({ status: 'approved', approved_by: 'dv@x.com' }, nameOf).text).toBe('Approved by Derrick Vaught');
    expect(timeCardLine({ status: 'rejected', rejected_by: 'nobody@x.com' }, nameOf)).toMatchObject({ kind: 'rejected', text: 'Rejected' });
  });
  it('last changed by: newest audit row that changed the diary, else updated_at + foreman', () => {
    const card = { id: 'c1', foreman_name: 'Tom Reed', updated_at: '2026-12-10T12:00:00Z' };
    const rows = [
      { row_id: 'c1', actor: 'a@x.com', at: '2026-12-10T11:00:00Z', b: 'x', a: 'y' },
      { row_id: 'c1', actor: 'b@x.com', at: '2026-12-10T11:30:00Z', b: 'y', a: 'y' },
      { row_id: 'c2', actor: 'c@x.com', at: '2026-12-10T11:45:00Z', b: null, a: 'z' },
    ];
    expect(diaryChangedBy(card, rows, (e) => e.toUpperCase())).toEqual({ who: 'A@X.COM', at: '2026-12-10T11:00:00Z' });
    expect(diaryChangedBy(card, [], (e) => e)).toEqual({ who: 'Tom Reed', at: '2026-12-10T12:00:00Z' });
    expect(diaryChangedBy(card, [{ row_id: 'c1', actor: 'q', at: '1', before: { diary: null }, after: { diary: 'n' } }], (e) => e).who).toBe('q');
  });
});

describe('Cost Code Options and metrics (C9, C11, C12)', () => {
  const prod = { quantity: 2, unit: 'ACR', labor_hours: 10, equipment_hours: 19 };
  const costs = [
    { line_type: 'labor', cost: 300 }, { line_type: 'equipment', cost: 76 }, { line_type: 'material', cost: 50.4 }, { line_type: 'quantity', cost: null },
  ];
  it('defaults match HeavyJob and persist', () => {
    const s = memory();
    expect(loadCcOptions(s)).toEqual(CC_DEFAULTS);
    expect(CC_DEFAULTS).toEqual(['total_cost', 'quantity', 'labor_hours', 'equip_hours']);
    saveCcOptions(['labor_cost', 'supplies', 'quantity'], s);
    expect(loadCcOptions(s)).toEqual(['quantity', 'labor_cost']);
    expect(CC_OPTIONS.filter((o) => o.disabled).map((o) => o.key)).toEqual(['supplies', 'misc1', 'misc2', 'misc3']);
  });
  it('default rows in panel order with formats', () => {
    const rows = metricRows(CC_DEFAULTS, { prod, costs, budget: { budget_qty: 1, budget_hours: 4 } });
    expect(rows.map((r) => [r.caption, r.value])).toEqual([
      ['total cost', '$426'], ['production quantity', '2.00 ACR'], ['labor hours', '10.0 hrs'], ['equipment hours', '19.0 hrs'],
    ]);
    expect(rows[2].variance).toEqual({ value: 2, dir: 'up' });
    expect(rows[0].variance).toBeNull();
    expect(rows[1].variance).toBeNull();
  });
  it('performance factor needs a budget; costs hide for non-office; material falls back to quantity', () => {
    const all = CC_OPTIONS.map((o) => o.key);
    expect(metricRows(all, { prod, costs }).some((r) => r.key === 'pf')).toBe(false);
    expect(metricRows(['pf'], { prod, budget: { budget_qty: 1, budget_hours: 4 } })[0].value).toBe('0.80');
    const field = metricRows(all, { prod, costs, mats: [{ quantity: 12, unit: 'TON' }] }, { showCost: false });
    expect(field.map((r) => r.key)).toEqual(['quantity', 'labor_hours', 'equip_hours', 'material', 'sub']);
    expect(field.find((r) => r.key === 'material').value).toBe('12.00 TON');
    const office = metricRows(['material', 'labor_cost', 'equip_cost'], { prod, costs });
    expect(office.map((r) => r.value)).toEqual(['$300', '$76', '$50']);
  });
});
