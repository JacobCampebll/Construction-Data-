import { describe, it, expect } from 'vitest';
import {
  outstandingItems, filterOutstanding, isOverdue, applyFollowup, followupChanges, inspectionCounts, preTripCounts, sumCounts,
  daysBetween, inRange, recorderName, titleCase, pickedText, filterHistory, knownAssignees, isOutstanding, FOLLOWUP_STATUSES,
} from './safetyData.js';
import { presetRange } from '../components/hj/FilterPanel.jsx';
import { readFilters, writeFilters } from '../components/hj/HistoryFilters.jsx';

const template = {
  id: 't1', name: 'Shop Inspection', fields: [
    { key: 'ext', label: 'Fire extinguisher charged', type: 'yesno' },
    { key: 'panel', label: 'Clearance around panels', type: 'yesno' },
    { key: 'exits', label: 'Exits marked', type: 'yesno' },
    { key: 'notes', label: 'Notes', type: 'text' },
  ],
};
const form = (over = {}) => ({
  id: 'f1', template_id: 't1', status: 'submitted', job_number: '100710', submitted_by: 'eric@x.com',
  submitted_at: '2026-12-04T15:00:00Z', answers: { ext: 'no', panel: 'no', exits: 'yes', notes: 'n' }, ...over,
});
const base = { templates: [template], jobs: { 100710: "Clay's Ferry Shop" }, names: { 'eric@x.com': 'ERIC ROMNEY' }, today: '2026-12-10' };

describe('outstandingItems (B1, B4, B5, B13)', () => {
  it('makes one row per No answer on a submitted form', () => {
    const rows = outstandingItems({ ...base, forms: [form()] });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      job: "100710: Clay's Ferry Shop", form: 'Shop Inspection', type: 'Facility', recorder: 'ERIC ROMNEY',
      status: 'Issue Reported', assignee: '', days: 6, since: 6, view: '/safety/inspections/f1#item-ext',
    });
  });

  it('skips drafts and drops a row once it is Corrected', () => {
    expect(outstandingItems({ ...base, forms: [form({ status: 'draft' })] })).toHaveLength(0);
    const answers = applyFollowup(form().answers, ['ext'], { status: 'Corrected' }, 'me@x.com', '2026-12-09T12:00:00Z');
    const rows = outstandingItems({ ...base, forms: [form({ answers })] });
    expect(rows.map((r) => r.fieldKey)).toEqual(['panel']);
    expect(outstandingItems({ ...base, forms: [form({ answers })], all: true })).toHaveLength(2);
  });

  it('counts Since Last Update from the last follow-up change', () => {
    const answers = applyFollowup(form().answers, ['panel'], { status: 'In Progress' }, 'me@x.com', '2026-12-08T12:00:00Z');
    const row = outstandingItems({ ...base, forms: [form({ answers })] }).find((r) => r.fieldKey === 'panel');
    expect(row).toMatchObject({ status: 'In Progress', days: 6, since: 2 });
  });

  it('reads pre-trip defects as Equipment rows tied to repair requests', () => {
    const trip = { id: 'p1', equipment_id: 'q1', work_date: '2026-12-07', inspector: 'tom@x.com', items: { lights: 'ok', air_brakes: 'defect' } };
    const eq = [{ id: 'q1', equipment_no: '401' }];
    const [row] = outstandingItems({ ...base, preTrips: [trip], equipment: eq });
    expect(row).toMatchObject({ type: 'Equipment', form: 'Pre-Trip Inspection', item: 'Air Brakes (401)', status: 'Issue Reported', editable: false, recorder: 'tom', days: 3 });
    const open = outstandingItems({ ...base, preTrips: [{ ...trip, repair_request_id: 'r1' }], repairs: [{ id: 'r1', status: 'in_progress' }] });
    expect(open[0].status).toBe('In Progress');
    expect(outstandingItems({ ...base, preTrips: [{ ...trip, repair_request_id: 'r1' }], repairs: [{ id: 'r1', status: 'done' }] })).toHaveLength(0);
  });

  it('applies the drawer filters', () => {
    const rows = outstandingItems({ ...base, forms: [form(), form({ id: 'f2', job_number: '200', submitted_by: 'sam@x.com', submitted_at: '2026-10-01T12:00:00Z' })] });
    expect(filterOutstanding(rows, { jobs: ['200'] })).toHaveLength(2);
    expect(filterOutstanding(rows, { recorders: ['ERIC@x.com'] })).toHaveLength(2);
    expect(filterOutstanding(rows, { range: { from: '2025-10-01', to: '' } })).toHaveLength(4);
    expect(filterOutstanding(rows, { range: { from: '2026-11-01', to: '' } })).toHaveLength(2);
  });

  it('highlights rows at or past the threshold', () => {
    expect(isOverdue(6, 5)).toBe(true);
    expect(isOverdue(3, 5)).toBe(false);
    expect(isOverdue(118, 200)).toBe(false);
    expect(isOverdue(225, 200)).toBe(true);
  });
});

