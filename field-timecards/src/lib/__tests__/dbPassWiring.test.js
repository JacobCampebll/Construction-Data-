import { describe, it, expect, beforeEach } from 'vitest';
import { makeFakeDb } from '../../test/fakeDb.js';
import { photoLabel, savePhotoLabel, PHOTO_LABEL_KEY, cleanLabel } from '../voiceLog.js';
import { isLocked, lockBlocks, isLockError, lockAwareError, mustChange, LOCK_MESSAGE } from '../payrollLock.js';
import { friendly } from '../supabase.js';
import { PAYROLL_FIELDS, PAYROLL_GROUPS, addFields, checkPayrollFormat, groupColumns } from '../exportMap.js';
import { otSplit, checkOtSplit, clampOt, otTotals, CARD_SHIFTS } from '../timecards.js';
import {
  SHIFTS, shiftKey, splitShiftKey, shiftOf, datedRateRows, copyRateRows, parseLaborRateCsv, equipmentJobCounts, tmJobCounts,
} from '../../pages/setup/rateSetData.js';
import {
  rowToSetup, setupToRow, jobSetupMap, jobSetupOf, loadJobSetups, loadJobSetup, saveJobSetups, jobExtras, EMPTY_JOB_SETUP, JOB_ADDRESS_FIELDS,
} from '../../pages/setup/jobData.js';
import { withOvertime, regularHours, hoursDetailColumns } from '../../pages/reports/detail.jsx';

beforeEach(() => localStorage.clear());

// A client whose card_photo update answers with the given result.
const photoClient = (result) => {
  const calls = [];
  return {
    calls,
    from: (t) => {
      const ops = [];
      calls.push({ t, ops });
      const q = {
        update: (v) => { ops.push(['update', v]); return q; },
        eq: (...a) => { ops.push(['eq', ...a]); return q; },
        select: (...a) => { ops.push(['select', ...a]); return typeof result === 'function' ? result() : Promise.resolve(result); },
      };
      return q;
    },
  };
};

describe('Voice Log photo captions (card_photo.caption)', () => {
  it('writes the caption to card_photo and keeps nothing locally when a row comes back', async () => {
    localStorage.setItem(PHOTO_LABEL_KEY, JSON.stringify({ p1: 'stale' }));
    const c = photoClient({ data: [{ id: 'p1' }], error: null });
    expect(await savePhotoLabel('p1', '  Tack Coat  ', c)).toEqual({ label: 'Tack Coat', stored: 'db' });
    expect(c.calls[0]).toEqual({ t: 'card_photo', ops: [['update', { caption: 'Tack Coat' }], ['eq', 'id', 'p1'], ['select', 'id']] });
    expect(localStorage.getItem(PHOTO_LABEL_KEY)).toBeNull();
    expect(photoLabel({ id: 'p1', caption: 'Tack Coat' })).toBe('Tack Coat');
  });

  it('reads photo.caption straight from the row', () => {
    expect(photoLabel({ id: 'p9', caption: 'Mat Temp' })).toBe('Mat Temp');
    expect(photoLabel({ id: 'p9', caption: null })).toBe('');
    expect(photoLabel(null)).toBe('');
  });

  it('falls back to this iPad on an error, a 0-row (RLS) update, a thrown call or no database id', async () => {
    expect((await savePhotoLabel('p1', 'Base', photoClient({ data: null, error: { message: 'offline' } }))).stored).toBe('local');
    expect((await savePhotoLabel('p2', 'Surface', photoClient({ data: [], error: null }))).stored).toBe('local');
    expect((await savePhotoLabel('p3', 'Cores', photoClient(() => Promise.reject(new Error('Failed to fetch'))))).stored).toBe('local');
    expect((await savePhotoLabel('tmp-4', 'Milling', null)).stored).toBe('local');
    expect(JSON.parse(localStorage.getItem(PHOTO_LABEL_KEY))).toEqual({ p1: 'Base', p2: 'Surface', p3: 'Cores', 'tmp-4': 'Milling' });
    // The waiting label shows over the saved caption until a later save reaches the database.
    expect(photoLabel({ id: 'p1', caption: 'Old' })).toBe('Base');
  });

  it('an empty label clears the caption (null) and labels are cut to 40 characters', async () => {
    const c = photoClient({ data: [{ id: 'p1' }], error: null });
    await savePhotoLabel('p1', '   ', c);
    expect(c.calls[0].ops[0]).toEqual(['update', { caption: null }]);
    expect(cleanLabel('x'.repeat(50))).toHaveLength(40);
  });
});

