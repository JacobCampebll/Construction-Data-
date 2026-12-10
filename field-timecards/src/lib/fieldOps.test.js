import { describe, it, expect } from 'vitest';
import {
  stageView, needsGround, fieldKey, validateTemplate, missingAnswers, flaggedAnswers, repairNext, truckNext, sortRepairs,
  crewMakeupEvents, equipmentDownEvents, jobNoteEvents, newEvents, matchPattern, phaseGroupsByCode, rateOn, validateRate,
} from './fieldOps.js';
import { groupPhases } from './quantities.js';

describe('card approval stages and ground conditions', () => {
  const card = { status: 'submitted', pm_approved_by: 'pm@x.com', pm_approved_at: '2026-12-10T12:00:00Z', super_approved_by: null };
  it('lets office users with the capability set and clear their own stage only', () => {
    const v = stageView(card, { caps: ['superintendent'], isOffice: true });
    expect(v.find((s) => s.key === 'super')).toMatchObject({ canSet: true, done: false });
    expect(v.find((s) => s.key === 'pm')).toMatchObject({ canSet: false, canClear: false, done: true, who: 'pm@x.com' });
    expect(stageView(card, { caps: ['superintendent'], isOffice: false }).some((s) => s.canSet)).toBe(false);
    expect(stageView(card, { isOffice: true, isAdmin: true }).find((s) => s.key === 'pm').canClear).toBe(true);
    expect(stageView({ ...card, status: 'draft' }, { isOffice: true, isAdmin: true }).some((s) => s.canSet)).toBe(false);
  });
  it('asks for ground conditions only when the column is there and blank', () => {
    expect(needsGround({ ground_conditions: null })).toBe(true);
    expect(needsGround({ ground_conditions: 'Dry' })).toBe(false);
    expect(needsGround({ status: 'draft' })).toBe(false);
  });
});

describe('safety forms', () => {
  const fields = [
    { key: 'ppe', label: 'PPE checked', type: 'yesno', required: true },
    { key: 'ok', label: 'Crew briefed', type: 'check', required: true },
    { key: 'notes', label: 'Notes', type: 'textarea' },
  ];
  it('builds unique keys and checks templates', () => {
    expect(fieldKey('PPE checked?')).toBe('ppe_checked');
    expect(fieldKey('PPE checked', ['ppe_checked'])).toBe('ppe_checked_2');
    expect(validateTemplate({ name: '', fields: [] })).toHaveLength(2);
    expect(validateTemplate({ name: 'JSA', fields })).toEqual([]);
  });
  it('lists required answers left blank and items marked No', () => {
    expect(missingAnswers(fields, {})).toEqual(['PPE checked', 'Crew briefed']);
    expect(missingAnswers(fields, { ppe: 'no', ok: true })).toEqual([]);
    expect(flaggedAnswers(fields, { ppe: 'no' })).toEqual(['PPE checked']);
  });
});

describe('repair requests and truck orders', () => {
  it('lets the shop move a repair along and the reporter only cancel', () => {
    expect(repairNext({ status: 'open' }, { isShop: true }).map((x) => x[0])).toContain('in_progress');
    expect(repairNext({ status: 'open' }, { mine: true })).toEqual([['cancelled', 'Cancel']]);
    expect(repairNext({ status: 'in_progress' }, { mine: true })).toEqual([]);
    expect(truckNext({ status: 'requested' }, { isOffice: true }).map((x) => x[0])).toEqual(['confirmed', 'cancelled']);
    expect(truckNext({ status: 'confirmed' }, { mine: true })).toEqual([]);
  });
  it('puts down units first and closed ones last', () => {
    const rows = [
      { id: 'a', priority: 'normal', status: 'open', reported_at: '2026-12-10' },
      { id: 'b', priority: 'down', status: 'done', reported_at: '2026-12-10' },
      { id: 'c', priority: 'down', status: 'open', reported_at: '2026-12-09' },
    ];
    expect(sortRepairs(rows).map((r) => r.id)).toEqual(['c', 'a', 'b']);
  });
});