describe('applyFollowup (B12, B13)', () => {
  it('saves status, assignees and appended comments, keeping every answer', () => {
    let a = applyFollowup({ ext: 'no', notes: 'x' }, ['ext'], { status: 'In Progress', assignees: [{ name: 'ERIC ROMNEY' }], comment: 'Ordered' }, 'me@x.com', 'T1');
    a = applyFollowup(a, ['ext'], { comment: 'Installed' }, 'me@x.com', 'T2');
    expect(a.ext).toBe('no');
    expect(a.notes).toBe('x');
    expect(a._followups.ext.status).toBe('In Progress');
    expect(a._followups.ext.assignees).toEqual([{ name: 'ERIC ROMNEY' }]);
    expect(a._followups.ext.comments.map((c) => c.text)).toEqual(['Ordered', 'Installed']);
    expect(a._followups.ext.history).toEqual([{ by: 'me@x.com', at: 'T1', status: 'In Progress' }]);
    expect(a._followups.ext.updated_at).toBe('T2');
    expect(applyFollowup(a, ['ext'], { assignees: null })._followups.ext.assignees).toEqual([]);
  });

  it('knows when nothing would change', () => {
    expect(followupChanges({})).toBe(false);
    expect(followupChanges({ comment: '  ' })).toBe(false);
    expect(followupChanges({ status: 'On Hold' })).toBe(true);
    expect(followupChanges({ assignees: null })).toBe(true);
    expect(FOLLOWUP_STATUSES).toEqual(['Issue Reported', 'In Progress', 'On Hold', 'Corrected', 'No Issue']);
    expect(isOutstanding('No Issue')).toBe(false);
    expect(isOutstanding(undefined)).toBe(true);
  });

  it('lists free-text assignees once', () => {
    expect(knownAssignees([{ assignees: [{ name: 'Bo' }] }, { assignees: [{ name: 'bo' }, { name: 'Al', email: 'al@x.com' }] }])).toEqual(['Al', 'Bo']);
  });
});

describe('inspection counts (D5)', () => {
  it('counts yes/no answers; N/A is not inspected', () => {
    const fields = Array.from({ length: 99 }, (_, i) => ({ key: `q${i}`, type: 'yesno' }));
    const answers = Object.fromEntries(fields.map((f, i) => [f.key, i < 97 ? 'yes' : i === 97 ? 'no' : 'na']));
    expect(inspectionCounts(fields, answers)).toEqual({ total: 99, inspected: 98, passed: 97, failed: 1, na: 1, passPct: 99, failPct: 1 });
    expect(inspectionCounts([], {})).toMatchObject({ inspected: 0, passPct: 0 });
    expect(preTripCounts({ lights: 'ok', brakes: 'defect', horn: 'na' })).toMatchObject({ inspected: 2, failed: 1, passPct: 50 });
    expect(sumCounts([{ inspected: 2, passed: 1, failed: 1, na: 0 }, { inspected: 2, passed: 2, failed: 0, na: 0 }])).toMatchObject({ inspected: 4, passPct: 75 });
  });
});