describe('Payroll lock: server enforced, admins override', () => {
  const lock = { enabled: true, from: '2026-12-01', to: '2026-12-07' };
  it('isLocked stays the visual hint; lockBlocks never blocks an admin', () => {
    expect(isLocked(lock, '2026-12-03')).toBe(true);
    expect(lockBlocks(lock, '2026-12-03')).toBe(true);
    expect(lockBlocks(lock, '2026-12-03', { isAdmin: true })).toBe(false);
    expect(lockBlocks(lock, '2026-12-08')).toBe(false);
    expect(lockBlocks({ ...lock, enabled: false }, '2026-12-03')).toBe(false);
  });

  it('the database lock error reads as the lock message from RPCs and from friendly()', () => {
    const e = { message: 'This date is payroll-locked (Preferences)', code: 'P0001' };
    expect(isLockError(e)).toBe(true);
    expect(lockAwareError(e)).toBe(LOCK_MESSAGE);
    expect(lockAwareError(new Error('P0001: This date is payroll-locked (Preferences)'))).toBe(LOCK_MESSAGE);
    expect(friendly({ message: 'ERROR: This date is payroll-locked (Preferences)' })).toBe(LOCK_MESSAGE);
  });

  it('an RLS refusal or 0-row result on a locked date reads as the lock; otherwise the fallback', () => {
    const rls = { message: 'new row violates row-level security policy for table "card_hours"' };
    const none = { message: 'JSON object requested, multiple (or no) rows returned', code: 'PGRST116' };
    expect(lockAwareError(rls, { locked: true })).toBe(LOCK_MESSAGE);
    expect(lockAwareError(none, { locked: true })).toBe(LOCK_MESSAGE);
    expect(lockAwareError(rls, { locked: false, fallback: friendly })).toBe('You do not have permission to change this.');
    expect(lockAwareError({ message: 'boom' }, { locked: true })).toBe('boom');
  });

  it('mustChange throws on an error or a 0-row update and returns the rows otherwise', () => {
    expect(mustChange({ data: [{ id: 1 }], error: null })).toEqual([{ id: 1 }]);
    expect(() => mustChange({ data: [], error: null }, { locked: true })).toThrow(LOCK_MESSAGE);
    expect(() => mustChange({ data: [], error: null })).toThrow(/Nothing was changed/);
    expect(() => mustChange({ data: null, error: { message: 'This date is payroll-locked (Preferences)' } })).toThrow(LOCK_MESSAGE);
  });
});

describe('Payroll export fields from preview_payroll / create_payroll_batch', () => {
  const NEW = ['reg_hours', 'ot_hours', 'ot2_hours', 'earn_code', 'ot_earn_code', 'ot2_earn_code', 'union_code', 'department'];
  it('lists every new row field as a real (not fixed-only) field', () => {
    for (const f of NEW) {
      const d = PAYROLL_FIELDS.find((x) => x.field === f);
      expect(d, f).toBeTruthy();
      expect(d.fixedOnly, f).toBeFalsy();
    }
    expect(PAYROLL_GROUPS).toEqual(['Pay Classes', 'Labor', 'Hours', 'Earn Codes']);
  });

  it('adds them as field columns that checkPayrollFormat accepts', () => {
    const cols = addFields([], NEW);
    expect(cols.every((c) => c.field && !('value' in c))).toBe(true);
    expect(checkPayrollFormat({ columns: cols })).toBe('');
    expect(groupColumns(cols).map((g) => g.group)).toEqual(['Pay Classes', 'Labor', 'Hours', 'Earn Codes']);
  });

  it('company and pay rate level stay fixed values', () => {
    expect(addFields([], ['company', 'pay_rate_level'])).toEqual([{ header: 'Company', value: '' }, { header: 'Pay Rate Level', value: '' }]);
    expect(checkPayrollFormat({ columns: [{ header: 'X', field: 'company' }] })).toMatch(/Unknown field/);
  });
});

