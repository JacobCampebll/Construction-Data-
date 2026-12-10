import { describe, it, expect } from 'vitest';
import {
  parseList, toKit, dateList, productionSummary, varianceByJob, weeklyTable, sortPeople, signaturePivot,
  mergeMatSubs, mixedUnits, revisedSincePayroll, costCodeSummary, activeJobNumbers, jobListOf,
  costByCode, costExpectations, productionMeasure, measureKind, measureLabel, revisionCount, cardRevisions, isReviseEvent,
  changeText, eojType, eojActuals, eojEstimates, eojTotals, unmatchedActivities,
  DAILY_DEFAULTS, dailyOptions, dailyJobBlocks, dailyTitle, mdyDate, dailyMse, expectedHoursFor,
  weeklyHourBuckets, weeklySheet, weeklySheetTotal, personLabel, accountingCode, weeklyHoursGrid,
  hoursAsOf, signaturesByEmployeeDay, splitMatSubs, isMaterialType,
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

// ---------------------------------------------------------------------------
// Reports Pass 2: Job, Cost Code and Time Card reports
// ---------------------------------------------------------------------------
describe('FB-1 cost expectations', () => {
  const lines = [
    { job_number: '1', cost_code: 'A', line_type: 'labor', cost: 2000, hours: 40 },
    { job_number: '1', cost_code: 'A', line_type: 'equipment', cost: 1000, hours: 20 },
    { job_number: '1', cost_code: 'A', line_type: 'material', cost: 500 },
    { job_number: '1', cost_code: 'A', line_type: 'quantity', quantity: 300 },
    { job_number: '2', cost_code: 'B', line_type: 'sub', cost: 99.5 },
  ];

  it('costByCode sums cost by type and labor / equipment hours, skipping quantity lines', () => {
    const m = costByCode(lines);
    expect(m.get('1|A')).toEqual({ labor: 2000, equipment: 1000, material: 500, sub: 0, total: 3500, laborHours: 40, equipmentHours: 20 });
    expect(m.get('2|B').total).toBe(99.5);
    expect(costByCode(lines, (r) => r.cost_code).get('A').total).toBe(3500);
  });

  it('budgeted cost = budget hours × rate$; expected cost = expected hours × rate$', () => {
    // rate$ = 3500 / 40 = 87.5 a labor hour; expected hours = 300 × 100 / 1000 = 30.
    const e = costExpectations({ budget_qty: 1000, budget_hours: 100, actual_qty: 300, jtd_cost: 3500, jtd_hours: 40 });
    expect(e).toEqual({ rate: 87.5, budgetHours: 100, expectedHours: 30, budgetCost: 8750, expectedCost: 2625 });
  });

  it('no budget or no rate reads as $0', () => {
    expect(costExpectations({ budget_qty: 0, budget_hours: 100, actual_qty: 5, jtd_cost: 100, jtd_hours: 10 })).toMatchObject({ expectedHours: 0, expectedCost: 0, budgetCost: 1000 });
    expect(costExpectations({ budget_qty: 10, budget_hours: 100, actual_qty: 5, jtd_cost: 100, jtd_hours: 0 })).toMatchObject({ rate: 0, budgetCost: 0, expectedCost: 0, expectedHours: 50 });
    expect(costExpectations()).toMatchObject({ budgetCost: 0, expectedCost: 0 });
  });

  it('productionMeasure follows the Analyzing measure (B1)', () => {
    const summary = [{ job_number: '1', code: 'A', actual_qty: 300, actual_hours: 40, equipment_hours: 20, budget_qty: 1000, budget_hours: 100, expected: 30 }];
    const ctx = { range: costByCode(lines), jtd: costByCode(lines), jtdHours: new Map([['1|A', 40]]), jtdEquip: new Map([['1|A', { qty: 600, equipmentHours: 30 }]]) };
    const hrs = productionMeasure(summary, 'labor_hours', ctx)[0];
    expect([hrs.m_expected, hrs.m_actual, hrs.m_variance]).toEqual([30, 40, -10]);
    const total = productionMeasure(summary, 'total_cost', ctx)[0];
    expect([total.m_expected, total.m_actual, total.m_variance]).toEqual([2625, 3500, -875]);
    // Labor cost: 2000 / 40 = $50 an hour × 30 expected hours.
    expect(productionMeasure(summary, 'labor_cost', ctx)[0]).toMatchObject({ m_expected: 1500, m_actual: 2000 });
    expect(productionMeasure(summary, 'equipment_cost', ctx)[0]).toMatchObject({ m_expected: 750, m_actual: 1000 });
    expect(productionMeasure(summary, 'labor_equipment_cost', ctx)[0]).toMatchObject({ m_expected: 2250, m_actual: 3000 });
    // Equipment hours: 300 × (30 equipment hours ÷ 600 to date) = 15 expected.
    expect(productionMeasure(summary, 'equipment_hours', ctx)[0]).toMatchObject({ m_expected: 15, m_actual: 20, m_variance: -5 });
    // No budget: no expected figure, no variance.
    expect(productionMeasure([{ ...summary[0], expected: null }], 'total_cost', ctx)[0]).toMatchObject({ m_expected: null, m_variance: null });
    expect(measureKind('total_cost')).toBe('money');
    expect(measureLabel('labor_equipment_cost')).toBe('Labor & Equipment Cost');
    expect(varianceByJob(productionMeasure(summary, 'total_cost', ctx), { expected: 'm_expected', actual: 'm_actual' })).toEqual([{ job_number: '1', job_name: undefined, expected: 2625, actual: 3500, variance: -875 }]);
  });
});

describe('FB-F revisions from the change log', () => {
  const log = [
    { card_id: 'C1', at: '2026-12-07T10:00:00Z', actor: 'a@x', before: { status: 'draft' }, after: { status: 'submitted' } },
    { card_id: 'C1', at: '2026-12-07T12:00:00Z', actor: 'b@x', before: { status: 'submitted' }, after: { status: 'draft' } },
    { card_id: 'C1', at: '2026-12-08T09:00:00Z', actor: 'c@x', before_status: 'sent_to_payroll', after_status: 'draft' },
    { card_id: 'C2', at: '2026-12-07T09:00:00Z', actor: 'd@x', before: { status: 'draft' }, after: { status: 'draft' } },
  ];

  it('counts revise events (status back to draft after submit, approve or payroll)', () => {
    expect(revisionCount(log)).toBe(2);
    expect(revisionCount([])).toBe(0);
    expect(isReviseEvent({ before: { status: 'approved' }, after: { status: 'draft' } })).toBe(true);
    expect(isReviseEvent({ before: { status: 'rejected' }, after: { status: 'draft' } })).toBe(false);
  });

  it('cardRevisions: revisions, the last change and a revision after payroll', () => {
    const m = cardRevisions(log, [{ id: 'C1', sent_to_payroll_at: '2026-12-08T08:00:00Z' }, { id: 'C2' }]);
    expect(m.get('C1')).toEqual({ revisions: 2, lastAt: '2026-12-08T09:00:00Z', lastBy: 'c@x', revisedAfterPayroll: true });
    expect(m.get('C2')).toMatchObject({ revisions: 0, lastBy: 'd@x', revisedAfterPayroll: false });
  });

  it('changeText says what changed', () => {
    expect(changeText({ table_name: 'time_card', action: 'update', before: { status: 'submitted' }, after: { status: 'draft' } })).toBe('Status: submitted → draft');
    expect(changeText({ table_name: 'card_hours', action: 'update', row_id: 'h1', before: { hours: 8 }, after: { hours: 10 } }, { h1: 'for Cole, Cal on 572100' })).toBe('Hours 8 → 10 for Cole, Cal on 572100');
    expect(changeText({ table_name: 'card_cost_code', action: 'insert', after: { code: '1001' } })).toBe('Added cost code: 1001');
    expect(changeText({ table_name: 'card_material', action: 'update', before: { quantity: 5, updated_at: 'x' }, after: { quantity: 6, updated_at: 'y' } })).toBe('quantity: 5 → 6');
  });
});

describe('End-Of-Job Review rollups (B11–B15)', () => {
  it('cost types from line type and the material cost type', () => {
    expect(eojType('labor')).toBe('Labor');
    expect(eojType('equipment')).toBe('Equipment');
    expect(eojType('material', 'Supplies')).toBe('Supplies');
    expect(eojType('material', 'supply')).toBe('Supplies');
    expect(eojType('material', 'Aggregate')).toBe('Material');
    expect(eojType('sub')).toBe('Subcontracts');
    expect(eojType('other')).toBe('Misc/Custom');
  });

  it('actuals by type; setup estimates use job-to-date cost per labor hour (FB-EOJ)', () => {
    const costs = [
      { line_type: 'labor', cost: 2000, hours: 40 }, { line_type: 'equipment', cost: 1000 },
      { line_type: 'material', cost: 500, source_id: 'm1' }, { line_type: 'material', cost: 250, source_id: 'm2' }, { line_type: 'sub', cost: 100 },
    ];
    expect(eojActuals(costs, new Map([['m1', 'Supplies']]))).toEqual({ Labor: 2000, Equipment: 1000, Material: 250, Supplies: 500, Subcontracts: 100, 'Misc/Custom': 0 });
    const est = eojEstimates({ source: 'setup', progress: [{ budget_hours: 60 }, { budget_hours: 40 }], jtd: { labor: 2000, equipment: 1000, laborHours: 40 } });
    expect(est).toEqual({ Labor: 5000, Equipment: 2500, Material: 0, Supplies: 0, Subcontracts: 0, 'Misc/Custom': 0 });
    const mmr = eojEstimates({ source: 'mmr', phases: [{ phase: '1000 Labor', unit: '$', budget: 900 }, { phase: '2000 Equipment rental', unit: '$', budget: 400 }, { phase: '3000 Base', unit: 'ton', budget: 50 }, { phase: '4000 Traffic', unit: '$', budget: 75 }] });
    expect(mmr).toMatchObject({ Labor: 900, Equipment: 400, 'Misc/Custom': 75, Material: 0 });
  });

  it('totals add a Total row; variance = Estimated − Actual', () => {
    const t = eojTotals({ Labor: 5000, Equipment: 2500 }, { Labor: 2000, Equipment: 3000, Material: 100 });
    expect(t.map((r) => r.type)).toEqual(['Labor', 'Equipment', 'Material', 'Supplies', 'Subcontracts', 'Misc/Custom', 'Total']);
    expect(t[1].variance).toBe(-500);
    expect(t[6]).toMatchObject({ estimated: 7500, actual: 5100, variance: 2400, total: true });
  });

  it('activities without matching cost codes: unmatched MMR phases and codes with time but no budget', () => {
    const progress = [{ code: '572100', has_budget: true }, { code: '1001', has_budget: false, description: 'Milling', hours_to_date: 12 }];
    const phases = [{ phase: '5721 Asphalt', unit: 'ton', budget: 10, used: 5 }, { phase: '999000 Traffic control', unit: '$', budget: 5000, used: 1200 }];
    const rows = unmatchedActivities(phases, progress, new Map([['1001', { cost: 480, hours: 12 }]]));
    expect(rows.map((r) => [r.source, r.code, r.actual])).toEqual([['MMR phase', '999000 Traffic control', 1200], ['Cost code with no budget', '1001', 480]]);
  });
});


// ---------------------------------------------------------------------------
// Pass 3: Daily, Weekly, Detail, Signatures and Materials/Subs
// ---------------------------------------------------------------------------
describe('Daily Report (D1, D3, D4, D8)', () => {
  it('D1: Signatures is off by default; Pictures follows Diary; older lists gain Pictures', () => {
    expect(DAILY_DEFAULTS).not.toContain('signatures');
    expect(DAILY_DEFAULTS).toEqual(expect.arrayContaining(['diary', 'pictures', 'timecard', 'notes', 'matl', 'schedules', 'equipment']));
    expect(dailyOptions({ options: ['diary', 'timecard'] })).toEqual(['diary', 'timecard', 'pictures']);
    expect(dailyOptions({ options: ['diary', 'timecard'], optionsV: 2 })).toEqual(['diary', 'timecard']);
    expect(dailyOptions({ options: ['pictures', 'timecard'], optionsV: 2 })).toEqual(['timecard']);
    expect(dailyOptions({})).toEqual(DAILY_DEFAULTS);
  });

  it('D4: one block per job per day, titled as HeavyJob prints it', () => {
    const c = (id, date, job, name) => ({ card: { id, work_date: date, job_number: job, job_name: name } });
    const blocks = dailyJobBlocks([c('a', '2026-12-10', '125428', 'John Preece Rec Center'), c('b', '2026-12-09', '9', 'X'), c('d', '2026-12-10', '125428', 'John Preece Rec Center')]);
    expect(blocks.map((b) => [b.work_date, b.job_number, b.fulls.length])).toEqual([['2026-12-09', '9', 1], ['2026-12-10', '125428', 2]]);
    expect(dailyTitle(blocks[1])).toBe('Daily Report - JOHN PREECE REC CENTER (125428)');
    expect(mdyDate('2026-12-10')).toBe('12/10/2026');
    expect(mdyDate('2026-01-05')).toBe('1/5/2026');
  });

  it('D8: received (and subs) vs installed, with the material code as MSE Code', () => {
    const out = dailyMse({
      cols: [{ id: 'K1', code: '572100', description: 'Asphalt surface' }],
      mats: [
        { id: 'm1', material_id: 'M1', item: 'Asphalt', unit: 'ton', quantity: 20, received_installed: 'received' },
        { id: 'm2', item: 'Tack', unit: 'gal', quantity: 5, received_installed: null },
        { id: 'm3', material_id: 'M1', item: 'Asphalt', unit: 'ton', quantity: 18, received_installed: 'installed', card_cost_code_id: 'K1' },
      ],
      subs: [{ id: 's1', sub_name: 'Stripe Co', description: 'Striping', unit: 'lf', quantity: 500 }],
    }, { M1: { code: 'ASPH-1', description: 'Surface mix' } });
    expect(out.received.map((r) => [r.code, r.description, r.quantity])).toEqual([['ASPH-1', 'Surface mix', 20], ['Tack', 'Tack', 5], ['Stripe Co', 'Striping', 500]]);
    expect(out.installed).toEqual([expect.objectContaining({ costCode: '572100', costDescription: 'Asphalt surface', code: 'ASPH-1', quantity: 18 })]);
  });

  it('D3: expected hours = quantity × budget hours per unit', () => {
    expect(expectedHoursFor(300, { budget_qty: 1000, budget_hours: 100 })).toBe(30);
    expect(expectedHoursFor(300, { budget_qty: 0, budget_hours: 100 })).toBe(0);
  });
});

describe('Weekly reports (E1, E4, E5, E6, E8)', () => {
  const r = (o) => ({ row_type: 'employee', employee_id: 'E1', employee_no: '07345', employee_name: 'Correll, Richard', work_date: '2026-12-07', is_hour_code: false, ...o });
  const rows = [
    r({ id: 'h1', hours: 8, cost_code: '572100', job_number: '1', card_id: 'C1', foreman_name: 'F', pay_class: 'OP1' }),
    r({ id: 'h2', hours: 2, cost_code: 'E0', is_hour_code: true, job_number: '1', card_id: 'C1', foreman_name: 'F', pay_class: 'OP1' }),
    r({ id: 'h3', hours: 4, cost_code: 'WX', is_hour_code: true, work_date: '2026-12-08', job_number: '1', card_id: 'C2', foreman_name: 'F', pay_class: 'OP1' }),
    r({ id: 'h4', hours: 9, cost_code: '572100', work_date: '2026-12-08', job_number: '1', card_id: 'C2', foreman_name: 'F', pay_class: 'OP1' }),
  ];
  const paid = new Set(['E0']);
  const days = ['2026-12-07', '2026-12-08'];

  it('E6: Entered, Non-Work, Paid and All from hour codes', () => {
    expect(weeklyHourBuckets(rows, paid)).toEqual({ entered: 17, nonWork: 4, paid: 19, all: 23 });
    expect(weeklyHourBuckets(rows, { E0: true })).toEqual({ entered: 17, nonWork: 4, paid: 19, all: 23 });
    expect(weeklyHourBuckets([], paid)).toEqual({ entered: 0, nonWork: 0, paid: 0, all: 0 });
  });

  it('E1/E4: Week\'s Sum is job hours; Combined adds paid hour codes; cells keep the hour code', () => {
    const [t] = weeklySheet(rows, 'employee', days, { paid });
    expect(t.days['2026-12-07']).toEqual({ hours: 8, codes: { E0: 2 } });
    expect(t.days['2026-12-08']).toEqual({ hours: 9, codes: { WX: 4 } });
    expect([t.weekSum, t.combined]).toEqual([17, 19]);
    const [off] = weeklySheet(rows, 'employee', days, { paid, includeHourCodes: false });
    expect([off.weekSum, off.combined, off.days['2026-12-07'].codes]).toEqual([17, 17, {}]);
    const total = weeklySheetTotal([t, { ...t, id: 'x', linkedTo: 'E1' }], days);
    expect([total.weekSum, total.combined, total.days['2026-12-07'].hours]).toEqual([17, 19, 8]);
    const [one] = weeklySheet(rows, 'employee', ['2026-12-08'], { paid });
    expect([one.weekSum, one.combined, one.days['2026-12-07']]).toEqual([9, 9, undefined]);
  });

  it('E3: Display name by; FB-E2 accounting codes', () => {
    expect(personLabel('Correll, Richard', '07345')).toBe('CORRELL, RICHARD (07345)');
    expect(personLabel('Correll, Richard', '07345', 'first')).toBe('Richard Correll (07345)');
    expect(accountingCode('employee', { employee_no: '07345' })).toBe('7345');
    expect(accountingCode('employee', { employee_no: '07345', external_id: 'VP-88' })).toBe('VP-88');
    expect(accountingCode('equipment', { equipment_no: 'CH-1274' })).toBe('1274');
  });

  it('E5: one row per employee × foreman × job × cost code × pay class with day cells and buckets', () => {
    const grid = weeklyHoursGrid(rows, 'employee', days, { paid, foremanCode: new Map([['C1', '22465'], ['C2', '22465']]) });
    const job = grid.find((g) => g.cost_code === '572100');
    expect(job).toMatchObject({ foreman_code: '22465', days: { '2026-12-07': 8, '2026-12-08': 9 }, dayCard: { '2026-12-07': 'C1', '2026-12-08': 'C2' }, entered: 17, all: 17 });
    expect(grid.find((g) => g.cost_code === 'E0')).toMatchObject({ entered: 0, paid: 2, nonWork: 0, all: 2 });
    expect(grid.find((g) => g.cost_code === 'WX')).toMatchObject({ entered: 0, paid: 0, nonWork: 4, all: 4 });
  });

  it('E8: equipment rows carry Entered and Total Costed', () => {
    const eq = [
      { id: 'q1', row_type: 'equipment', equipment_id: 'Q1', equipment_no: 'CH-1274', equipment_description: 'Excavator', work_date: '2026-12-07', hours: 6, cost_code: '1', job_number: '1', card_id: 'C1' },
      { id: 'q2', row_type: 'equipment', equipment_id: 'Q1', equipment_no: 'CH-1274', equipment_description: 'Excavator', work_date: '2026-12-08', hours: 3, cost_code: '1', job_number: '1', card_id: 'C2' },
    ];
    expect(weeklyHoursGrid(eq, 'equipment', days, { costed: new Set(['q1']) })[0]).toMatchObject({ entered: 9, costed: 6 });
    expect(weeklyHoursGrid(eq, 'equipment', days)[0]).toMatchObject({ entered: 9, costed: 9 });
  });
});

describe('Signatures by employee and day (G6, G7, FB-G7)', () => {
  it('undoes hour changes made after the sign-off', () => {
    const current = new Map([['h1', 10], ['h2', 2]]);
    const log = [
      { at: '2026-12-07T15:00:00Z', action: 'update', row_id: 'h1', before: { hours: 8 }, after: { hours: 9 } },
      { at: '2026-12-07T19:00:00Z', action: 'update', row_id: 'h1', before: { hours: 9 }, after: { hours: 10 } },
      { at: '2026-12-07T20:00:00Z', action: 'insert', row_id: 'h2', before: null, after: { hours: 2 } },
      { at: '2026-12-07T21:00:00Z', action: 'delete', row_id: 'h3', before: { hours: 1 }, after: null },
    ];
    expect(hoursAsOf(current, log, '2026-12-07T18:00:00Z')).toBe(10);
    expect(hoursAsOf(current, log, '2026-12-07T22:00:00Z')).toBe(12);
    expect(hoursAsOf(current, [], null)).toBe(12);
  });

  it('one row per employee per day: jobs listed, No wins, hours matched', () => {
    const base = { work_date: '2026-12-07', employee_id: 'E1', employee_no: '07345', employee_name: 'Correll, Richard', foreman_name: 'Rickey Losh' };
    const rows = [
      { ...base, card_id: 'C1', job_number: '125428', job_name: 'Rec Center', question_id: 'Q1', prompt: 'Injury?', sort: 1, answer: 'yes' },
      { ...base, card_id: 'C2', job_number: '226436', job_name: 'US 60', question_id: 'Q1', prompt: 'Injury?', sort: 1, answer: 'no' },
      { ...base, employee_id: 'E2', employee_no: '1', employee_name: 'B', card_id: 'C1', job_number: '125428', question_id: 'Q1', prompt: 'Injury?', sort: 1, answer: null },
    ];
    const hours = new Map([['E1|2026-12-07', { sign: 10, card: 10 }], ['E2|2026-12-07', { sign: null, card: 8 }]]);
    const p = signaturesByEmployeeDay(rows, 'both', hours);
    expect(p.rows).toHaveLength(2);
    const a = p.rows.find((r) => r.employee_id === 'E1');
    expect(a.jobs.map((j) => j.job_number)).toEqual(['125428', '226436']);
    expect(a.answers.Q1).toBe('no');
    expect([a.signed, a.sign_hours, a.card_hours, a.match]).toEqual([true, 10, 10, true]);
    const b = p.rows.find((r) => r.employee_id === 'E2');
    expect([b.signed, b.sign_hours, b.match]).toEqual([false, null, false]);
    expect(signaturesByEmployeeDay(rows, 'signed', hours).rows.map((r) => r.employee_id)).toEqual(['E1']);
    expect(signaturesByEmployeeDay(rows, 'unsigned', hours).rows.map((r) => r.employee_id)).toEqual(['E2']);
  });
});

describe('Materials and Subs split (G11)', () => {
  it('Received or Installed; blank counts as Received; cost types', () => {
    const out = splitMatSubs(
      [
        { id: 1, item: 'Asphalt', material_code: 'ASPH-1', quantity: 20, received_installed: null, cost_type: 'Material' },
        { id: 2, item: 'Asphalt', material_code: 'ASPH-1', quantity: 18, received_installed: 'installed', cost_type: null },
        { id: 3, item: 'Fuel', quantity: 40, received_installed: 'received', cost_type: 'Expense' },
      ],
      [{ id: 4, subcontractor: 'Stripe Co', description: 'Striping', quantity: 500 }],
    );
    expect(out.map((r) => [r.id, r.resource_code, r.cost_type, r.received, r.installed])).toEqual([
      ['m-1', 'ASPH-1', 'Material', 20, null],
      ['m-2', 'ASPH-1', 'Material', null, 18],
      ['m-3', 'Fuel', 'Expense', 40, null],
      ['s-4', 'Stripe Co', 'Subcontract', 500, null],
    ]);
    expect([isMaterialType(null), isMaterialType('materials'), isMaterialType('Expense')]).toEqual([true, true, false]);
  });
});