describe('alerts', () => {
  const rules = [
    { id: 'r1', kind: 'crew_makeup', active: true, condition: { tolerance: 0 } },
    { id: 'r2', kind: 'equipment_breakdown', active: true },
    { id: 'r3', kind: 'job_note', active: true, job_number: '226436' },
  ];
  const cards = [{ id: 'c1', job_number: '226436', work_date: '2026-12-10', foreman_name: 'Tom Reed' }];
  it('flags a crew short of its budget', () => {
    const budget = [{ job_number: '226436', pay_class_id: 'p1', head_count: 4 }, { job_number: '226436', pay_class_id: 'p2', head_count: 1 }];
    const crew = [{ card_id: 'c1', pay_class_id: 'p1' }, { card_id: 'c1', pay_class_id: 'p1' }, { card_id: 'c1', pay_class_id: 'p2' }];
    const out = crewMakeupEvents(rules, cards, crew, budget, [{ id: 'p1', code: 'LAB' }]);
    expect(out).toHaveLength(1);
    expect(out[0].message).toContain('short LAB 2/4');
    expect(crewMakeupEvents([{ ...rules[0], condition: { tolerance: 2 } }], cards, crew, budget)).toEqual([]);
  });
  it('flags units down and danger notes on worked jobs, without repeats', () => {
    const down = equipmentDownEvents(rules, [{ id: 'x', priority: 'down', status: 'open', equipment_no: '401', problem: 'Hydraulic leak' }, { id: 'y', priority: 'down', status: 'done' }]);
    expect(down).toHaveLength(1);
    expect(down[0].message).toContain('401');
    const notes = jobNoteEvents(rules, cards, [{ id: 'n', job_number: '226436', title: 'Power lines', severity: 'danger', active: true }], '2026-12-10');
    expect(notes[0].message).toBe('226436 worked 2026-12-10: Power lines');
    expect(newEvents([...down, ...notes], [down[0]])).toEqual(notes);
  });
});

describe('phase groups', () => {
  it('matches * patterns and builds groups per code', () => {
    expect(matchPattern('201.10', '201*')).toBe(true);
    expect(matchPattern('2010', '201.*')).toBe(false);
    expect(matchPattern('305', '305')).toBe(true);
    const groups = [{ id: 'g1', name: 'Base', sort: 1 }, { id: 'g2', name: 'Job only', job_number: '999' }];
    const pats = [{ group_id: 'g1', code_pattern: '201*' }, { group_id: 'g2', code_pattern: '*' }];
    expect(phaseGroupsByCode(['201.10', '305'], groups, pats, '226436')).toEqual({ '201.10': ['Base'] });
    const rows = [{ code: '201.10', unit: 'TON', budget_qty: 10, qty_to_date: 5 }, { code: '305', unit: 'LF', budget_qty: 1, qty_to_date: 1 }];
    expect(groupPhases(rows, 'phase_group', { tagsByCode: { '201.10': ['Base'] } }).map((g) => g.label)).toEqual(['Base', 'Not in a phase group']);
  });
});

describe('rate sets', () => {
  it('picks the rate in effect and checks a new rate', () => {
    const rates = [{ effective_from: '2026-01-01', rate: 30 }, { effective_from: '2026-07-01', rate: 32 }];
    expect(rateOn(rates, '2026-06-30').rate).toBe(30);
    expect(rateOn(rates, '2026-12-10').rate).toBe(32);
    expect(rateOn(rates, '2025-12-31')).toBeNull();
    expect(validateRate({ kind: 'pay_class', pay_class_id: 'p', rate: '30' })).toEqual([]);
    expect(validateRate({ kind: 'equipment', rate: '' })).toEqual(['Pick a unit.', 'Enter a rate.']);
    expect(validateRate({ kind: 'pay_class', pay_class_id: 'p', rate: '-1' })).toEqual(['Rate must be 0 or more.']);
  });
});

describe('reserved "_" keys on a form', () => {
  const fields = [
    { key: 'ppe', label: 'PPE checked', type: 'yesno', required: true },
    { key: '_followups', label: 'Follow-ups', type: 'yesno', required: true },
  ];
  it('are never questions: not required, not flagged', () => {
    expect(missingAnswers(fields, { ppe: 'yes' })).toEqual([]);
    expect(flaggedAnswers(fields, { ppe: 'no', _followups: 'no' })).toEqual(['PPE checked']);
  });
});