describe('OT / 2nd OT on card_hours, Shift 4', () => {
  it('splits hours into Regular / OT / 2nd OT', () => {
    expect(otSplit({ hours: 10, ot_hours: 2, ot2_hours: 0.5 })).toEqual({ hours: 10, reg: 7.5, ot: 2, ot2: 0.5 });
    expect(otSplit({ hours: '8' })).toEqual({ hours: 8, reg: 8, ot: 0, ot2: 0 });
  });

  it('checks ot_hours + ot2_hours <= hours and no negatives (the database check)', () => {
    expect(checkOtSplit(10, 2, 0.5)).toBe('');
    expect(checkOtSplit(10, '', '')).toBe('');
    expect(checkOtSplit(10, 8, 2.5)).toMatch(/more than the hours/);
    expect(checkOtSplit(10, -1, 0)).toMatch(/negative/);
    expect(checkOtSplit(10, 'x', 0)).toMatch(/numbers/);
  });

  it('trims 2nd OT then OT when hours drop below the split', () => {
    expect(clampOt({ ot_hours: 2, ot2_hours: 1 }, 10)).toBeNull();
    expect(clampOt({ ot_hours: 2, ot2_hours: 1 }, 2.5)).toEqual({ ot_hours: 2, ot2_hours: 0.5 });
    expect(clampOt({ ot_hours: 4, ot2_hours: 1 }, 3)).toEqual({ ot_hours: 3, ot2_hours: 0 });
    expect(otTotals([{ ot_hours: 1, ot2_hours: 0.5 }, { ot_hours: '2' }])).toEqual({ ot: 3, ot2: 0.5 });
  });

  it('time cards allow shifts 1-4', () => {
    expect(CARD_SHIFTS).toEqual([1, 2, 3, 4]);
    expect(SHIFTS).toEqual([1, 2, 3, 4]);
  });

  it('Employee Detail: Regular / OT / 2nd OT from card_hours, matched on the entry id', () => {
    const rows = withOvertime([{ id: 'h1', hours: 10 }, { id: 'h2', hours: 6 }], [{ id: 'h1', ot_hours: '2', ot2_hours: '1' }]);
    expect(rows).toEqual([{ id: 'h1', hours: 10, ot_hours: 2, ot2_hours: 1 }, { id: 'h2', hours: 6, ot_hours: 0, ot2_hours: 0 }]);
    expect(rows.map(regularHours)).toEqual([7, 6]);
    const cols = hoursDetailColumns('employee');
    const byKey = Object.fromEntries(cols.map((c) => [c.key, c]));
    expect(['regular', 'ot_hours', 'ot2_hours'].map((k) => byKey[k].label)).toEqual(['Regular', 'OT', '2nd OT']);
    expect(byKey.ot_hours.get(rows[0])).toBe(2);
    expect(byKey.ot2_hours.title).toBeUndefined();
  });
});

describe('rate_set_rate shift, 2nd OT, ownership and operating', () => {
  it('shift keys', () => {
    expect(shiftKey('p', 3)).toBe('p|3');
    expect(splitShiftKey('p|4')).toEqual(['p', 4]);
    expect(splitShiftKey('p')).toEqual(['p', 1]);
    expect(shiftOf({})).toBe(1);
    expect(shiftOf({ shift: 4 })).toBe(4);
  });

  it('labor rows carry shift and ot2_rate; equipment rows carry ownership / operating', () => {
    const lab = datedRateRows({ setId: 's', kind: 'pay_class', date: '2026-12-14', edits: { 'p|4': { rate: '40', ot_rate: '60', ot2_rate: '80', fringe: '5' } } });
    expect(lab).toEqual([{ rate_set_id: 's', kind: 'pay_class', pay_class_id: 'p', equipment_id: null, shift: 4, effective_from: '2026-12-14', rate: 40, ot_rate: 60, ot2_rate: 80, fringe: 5 }]);
    const eq = datedRateRows({ setId: 's', kind: 'equipment', date: '2026-12-14', edits: { q: { rate: 100, own: 40, op: 60 } } });
    expect(eq[0]).toMatchObject({ equipment_id: 'q', shift: 1, rate: 100, ownership_rate: 40, operating_rate: 60 });
  });

  it('copy keeps shift and the new rates; CSV import reads shift and ot2_rate', () => {
    const out = copyRateRows({ k: { kind: 'pay_class', pay_class_id: 'p', shift: 2, effective_from: '2025-01-01', rate: 30, ot2_rate: 50 } }, 'z');
    expect(out[0]).toMatchObject({ rate_set_id: 'z', shift: 2, rate: 30, ot2_rate: 50, ownership_rate: null, operating_rate: null });
    const { edits, bad } = parseLaborRateCsv('pay_class,rate,ot_rate,fringe,ot2_rate,shift\nOP1,30,45,5,60,4\nOP1,28,42,3,,1\n', [{ id: 'pc1', code: 'OP1' }]);
    expect(bad).toEqual([]);
    expect(edits).toEqual({ 'pc1|4': { rate: 30, ot_rate: 45, fringe: 5, ot2_rate: 60 }, pc1: { rate: 28, ot_rate: 42, fringe: 3 } });
  });
});

