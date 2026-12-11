import { describe, it, expect, beforeEach } from 'vitest';
import { filterGroupValues, loadFilterGroups, jobsForFilter, seedItems, sortGroups, NO_VALUE } from './setupFilters.js';
import { getSetupValue, putSetupValue, LOCAL_PREFIX } from './setupStore.js';
import { setupDetail } from './setupList.js';
import { makeFakeDb } from '../test/fakeDb.js';
import { jobExtras, currentRateSetId, jobSetupOf, addressLine, GLOBAL_RATES } from '../pages/setup/jobData.js';

beforeEach(() => localStorage.clear());

describe('setup filters (C2, C4)', () => {
  it('groups items by value (label)', () => {
    expect(filterGroupValues([{ value: '100100', label: 'Madison' }])).toEqual([{ label: 'Madison', values: ['100100'] }]);
    expect(filterGroupValues([
      { value: '2', label: 'Clark' }, { value: '1', label: 'Clark' }, { value: '3', label: '' }, { value: '4', label: 'Bath' },
    ])).toEqual([{ label: 'Bath', values: ['4'] }, { label: 'Clark', values: ['1', '2'] }, { label: NO_VALUE, values: ['3'] }]);
  });

  it('loads groups with their items, and gives null when the table is refused', async () => {
    const db = makeFakeDb({
      filter_group: [{ id: 'g2', name: 'PM', applies_to: 'job', sort: 20 }, { id: 'g1', name: 'County', applies_to: 'job', sort: 10 }, { id: 'g3', name: 'X', applies_to: 'cost_code' }],
      filter_group_item: [{ group_id: 'g1', value: '100100', label: 'Madison' }],
    });
    const gs = await loadFilterGroups(db, 'job');
    expect(gs.map((g) => g.name)).toEqual(['County', 'PM']);
    expect(gs[0].items).toHaveLength(1);
    expect(await loadFilterGroups(makeFakeDb({ filter_group: new Error('permission denied') }), 'job')).toBeNull();
    expect(jobsForFilter(gs[0], 'Madison')).toEqual(['100100']);
    expect(jobsForFilter({ items: [{ value: '226436/1010', label: 'A' }] }, 'A')).toEqual(['226436']);
    expect(sortGroups([{ name: 'b', sort: 0 }, { name: 'a', sort: 0 }]).map((g) => g.name)).toEqual(['a', 'b']);
  });

  it('seed items come from the MMR field', () => {
    expect(seedItems([{ job_number: '1', pm: 'Pat' }, { job_number: '2', pm: '' }], 'pm')).toEqual([{ value: '1', label: 'Pat', sort: 0 }]);
  });
});

describe('setupStore (§4)', () => {
  it('keeps the value in this browser when the setting write is refused', async () => {
    const r = await putSetupValue(async () => false, 'pay_item_filter_groups', [{ name: 'A' }]);
    expect(r).toEqual({ ok: true, local: true });
    expect(JSON.parse(localStorage.getItem(`${LOCAL_PREFIX}pay_item_filter_groups`))).toEqual([{ name: 'A' }]);
    expect(getSetupValue({}, 'pay_item_filter_groups', [])).toEqual([{ name: 'A' }]);
    expect(getSetupValue({ pay_item_filter_groups: [{ name: 'B' }] }, 'pay_item_filter_groups', [])).toEqual([{ name: 'B' }]);
  });

  it('drops the local copy once the database takes the write; missing keys use the fallback', async () => {
    localStorage.setItem(`${LOCAL_PREFIX}x`, '1');
    expect(await putSetupValue(async () => true, 'x', 2)).toEqual({ ok: true, local: false });
    expect(localStorage.getItem(`${LOCAL_PREFIX}x`)).toBeNull();
    expect(getSetupValue(null, 'x', 'dflt')).toBe('dflt');
    await putSetupValue(async () => { throw new Error('no'); }, 'job_setup', { a: 1 }, { localKey: 'job.100100', localValue: { p: 1 } });
    expect(JSON.parse(localStorage.getItem(`${LOCAL_PREFIX}job.100100`))).toEqual({ p: 1 });
  });
});

describe('job data fallbacks (FB-JOB, FB-JOBSET)', () => {
  const sets = [{ id: 'rs1', name: 'PRIVATE' }, { id: 'rs2', name: 'EQUIP' }];
  it('derives created date, address, rate sets', () => {
    const ex = jobExtras({
      codes: [{ job_number: '1', created_at: '2026-03-05T10:00:00Z' }, { job_number: '1', created_at: '2026-01-02T10:00:00Z' }],
      locs: [{ job_number: '1', kind: 'job', road_name: 'Main St', route_number: 'KY 1', city: 'Lex', sort: 0 }],
      rsj: [{ job_number: '1', rate_set_id: 'rs1', effective_from: '2026-01-01' }, { job_number: '1', rate_set_id: 'rs2', effective_from: '2027-01-01' }],
      sets,
      sheets: [{ id: 's1', name: 'Sheet A' }],
      settings: { job_setup: { 1: { equipment_rate_set: 'rs2', tm_labor_sheet: 's1' } } },
    }, '2026-12-11');
    expect(ex.of('1')).toMatchObject({ created: '2026-01-02', address1: 'Main St KY 1', city: 'Lex', employeeSet: 'PRIVATE', equipmentSet: 'EQUIP', tmLabor: 'Sheet A', tmEquipment: '' });
    expect(ex.of('2')).toMatchObject({ created: '', employeeSet: GLOBAL_RATES, equipmentSet: GLOBAL_RATES });
    expect(jobExtras({ sets, settings: { default_labor_rate_set: 'rs2' } }).of('9').employeeSet).toBe('EQUIP');
  });

  it('current rate set ignores future rows; job setup fills defaults', () => {
    expect(currentRateSetId([{ job_number: '1', rate_set_id: 'a', effective_from: '2027-01-01' }], '1', '2026-12-11')).toBeNull();
    expect(jobSetupOf({}, '1').premium_factor).toBe(1);
    expect(jobSetupOf({ 1: { premium_factor: 1.2 } }, '1').premium_factor).toBe(1.2);
    expect(addressLine({ road_name: 'Boonesboro Rd', city: 'Winchester', county: 'Clark' })).toBe('Boonesboro Rd, Winchester, Clark County');
    expect(addressLine({})).toBeNull();
  });

  it('setupDetail reads detail routes', () => {
    expect(setupDetail('/setup/jobs/100100')).toEqual({ slug: 'jobs', tail: '100100' });
    expect(setupDetail('/setup/employee-rates/set/PRIVATE')).toEqual({ slug: 'employee-rates', tail: 'PRIVATE' });
    expect(setupDetail('/setup/jobs')).toBeNull();
    expect(setupDetail('/setup/nope/x')).toBeNull();
  });
});
