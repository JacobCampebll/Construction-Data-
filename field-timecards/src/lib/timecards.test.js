import { describe, it, expect } from 'vitest';
import {
  cardTitleDate, dateBarLabel, allowedStatuses, statusFlags, groupByDate, interleaveRows,
  columnBadges, quantityLabel, cardTimeline, headerStatusLines, productionLink, defaultListFilter,
  reviewedFilter, filterFromQuery, sortOrder, maxResults, copyRowLabel,
  weeklyDayLabel, weekOfLabel, weeklyRow, weeklyTotals,
} from './timecards.js';
import { initials, isRealEmail, personName } from './people.js';
import { initialFilters } from '../pages/reports/kit.jsx';

describe('dates', () => {
  const T = '2026-12-10';
  it('formats the card title and the list date bar', () => {
    expect(cardTitleDate('2026-12-05', T)).toBe('SATURDAY, December 05');
    expect(cardTitleDate('2026-01-14', T)).toBe('WEDNESDAY, January 14');
    expect(dateBarLabel('2026-12-05', T)).toBe('SAT, Dec 5');
  });
  it('says TODAY and YESTERDAY for those two days (B4, D1)', () => {
    expect(dateBarLabel('2026-12-10', T)).toBe('TODAY, Dec 10');
    expect(dateBarLabel('2026-12-09', T)).toBe('YESTERDAY, Dec 9');
    expect(dateBarLabel('2026-12-08', T)).toBe('TUE, Dec 8');
    expect(cardTitleDate('2026-12-10', T)).toBe('TODAY, December 10');
    expect(cardTitleDate('2026-12-09', T)).toBe('YESTERDAY, December 09');
    expect(cardTitleDate('2026-12-11', T)).toBe('FRIDAY, December 11');
    // Across a month end.
    expect(dateBarLabel('2026-11-30', '2026-12-01')).toBe('YESTERDAY, Nov 30');
  });
  it('labels Copy Previous rows', () => {
    expect(copyRowLabel({ work_date: '2026-12-07', job_number: '226436', job_name: 'US 60' })).toBe('Mon, Dec 7 · 226436: US 60');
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
  it('defaults: This Pay Week for the office, 45 days (Custom) for my cards (B8)', () => {
    expect(defaultListFilter('mine', '2026-12-09').date).toEqual({ preset: 'custom', from: '2026-10-26', to: '2026-12-10' });
    expect(defaultListFilter('all', '2026-12-10', 0).date).toEqual({ preset: 'thisPayWeek', from: '2026-12-06', to: '2026-12-12' });
    expect(defaultListFilter('all', '2026-12-10', 1).date).toEqual({ preset: 'thisPayWeek', from: '2026-12-07', to: '2026-12-13' });
    const f = defaultListFilter('all', '2026-12-10');
    expect(f.status).toEqual({ submitted: 'both', approved: 'both', reviewed: 'both', sent: 'both' });
    expect(f).toMatchObject({ jobs: 'active', rejected: true, max: 100, sort: 'date' });
  });
  it('Reviewed (C5): a column test, and Yes drops drafts', () => {
    expect(reviewedFilter({ reviewed: 'yes' })).toBe('yes');
    expect(reviewedFilter({ reviewed: 'no' })).toBe('no');
    expect(reviewedFilter({ reviewed: 'both' })).toBeNull();
    expect(allowedStatuses({ reviewed: 'yes' }, false)).toEqual(['submitted', 'approved', 'sent_to_payroll']);
    expect(allowedStatuses({ reviewed: 'no' }, true)).toEqual(['draft', 'submitted', 'approved', 'sent_to_payroll', 'rejected']);
    expect(statusFlags('approved', { accounting_reviewed_at: '2026-12-09' }).reviewed).toBe(true);
  });
  it('Options (C6): sort keys and Max Results', () => {
    expect(sortOrder('job').map(([c]) => c)).toEqual(['job_number', 'work_date', 'foreman_name']);
    expect(sortOrder('foreman')[0]).toEqual(['foreman_name', true]);
    expect(sortOrder('nope')[0]).toEqual(['work_date', false]);
    expect([maxResults(25), maxResults(''), maxResults(0), maxResults(5000)]).toEqual([25, 100, 100, 1000]);
  });
  it('a ?status= link from the Dashboard seeds the filter (B7)', () => {
    const base = defaultListFilter('all', '2026-12-10');
    const sub = filterFromQuery(new URLSearchParams('status=submitted'), base, '2026-12-10');
    expect(sub.date).toEqual({ preset: 'custom', from: '2026-10-11', to: '2026-12-10' });
    expect(allowedStatuses(sub.status, sub.rejected)).toEqual(['submitted', 'rejected']);
    const rej = filterFromQuery(new URLSearchParams('status=rejected'), base, '2026-12-10');
    expect(allowedStatuses(rej.status, rej.rejected)).toEqual(['rejected']);
    expect(filterFromQuery(new URLSearchParams(''), base)).toBe(base);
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
    // D2: one line per status; a sent card shows Approved then Sent to Payroll.
    expect(headerStatusLines(card).map((e) => e.kind)).toEqual(['approved']);
    expect(headerStatusLines({ ...card, status: 'submitted' }).map((e) => e.kind)).toEqual(['submitted']);
    expect(headerStatusLines({ ...card, status: 'sent_to_payroll', sent_to_payroll_at: '2026-12-08T14:35:00Z' }).map((e) => e.text))
      .toEqual(['Approved by o', 'Sent to Payroll']);
    expect(headerStatusLines({ ...card, status: 'rejected' }).map((e) => e.kind)).toEqual(['rejected']);
    expect(headerStatusLines({ status: 'draft' }).map((e) => e.text)).toEqual(['Pending']);
  });
  it('drops test names instead of printing them (D2)', () => {
    const t = { status: 'approved', approved_at: '2026-12-06T14:00:00Z', approved_by: 'test.foreman@example.invalid' };
    expect(headerStatusLines(t).map((e) => e.text)).toEqual(['Approved']);
    expect(headerStatusLines(t, { 'test.foreman@example.invalid': 'Test Data' }).map((e) => e.text)).toEqual(['Approved']);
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

describe('Weekly Hours (G2–G4)', () => {
  it('labels the day and the pay week', () => {
    expect(weeklyDayLabel('2026-12-09', '2026-12-10')).toBe('YESTERDAY');
    expect(weeklyDayLabel('2026-12-10', '2026-12-10')).toBe('TODAY');
    expect(weeklyDayLabel('2026-12-08', '2026-12-10')).toBe('TUESDAY');
    expect(weekOfLabel('2026-12-06')).toBe('WEEK OF 12/06');
    expect(weekOfLabel('2027-01-03')).toBe('WEEK OF 01/03');
  });

  it('splits Worked / Other and adds this card into the week; the Total row sums every column', () => {
    const a = weeklyRow({ worked: 10, other: 0 }, { worked: 20, other: 4 });
    expect(a).toEqual({ dayWorked: 10, dayOther: 0, weekWorked: 30, weekOther: 4, total: 34 });
    const b = weeklyRow({ worked: 0, other: 8 });
    expect(b).toEqual({ dayWorked: 0, dayOther: 8, weekWorked: 0, weekOther: 8, total: 8 });
    expect(weeklyTotals([a, b])).toEqual({ dayWorked: 10, dayOther: 8, weekWorked: 30, weekOther: 12, total: 42 });
    expect(weeklyTotals([])).toEqual({ dayWorked: 0, dayOther: 0, weekWorked: 0, weekOther: 0, total: 0 });
  });
});

describe('isRealEmail (H6)', () => {
  it('accepts deliverable addresses only', () => {
    for (const ok of ['pat.lee@theallen.com', 'a@b.co', 'reed@x.com']) expect(isRealEmail(ok)).toBe(true);
    for (const bad of ['test.foreman@example.invalid', 'x@foo.test', 'x@foo.example', 'x@example.com', 'x@mail.example.com', 'x@example.org',
      'no-at-sign', 'a@b', 'a@b.', 'a b@c.com', '', null, undefined]) expect(isRealEmail(bad)).toBe(false);
  });

  it('test domains never print as a person', () => {
    expect(personName('x@foo.test')).toBe('');
    expect(personName('x@example.org')).toBe('');
    expect(personName('pat.lee@theallen.com')).toBe('Pat Lee');
  });
});

describe('activity timeline wording (H5)', () => {
  it('splits the bold verb from the "by Name" part', () => {
    const ev = cardTimeline({ approved_at: '2026-12-08T14:08:00Z', approved_by: 'nick@x.com', submitted_at: '2026-12-08T12:00:00Z', submitted_by: 'test.foreman@example.invalid' }, { 'nick@x.com': 'Nick Dunn' });
    expect(ev.map((e) => [e.verb, e.who, e.text])).toEqual([
      ['Approved', 'Nick Dunn', 'Approved by Nick Dunn'],
      ['Submitted', '', 'Submitted'],
    ]);
  });
});