describe('field.job_setup table (one row per job)', () => {
  it('row <-> setup, with Address 2 / State / Zip', () => {
    expect(JOB_ADDRESS_FIELDS).toEqual(['address1', 'address2', 'city', 'state', 'zip']);
    const s = rowToSetup({ job_number: '1', premium_factor: '1.150', address2: 'Suite 4', state: 'KY', zip: '40391', notes: null, extra: null });
    expect(s).toMatchObject({ premium_factor: 1.15, address2: 'Suite 4', state: 'KY', zip: '40391', notes: '', extra: {} });
    expect(setupToRow('1', { ...EMPTY_JOB_SETUP, premium_factor: '', state: 'KY', zip: '40391', heavybid_code: '' }, 'a@x.com'))
      .toMatchObject({ job_number: '1', premium_factor: 1, state: 'KY', zip: '40391', heavybid_code: null, updated_by: 'a@x.com', extra: {} });
    expect(Object.keys(setupToRow('1', { junk: 1, city: 'Lex' }))).toEqual(['job_number', 'city']);
  });

  it('table rows win over the old setting, which still fills jobs with no row', () => {
    const m = jobSetupMap([{ job_number: '1', equipment_rate_set: 'rsB' }], { 1: { equipment_rate_set: 'rsA' }, 2: { tm_labor_sheet: 's1' } });
    expect(jobSetupOf(m, '1').equipment_rate_set).toBe('rsB');
    expect(jobSetupOf(m, '2').tm_labor_sheet).toBe('s1');
  });

  it('loads and saves through the job_setup table', async () => {
    const tables = { job_setup: [{ job_number: '100100', warning_template: 'Paving', premium_factor: 1.1 }] };
    const db = makeFakeDb(tables);
    const all = await loadJobSetups(null, db);
    expect(all['100100']).toMatchObject({ warning_template: 'Paving', premium_factor: 1.1 });
    expect((await loadJobSetup('100100', null, db)).warning_template).toBe('Paving');
    await saveJobSetups(['100100', '226436'], { equipment_rate_set: 'rs9' }, { current: all, email: 'o@x.com', client: db });
    const up = db.calls.find((c) => c.table === 'job_setup' && c.ops.some(([o]) => o === 'upsert'));
    const [, rows, opts] = up.ops.find(([o]) => o === 'upsert');
    expect(opts).toEqual({ onConflict: 'job_number' });
    expect(rows.map((r) => [r.job_number, r.equipment_rate_set, r.warning_template, r.updated_by])).toEqual([
      ['100100', 'rs9', 'Paving', 'o@x.com'], ['226436', 'rs9', null, 'o@x.com'],
    ]);
  });

  it('a refused read gives the legacy values; a refused write throws a readable error', async () => {
    const db = makeFakeDb({ job_setup: new Error('permission denied for table job_setup') });
    expect(await loadJobSetups({ 7: { notes: 'old' } }, db)).toMatchObject({ 7: { notes: 'old' } });
    await expect(saveJobSetups(['7'], { notes: 'x' }, { client: db })).rejects.toThrow('Only the office can change job setup.');
  });

  it('job counts and the job list read the table map', () => {
    const setups = jobSetupMap([{ job_number: '1', equipment_rate_set: 'EQ', tm_labor_sheet: 's1', address1: '12 Main St', city: 'Winchester' }]);
    const counts = equipmentJobCounts([{ job_number: '1' }, { job_number: '2' }], setups, [{ id: 'eq1', name: 'EQ' }]);
    expect([counts.of('eq1'), counts.global]).toEqual([1, 1]);
    expect(tmJobCounts(setups, [], [{ id: 's1', name: 'Std' }])('s1')).toBe(1);
    const ex = jobExtras({ setups, sets: [{ id: 'eq1', name: 'EQ' }], locs: [{ job_number: '1', kind: 'job', road_name: 'Old Rd', city: 'Old' }] });
    expect(ex.of('1')).toMatchObject({ equipmentSet: 'EQ', address1: '12 Main St', city: 'Winchester' });
  });
});
