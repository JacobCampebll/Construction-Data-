import { describe, it, expect } from 'vitest';
import {
  globalCode, isLaborSet, isEquipmentSet, laborJobCounts, equipmentJobCounts, tmJobCounts, rateVersions, ratesAsOf,
  datedRateRows, copyRateRows, copyName, parseLaborRateCsv, parseEquipmentRateCsv, splitTotal, belowBase, usDate,
} from '../rateSetData.js';

describe('rate set helpers (D2–D7, E2–E5)', () => {
  const sets = [{ id: 'a', name: 'PRIVATE' }, { id: 'b', name: 'EQ-SET' }, { id: 'c', name: 'NEW' }];
  const rates = [{ rate_set_id: 'a', kind: 'pay_class' }, { rate_set_id: 'b', kind: 'equipment' }];

  it('global code: Setup Defaults name when it is free text, else GLOBAL / EQUIP', () => {
    expect(globalCode(undefined, sets)).toBe('GLOBAL');
    expect(globalCode('PRIVATE', sets)).toBe('GLOBAL');
    expect(globalCode('DEFAULT', sets)).toBe('DEFAULT');
    expect(globalCode('', sets, 'EQUIP')).toBe('EQUIP');
  });

  it('labor sets hold pay class rates or none; equipment sets hold equipment rates', () => {
    expect(sets.filter((s) => isLaborSet(rates, s.id)).map((s) => s.name)).toEqual(['PRIVATE', 'NEW']);
    expect(sets.filter((s) => isEquipmentSet(rates, s.id)).map((s) => s.name)).toEqual(['EQ-SET']);
  });

  it('job counts: global = MMR jobs without a set', () => {
    const jobs = [{ job_number: '1', on_monday_report: true }, { job_number: '2', on_monday_report: true }, { job_number: '3', on_monday_report: false }];
    const c = laborJobCounts(jobs, [{ job_number: '1', rate_set_id: 'a' }, { job_number: '1', rate_set_id: 'a', effective_from: '2026-01-01' }]);
    expect(c.global).toBe(1);
    expect(c.of('a')).toBe(1);
    const e = equipmentJobCounts(jobs, { job_setup: { 2: { equipment_rate_set: 'EQ-SET' } } }, sets);
    expect(e.global).toBe(1);
    expect(e.of('b')).toBe(1);
    const t = tmJobCounts({ job_setup: { 1: { tm_labor_sheet: 's1' } } }, [{ job_number: '2', tm_sheet_id: 's1' }, { job_number: '2', tm_sheet_id: 's1' }], [{ id: 's1', name: 'Std' }]);
    expect(t('s1')).toBe(2);
  });

  it('versions read newest first as "MM/DD/YYYY - Current" and older ranges', () => {
    const rows = [{ effective_from: '2024-01-01' }, { effective_from: '2025-05-14' }, { effective_from: '2025-05-14' }];
    expect(rateVersions(rows)).toEqual([['current', '05/14/2025 - Current'], ['2024-01-01', '01/01/2024 - 05/13/2025']]);
    expect(rateVersions([])).toEqual([['current', 'Current']]);
    expect(usDate('2025-05-14')).toBe('05/14/2025');
  });

  it('ratesAsOf keeps the latest row per key on or before the version date', () => {
    const rows = [
      { pay_class_id: 'p', effective_from: '2024-01-01', rate: 20 },
      { pay_class_id: 'p', effective_from: '2025-05-14', rate: 25 },
    ];
    expect(ratesAsOf(rows, (r) => r.pay_class_id).p.rate).toBe(25);
    expect(ratesAsOf(rows, (r) => r.pay_class_id, '2024-06-01').p.rate).toBe(20);
  });

  it('dated rows: one insert per changed key with the start date; copy keeps rows', () => {
    expect(datedRateRows({ setId: 'a', kind: 'pay_class', edits: { p: { rate: '30', ot_rate: '45', fringe: '' }, q: { rate: '' } }, date: '2026-12-14' }))
      .toEqual([{ rate_set_id: 'a', kind: 'pay_class', pay_class_id: 'p', equipment_id: null, shift: 1, effective_from: '2026-12-14', rate: 30, ot_rate: 45, ot2_rate: null, fringe: null }]);
    expect(datedRateRows({ setId: 'b', kind: 'equipment', edits: { e: { rate: 99 } }, date: '2026-12-14' })[0]).toMatchObject({ equipment_id: 'e', pay_class_id: null, kind: 'equipment' });
    expect(copyRateRows({ p: { kind: 'pay_class', pay_class_id: 'p', effective_from: '2025-01-01', rate: 20 } }, 'z')[0]).toMatchObject({ rate_set_id: 'z', rate: 20, effective_from: '2025-01-01' });
    expect(copyName('PRIVATE', ['PRIVATE COPY'])).toBe('PRIVATE COPY 2');
  });

  it('imports labor CSV by pay class code and equipment CSV by equipment_no (E5)', () => {
    const lab = parseLaborRateCsv('pay_class,rate,ot_rate,fringe\nOP1,30,45,5\nNOPE,1,,\n', [{ id: 'pc1', code: 'OP1' }]);
    expect(lab.edits).toEqual({ pc1: { rate: 30, ot_rate: 45, fringe: 5 } });
    expect(lab.bad).toEqual([3]);
    const eq = parseEquipmentRateCsv('equipment_no,total,ownership,operating\nEX1,,40,60\nex2,75,,\n', [{ id: 'q1', equipment_no: 'EX1' }, { id: 'q2', equipment_no: 'EX2' }]);
    expect(eq.edits).toEqual({ q1: { rate: 100, own: 40, op: 60 }, q2: { rate: 75, own: null, op: null } });
  });

  it('Ownership + Operating make Total; below-base check', () => {
    expect(splitTotal({ own: '40.5', op: '20.25', rate: '1' })).toBe(60.75);
    expect(splitTotal({ own: '40', rate: '70' })).toBe(70);
    expect(belowBase(20, 25)).toBe(true);
    expect(belowBase(30, 25)).toBe(false);
    expect(belowBase('', 25)).toBe(false);
  });
});

describe('rate set detail crumbs (A3)', async () => {
  const { buildNav, locate } = await import('../../../lib/nav.js');
  it('Setup / Employees / Rates / PRIVATE with Rates as a link', () => {
    const w = locate(buildNav({ isOffice: true, isAdmin: true }), '/setup/employee-rates/set/PRIVATE');
    expect(w.trail.slice(-3)).toEqual(['Employees', 'Rates', 'PRIVATE']);
    expect(w.links.slice(-2)).toEqual(['/setup/employee-rates', null]);
    const t = locate(buildNav({ isOffice: true, isAdmin: true }), '/setup/equipment-tm-rates/set/Standard%20T%26M');
    expect(t.trail.slice(-3)).toEqual(['Equipment', 'T&M Rates', 'Standard T&M']);
  });
});