describe('dates and text', () => {
  it('counts whole days and checks ranges on Eastern days', () => {
    expect(daysBetween('2026-12-04T15:00:00Z', '2026-12-10')).toBe(6);
    expect(daysBetween('2026-12-11', '2026-12-10')).toBe(0);
    expect(inRange('2026-12-05T03:00:00Z', '2026-12-05', '')).toBe(false); // 10 pm Dec 4 in Kentucky
    expect(inRange('2026-12-05', '', '')).toBe(true);
  });
  it('names recorders and picks', () => {
    expect(recorderName('Eric@x.com', { 'eric@x.com': 'ERIC ROMNEY' })).toBe('ERIC ROMNEY');
    expect(recorderName('pat.lee@x.com')).toBe('pat.lee');
    expect(titleCase('air_brakes')).toBe('Air Brakes');
    expect(pickedText([])).toBe('Click to select');
    expect(pickedText(['100710', '226436'])).toBe('100710, 226436');
    expect(pickedText(['100710: Clay\'s Ferry Shop', '226436: US 60 Resurfacing', '300: Other'])).toBe('3 selected');
  });
  it('filters history rows by dates, jobs and recorders', () => {
    const rows = [{ d: '2026-12-09', j: '1', r: 'a@x.com' }, { d: '2026-11-01', j: '2', r: 'b@x.com' }];
    const get = { date: (x) => x.d, job: (x) => x.j, recorder: (x) => x.r };
    expect(filterHistory(rows, { from: '2026-12-04', to: '2026-12-10', jobs: [], recorders: [] }, get)).toHaveLength(1);
    expect(filterHistory(rows, { jobs: ['2'], recorders: [] }, get)).toHaveLength(1);
    expect(filterHistory(rows, { jobs: [], recorders: ['A@X.COM'] }, get)).toHaveLength(1);
  });
});

describe('history date presets (A11)', () => {
  it('adds Last 60/90 days, This Year and All without changing the old ones', () => {
    expect(presetRange('last60', '2026-12-10')).toEqual({ from: '2026-10-12', to: '2026-12-10' });
    expect(presetRange('last90', '2026-12-10')).toEqual({ from: '2026-09-12', to: '2026-12-10' });
    expect(presetRange('thisYear', '2026-12-10')).toEqual({ from: '2026-01-01', to: '2026-12-10' });
    expect(presetRange('all', '2026-12-10')).toEqual({ from: '', to: '' });
    expect(presetRange('last7', '2026-12-10')).toEqual({ from: '2026-12-04', to: '2026-12-10' });
    expect(presetRange('custom', '2026-12-10')).toBeNull();
  });

  it('keeps filters in the URL and reads old ?job= links', () => {
    const shape = { defaultPreset: 'last7', multi: ['types'], single: ['status'] };
    expect(readFilters(new URLSearchParams(''), shape, '2026-12-10')).toEqual({ preset: 'last7', from: '2026-12-04', to: '2026-12-10', jobs: [], recorders: [], types: [], status: '' });
    expect(readFilters(new URLSearchParams('job=226436'), shape, '2026-12-10').jobs).toEqual(['226436']);
    const p = writeFilters({ preset: 'custom', from: '2026-10-01', to: '2026-10-31', jobs: ['1', '2'], recorders: [], types: ['Facility'], status: 'locked' }, shape, new URLSearchParams('view=table&job=9'));
    expect(p.toString()).toBe('view=table&range=custom&from=2026-10-01&to=2026-10-31&jobs=1%2C2&types=Facility&status=locked');
    expect(readFilters(p, shape, '2026-12-10')).toMatchObject({ preset: 'custom', from: '2026-10-01', jobs: ['1', '2'], types: ['Facility'], status: 'locked' });
  });
});
