import { describe, it, expect } from 'vitest';
import {
  parseList, toKit, dateList, productionSummary, varianceByJob, weeklyTable, sortPeople, signaturePivot,
  mergeMatSubs, mixedUnits, revisedSincePayroll, costCodeSummary, activeJobNumbers, jobListOf,
} from './reportCalc.js';

describe('filters', () => {
  it('parses comma lists', () => {
    expect(parseList(' 572100, 572200.01 ;\n9 ')).toEqual(['572100', '572200.01', '9']);
    expect(parseList('')).toEqual([]);
  });

  it('turns a filter panel value into report filters', () => {
    const v = { date: { preset: 'last7', from: '2026-12-01', to: '2026-12-07' }, jobs: 'custom', job: { job_number: '226436' }, foremen: 'custom', foreman: 'Tom Reed', codes: 'custom', codeText: '5721, 5722' };
    expect(toKit(v)).toMatchObject({ from: '2026-12-01', to: '2026-12-07', job: { job_number: '226436' }, foreman: 'Tom Reed', codes: ['5721', '5722'], scope: 'active' });
    expect(toKit({ ...v, jobs: 'all', foremen: 'all', codes: 'all' })).toMatchObject({ job: null, foreman: '', codes: [] });
  });

  it('Jobs: Active / By Job Tags / Custom (A7)', () => {
    const d = { date: { from: 'a', to: 'b' } };
    // Active waits for the list, then filters to it.
    expect(toKit({ ...d, jobs: 'active' })).toMatchObject({ pending: true, job: null });
    expect(toKit({ ...d, jobs: 'active' }, { activeJobs: ['1', '2'] })).toMatchObject({ jobs: ['1', '2'], jobsActive: true });
    expect(toKit({ ...d, jobs: 'active' }, { activeJobs: ['1'] }).pending).toBeUndefined();
    // Custom: one job stays a single job; several become a list.
    expect(toKit({ ...d, jobs: 'custom', jobList: [{ job_number: '9' }] })).toMatchObject({ job: { job_number: '9' } });
    expect(toKit({ ...d, jobs: 'custom', jobList: [{ job_number: '9' }, { job_number: '10' }] })).toMatchObject({ job: null, jobs: ['9', '10'] });
    expect(jobListOf({ job: { job_number: '5' } })).toEqual([{ job_number: '5' }]);
    // By Job Tags resolves through job_tag; a tag with no jobs matches nothing.
    expect(toKit({ ...d, jobs: 'tags', jobTags: ['T1'] })).toMatchObject({ pending: true });
    expect(toKit({ ...d, jobs: 'tags', jobTags: ['T1'] }, { tagJobs: ['7'] }).jobs).toEqual(['7']);
    expect(toKit({ ...d, jobs: 'tags', jobTags: ['T1'] }, { tagJobs: [] }).jobs).toEqual(['(none)']);
    // All (reports without a Jobs section) adds nothing.
    expect(toKit({ ...d, jobs: 'all' }).jobs).toBeUndefined();
  });

  it('Foremen Custom checklist and Cost Code tags (A9, A11)', () => {
    expect(toKit({ foremen: 'custom', foremenList: ['A', 'B'] })).toMatchObject({ foremen: ['A', 'B'], foreman: '' });
    expect(toKit({ foremen: 'custom', foreman: 'Tom' })).toMatchObject({ foreman: 'Tom' });
    expect(toKit({ codes: 'tags', codeTags: ['C'] }, { tagCodes: ['5721'] }).codes).toEqual(['5721']);
    expect(toKit({ codes: 'tags', codeTags: ['C'] }).pending).toBe(true);
  });

  it('FB-A7: Active jobs are unfinished, recently scheduled or have an active cost code', () => {
    const jobs = [
      { job_number: '100', completion_date: null, last_scheduled: null },
      { job_number: '200', completion_date: '2026-01-01', last_scheduled: '2026-11-01' },
      { job_number: '300', completion_date: '2026-01-01', last_scheduled: '2026-01-01' },
      { job_number: '400', completion_date: '2027-03-01', last_scheduled: null },
      { job_number: '500', completion_date: '2025-06-30', last_scheduled: null },
    ];
    expect(activeJobNumbers(jobs, ['500', '600'], '2026-12-10')).toEqual(['100', '200', '400', '500', '600']);
    expect(activeJobNumbers([], [], '2026-12-10')).toEqual([]);
  });

  it('lists the days of a range, capped', () => {
    expect(dateList('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    expect(dateList('2026-01-01', '2026-12-31', 7)).toHaveLength(7);
    expect(dateList('', '2026-01-01')).toEqual([]);
  });
});

describe('Production Analysis', () => {
  const prod = [
    { job_number: '226436', job_name: 'US 60', code: '572100', description: 'Asphalt', unit: 'ton', quantity: 300, labor_hours: 40 },
    { job_number: '226436', job_name: 'US 60', code: '572100', description: 'Asphalt', unit: 'ton', quantity: 100, labor_hours: 10 },
    { job_number: '226436', job_name: 'US 60', code: '999', description: 'No budget', unit: 'ea', quantity: 5, labor_hours: 3 },
    { job_number: '230001', job_name: 'KY 9', code: '1001', description: 'Milling', unit: 'sy', quantity: 1000, labor_hours: 30 },
  ];
  const budgets = [
    { job_number: '226436', code: '572100', budget_qty: 1000, budget_hours: 100 },
    { job_number: '230001', code: '1001', budget_qty: 4000, budget_hours: 100 },
  ];
  const s = productionSummary(prod, budgets);

  it('adds up quantity and hours by job and cost code, with expected and performance', () => {
    const a = s.find((r) => r.code === '572100');
    expect(a).toMatchObject({ actual_qty: 400, actual_hours: 50, budget_qty: 1000, completion: 40, expected: 40, performance: 0.8 });
    const m = s.find((r) => r.code === '1001');
    expect(m).toMatchObject({ expected: 25, actual_hours: 30, performance: 0.83 });
    expect(s.find((r) => r.code === '999')).toMatchObject({ budget_qty: null, expected: null, performance: null, completion: null });
    expect(s.map((r) => r.code)).toEqual(['999', '572100', '1001']);
  });

  it('charts Expected − Actual by job, skipping unbudgeted codes', () => {
    expect(varianceByJob(s)).toEqual([
      { job_number: '226436', job_name: 'US 60', expected: 40, actual: 50, variance: -10 },
      { job_number: '230001', job_name: 'KY 9', expected: 25, actual: 30, variance: -5 },
    ]);
  });
});

describe('weekly tables', () => {
  const rows = [
    { row_type: 'employee', employee_id: 'E1', employee_no: '1001', employee_name: 'Reed, Tom', pay_class: 'OP1', work_date: '2026-12-07', hours: 8, job_number: '1' },
    { row_type: 'employee', employee_id: 'E1', employee_no: '1001', employee_name: 'Reed, Tom', pay_class: 'OP1', work_date: '2026-12-07', hours: 2, job_number: '2' },
    { row_type: 'employee', employee_id: 'E2', employee_no: '0900', employee_name: 'Adams, Al', work_date: '2026-12-08', hours: 9.5, job_number: '1' },
    { row_type: 'equipment', equipment_id: 'Q1', equipment_no: 'EX-1', equipment_description: 'Excavator', work_date: '2026-12-07', hours: 7 },
  ];
  const days = ['2026-12-07', '2026-12-08'];

  it('makes one row per person with a column per day', () => {
    const t = weeklyTable(rows, 'employee', days);
    expect(t).toHaveLength(2);
    expect(t[0]).toMatchObject({ id: 'E1', no: '1001', total: 10, jobs: ['1', '2'], days: { '2026-12-07': 10, '2026-12-08': 0 } });
    expect(weeklyTable(rows, 'equipment', days)[0]).toMatchObject({ no: 'EX-1', name: 'Excavator', total: 7 });
  });

  it('sorts by name or code', () => {
    const t = weeklyTable(rows, 'employee', days);
    expect(sortPeople(t, 'name').map((r) => r.no)).toEqual(['0900', '1001']);
    expect(sortPeople(t, 'code').map((r) => r.no)).toEqual(['0900', '1001']);
    expect(sortPeople([{ no: '2', name: 'A' }, { no: '10', name: 'B' }], 'code').map((r) => r.no)).toEqual(['2', '10']);
  });
});

describe('Signatures pivot', () => {
  const base = { card_id: 'C1', work_date: '2026-12-05', job_number: '1', foreman_name: 'F' };
  const rows = [
    { ...base, employee_id: 'E1', employee_name: 'A', question_id: 'Q2', prompt: 'Hurt?', sort: 20, answer: 'no' },
    { ...base, employee_id: 'E1', employee_name: 'A', question_id: 'Q1', prompt: 'Breaks?', sort: 10, answer: 'yes' },
    { ...base, employee_id: 'E2', employee_name: 'B', question_id: 'Q1', prompt: 'Breaks?', sort: 10, answer: null },
    { ...base, employee_id: 'E2', employee_name: 'B', question_id: 'Q2', prompt: 'Hurt?', sort: 20, answer: 'yes', note: 'ok' },
  ];

  it('puts questions in order as columns and marks who signed', () => {
    const p = signaturePivot(rows);
    expect(p.questions.map((q) => q.prompt)).toEqual(['Breaks?', 'Hurt?']);
    expect(p.rows.map((r) => [r.employee_name, r.signed])).toEqual([['A', true], ['B', false]]);
    expect(p.rows[1].notes).toEqual(['ok']);
  });

  it('filters signed / unsigned', () => {
    expect(signaturePivot(rows, 'signed').rows.map((r) => r.employee_name)).toEqual(['A']);
    expect(signaturePivot(rows, 'unsigned').rows.map((r) => r.employee_name)).toEqual(['B']);
  });
});

describe('Materials and Subs, units, payroll revisions', () => {
  it('merges materials and subs into one list by date', () => {
    const out = mergeMatSubs(
      [{ id: 1, work_date: '2026-12-02', item: 'Asphalt', unit: 'ton', quantity: 20, vendor: 'Plant' }],
      [{ id: 2, work_date: '2026-12-01', subcontractor: 'Stripe Co', description: 'Striping', unit: 'lf', quantity: 500, hours: 6 }],
    );
    expect(out.map((r) => [r.type, r.name])).toEqual([['Subcontract', 'Stripe Co'], ['Material', 'Asphalt']]);
    expect(out[0].id).toBe('s-2');
  });

  it('spots mixed units', () => {
    expect(mixedUnits([{ unit: 'TON' }, { unit: 'ton' }, { unit: '' }])).toBe(false);
    expect(mixedUnits([{ unit: 'ton' }, { unit: 'lf' }])).toBe(true);
  });

  it('flags cards changed after payroll', () => {
    expect(revisedSincePayroll({ sent_to_payroll_at: '2026-12-08T10:00:00Z', updated_at: '2026-12-08T10:00:30Z' })).toBe(false);
    expect(revisedSincePayroll({ sent_to_payroll_at: '2026-12-08T10:00:00Z', updated_at: '2026-12-09T08:00:00Z' })).toBe(true);
    expect(revisedSincePayroll({ updated_at: '2026-12-09T08:00:00Z' })).toBe(false);
  });
});

describe('Cost Code Summary', () => {
  const progress = [
    { job_number: '1', code: '100', budget_qty: 10, qty_to_date: 4, has_budget: true },
    { job_number: '1', code: '200', budget_qty: 5, qty_to_date: 0, has_budget: true },
  ];
  const prod = [
    { job_number: '1', code: '100', quantity: 2, labor_hours: 8 },
    { job_number: '1', code: '300', description: 'Extra', unit: 'ea', quantity: 1, labor_hours: 2 },
  ];

  it('shows codes with time in the period, plus codes the progress view lacks', () => {
    const r = costCodeSummary(progress, prod);
    expect(r.map((x) => [x.code, x.period_qty, x.period_hours])).toEqual([['100', 2, 8], ['300', 1, 2]]);
    expect(r[1].has_budget).toBe(false);
  });

  it('includes every code when asked, and filters by code', () => {
    expect(costCodeSummary(progress, prod, true).map((x) => x.code)).toEqual(['100', '200', '300']);
    expect(costCodeSummary(progress, prod, true, ['2']).map((x) => x.code)).toEqual(['200']);
  });
});
