import { describe, it, expect } from 'vitest';
import {
  cardTitleDate, dateBarLabel, allowedStatuses, statusFlags, groupByDate, interleaveRows,
  columnBadges, quantityLabel, cardTimeline, headerStatusLines, productionLink, defaultListFilter,
} from './timecards.js';
import { initials } from './people.js';
import { initialFilters } from '../pages/reports/kit.jsx';

describe('dates', () => {
  it('formats the card title and the list date bar', () => {
    expect(cardTitleDate('2026-12-05')).toBe('SATURDAY, December 05');
    expect(cardTitleDate('2026-01-14')).toBe('WEDNESDAY, January 14');
    expect(dateBarLabel('2026-12-05')).toBe('SAT, Dec 5');
  });
});

describe('status filter', () => {
  it('flags workflow steps', () => {
    expect(statusFlags('approved')).toEqual({ submitted: true, approved: true, sent: false, rejected: false });
    expect(statusFlags('draft').submitted).toBe(false);
  });
  it('Both everywhere keeps every status', () => {
    expect(allowedStatuses()).toEqual(['draft', 'submitted', 'approved', 'sent_to_payroll', 'rejected']);
    expect(allowedStatuses({}, false)).not.toContain('rejected');
  });
  it('applies Yes / No per step', () => {
    expect(allowedStatuses({ submitted: 'no' }, false)).toEqual(['draft']);
    expect(allowedStatuses({ submitted: 'yes', approved: 'no' }, false)).toEqual(['submitted']);
    expect(allowedStatuses({ approved: 'yes', sent: 'no' }, false)).toEqual(['approved']);
    expect(allowedStatuses({ sent: 'yes' }, true)).toEqual(['sent_to_payroll', 'rejected']);
    expect(allowedStatuses({ submitted: 'no', sent: 'yes' }, false)).toEqual([]);
  });
  it('defaults: 45 days for my cards, two weeks for all', () => {
    expect(defaultListFilter('mine', '2026-12-09').date).toEqual({ preset: 'custom', from: '2026-10-26', to: '2026-12-10' });
    expect(defaultListFilter('all', '2026-12-09').date.from).toBe('2026-11-26');
  });
});

describe('groupByDate', () => {
  it('groups consecutive cards under date bars', () => {
    const g = groupByDate([{ id: 1, work_date: '2026-12-05' }, { id: 2, work_date: '2026-12-05' }, { id: 3, work_date: '2026-12-04' }]);
    expect(g.map((x) => [x.label, x.cards.length])).toEqual([['SAT, Dec 5', 2], ['FRI, Dec 4', 1]]);
  });
});

describe('interleaveRows', () => {
  const emps = [{ id: 'ce1', employee_id: 'e1' }, { id: 'ce2', employee_id: 'e2' }];
  const eqs = [
    { id: 'q1', equipment_id: 'x1', operator_employee_id: 'e2' },
    { id: 'q2', equipment_id: 'x2', operator_employee_id: null },
    { id: 'q3', equipment_id: 'x3', operator_employee_id: 'e1' },
    { id: 'q4', equipment_id: 'x4', operator_employee_id: 'e9' },
  ];
  it('puts equipment under its operator and the rest in Unassigned Equipment', () => {
    expect(interleaveRows(emps, eqs).map((r) => r.key)).toEqual(['e:ce1', 'q:q3', 'e:ce2', 'q:q1', 'unassigned', 'q:q2', 'q:q4']);
    const rows = interleaveRows(emps, eqs);
    expect(rows.find((r) => r.key === 'q:q3').linked).toBe(true);
    expect(rows.find((r) => r.key === 'q:q4').linked).toBe(false);
  });
  it('falls back to the default operator from Setup', () => {
    expect(interleaveRows(emps, [eqs[1]], { x2: 'e1' }).map((r) => r.key)).toEqual(['e:ce1', 'q:q2', 'e:ce2']);
  });
  it('loses nothing when there are no employees', () => {
    expect(interleaveRows([], eqs).filter((r) => r.type === 'eq')).toHaveLength(4);
    expect(interleaveRows(emps, [])).toHaveLength(2);
  });
});

describe('column header helpers', () => {
  it('shows N for notes and M for materials or subs', () => {
    expect(columnBadges({ id: 'k1', internal_note: 'x' }, [], [])).toEqual(['N']);
    expect(columnBadges({ id: 'k1' }, [{ card_cost_code_id: 'k1' }], [])).toEqual(['M']);
    expect(columnBadges({ id: 'k1', inspector_note: ' ' }, [], [{ card_cost_code_id: 'k2' }])).toEqual([]);
  });
  it('formats the quantity footer', () => {
    expect(quantityLabel({ quantity: 372.13, unit: 'ton' })).toBe('372.13 TON');
    expect(quantityLabel({ quantity: 1500 })).toBe('1,500');
    expect(quantityLabel({ quantity: null, unit: 'ton' })).toBe('');
  });
});

describe('timeline', () => {
  const card = {
    status: 'approved', created_at: '2026-12-05T11:00:00Z', created_by: 'a',
    submitted_at: '2026-12-05T22:00:00Z', submitted_by: 'a', approved_at: '2026-12-06T14:00:00Z', approved_by: 'o',
    rejected_at: '2026-12-05T20:00:00Z', rejected_by: 'o', reject_reason: 'missing hours',
  };
  it('lists events newest first', () => {
    expect(cardTimeline(card).map((e) => e.text)).toEqual(['Approved by o', 'Submitted by a', 'Rejected by o', 'Created by a']);
  });
  it('header shows only lines that still apply', () => {
    expect(headerStatusLines(card).map((e) => e.kind)).toEqual(['approved', 'submitted']);
    expect(headerStatusLines({ ...card, status: 'rejected' }).map((e) => e.kind)).toEqual(['rejected']);
  });
});

describe('links and initials', () => {
  it('links to Production analysis for the card job and date', () => {
    expect(productionLink({ job_number: '226436', work_date: '2026-12-05' })).toBe('/reports/production-analysis?job=226436&from=2026-12-05&to=2026-12-05');
  });
  it('reads report filters from the URL', () => {
    const f = initialFilters('?r=production&job=226436&from=2026-12-05&to=2026-12-05');
    expect(f).toMatchObject({ from: '2026-12-05', to: '2026-12-05', job: { job_number: '226436' }, scope: 'active' });
    expect(initialFilters('?from=bad').from).not.toBe('bad');
  });
  it('makes initials', () => {
    expect(initials('Reed, Tom')).toBe('RT');
    expect(initials('Tom Reed')).toBe('TR');
  });
});
