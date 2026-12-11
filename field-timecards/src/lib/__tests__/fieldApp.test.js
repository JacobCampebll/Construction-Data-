import { describe, it, expect } from 'vitest';
import {
  badgeParts, badgeLabel, refreshedText, nearestLocation, appendLocation, placeText, fieldRange, diaryTagList, DEFAULT_DIARY_TAGS,
  workPlanSections, seesManagerRow, addItemOptions, filterItems, addItemRow, FIELD_BRIDGES,
} from '../fieldApp.js';

describe('badgeParts (A5)', () => {
  it('today', () => {
    expect(badgeParts('2026-12-10', '2026-12-10')).toEqual({ month: 'December', day: 10, word: 'TODAY', isToday: true });
  });
  it('a past day shows its weekday', () => {
    expect(badgeParts('2026-12-05', '2026-12-10')).toMatchObject({ month: 'December', day: 5, word: 'Saturday', isToday: false });
    expect(badgeParts('2026-12-08', '2026-12-10').word).toBe('Tuesday');
  });
  it('yesterday', () => {
    expect(badgeParts('2026-12-09', '2026-12-10').word).toBe('YESTERDAY');
  });
  it('labels for screen readers', () => {
    expect(badgeLabel('2026-12-10', '2026-12-10')).toBe('December 10, today. Change date');
    expect(badgeLabel('2026-12-05', '2026-12-10')).toBe('December 5, Saturday. Change date');
  });
});

describe('refreshedText (A8)', () => {
  const now = Date.parse('2026-12-10T15:00:00Z');
  it('buckets seconds, minutes, hours and days', () => {
    expect(refreshedText(now - 5000, now)).toBe('Refreshed just now');
    expect(refreshedText(now - 59000, now)).toBe('Refreshed just now');
    expect(refreshedText(now - 60000, now)).toBe('Refreshed 1 min ago');
    expect(refreshedText(now - 5 * 60000, now)).toBe('Refreshed 5 min ago');
    expect(refreshedText(now - 3600000, now)).toBe('Refreshed 1 hour ago');
    expect(refreshedText(now - 3 * 3600000, now)).toBe('Refreshed 3 hours ago');
    expect(refreshedText(now - 150 * 86400000, now)).toBe('Refreshed 150 days ago');
    expect(refreshedText(0, now)).toBe('Not refreshed yet');
  });
});

describe('location helpers (B7)', () => {
  const rows = [
    { name: 'Far end', latitude: 38.5, longitude: -84.0 },
    { name: 'US 60 east', latitude: 38.1, longitude: -84.5 },
    { name: 'No point' },
  ];
  it('nearestLocation picks the closer row', () => {
    expect(nearestLocation(38.11, -84.49, rows).name).toBe('US 60 east');
    expect(nearestLocation(38.49, -84.01, rows).name).toBe('Far end');
    expect(nearestLocation(38, -84, [])).toBeNull();
  });
  it('appendLocation keeps the 200 limit', () => {
    expect(appendLocation('Dry, sunny', 'near US 60 east')).toBe('Dry, sunny · near US 60 east');
    expect(appendLocation('', 'near X')).toBe('near X');
    expect(appendLocation('a'.repeat(198), 'near X')).toHaveLength(200);
  });
  it('placeText falls back to coordinates', () => {
    expect(placeText(38.123456, -84.5, null)).toBe('38.12346, -84.50000');
    expect(placeText(1, 2, { name: 'Gate' })).toBe('near Gate');
  });
});

describe('fieldRange', () => {
  it('today, this week (Monday start) and last 30 days', () => {
    expect(fieldRange('today', '2026-12-10')).toEqual({ from: '2026-12-10', to: '2026-12-10' });
    expect(fieldRange('week', '2026-12-10', 1)).toEqual({ from: '2026-12-07', to: '2026-12-10' });
    expect(fieldRange('30', '2026-12-10')).toEqual({ from: '2026-11-11', to: '2026-12-10' });
  });
});

describe('diary tags (B8, FB-DIARYTAGS)', () => {
  it('uses the setting, else the defaults', () => {
    expect(diaryTagList({})).toEqual(DEFAULT_DIARY_TAGS);
    expect(diaryTagList({ diary_tags: ['Paving', 'Milling'] })).toEqual(['Paving', 'Milling']);
  });
});

describe('workPlanSections (A6, A7, A14)', () => {
  it('manager row only for office, PM and superintendent', () => {
    expect(seesManagerRow({ isOffice: true })).toBe(true);
    expect(seesManagerRow({ caps: ['pm'] })).toBe(true);
    expect(seesManagerRow({ caps: ['superintendent'] })).toBe(true);
    expect(seesManagerRow({ caps: ['safety'] })).toBe(false);
    expect(workPlanSections({}).map((s) => s.key)).toEqual(['field', 'safety', 'planning']);
    expect(workPlanSections({ isOffice: true }).map((s) => s.key)).toEqual(['manager', 'field', 'safety', 'planning']);
  });
  it('every bridged tool points at an existing page', () => {
    for (const b of Object.values(FIELD_BRIDGES)) expect(b.to).toMatch(/^\/(reports|cards|digest|change-orders|safety)/);
  });
});

describe('Add Items (B11, FB-JOBMAT)', () => {
  const data = {
    jobMats: [
      { item: 'Surface 9.5A', unit: 'TON', vendor: 'Allen Plant', work_date: '2026-12-01' },
      { item: 'Surface 9.5A', unit: 'TON', vendor: 'Allen Plant', work_date: '2026-12-08' },
      { item: 'Tack', unit: 'GAL', vendor: 'Asphalt Co', work_date: '2026-12-03' },
    ],
    jobSubs: [{ subcontractor: 'Striping LLC', unit: 'LF', work_date: '2026-12-09' }],
    library: [{ id: 'm1', description: 'Base 1.5', unit: 'TON', cost_type: 'material', default_vendor_id: 'v1' }],
    vendors: [{ id: 'v1', name: 'Allen Plant' }, { id: 'v2', name: 'Crane Rental' }],
  };
  it('job source: one row per name, latest use kept', () => {
    const job = addItemOptions('job', data);
    expect(job.map((i) => i.name).sort()).toEqual(['Striping LLC', 'Surface 9.5A', 'Tack']);
    expect(job.find((i) => i.name === 'Surface 9.5A').lastUsed).toBe('2026-12-08');
  });
  it('library and vendors', () => {
    expect(addItemOptions('library', data)[0]).toMatchObject({ type: 'material', name: 'Base 1.5', vendor: 'Allen Plant', material_id: 'm1', vendor_id: 'v1' });
    expect(addItemOptions('vendors', data).map((i) => i.type)).toEqual(['sub', 'sub']);
  });
  it('filters by type and search; sorts', () => {
    const job = addItemOptions('job', data);
    expect(filterItems(job, { type: 'sub' }).map((i) => i.name)).toEqual(['Striping LLC']);
    expect(filterItems(job, { type: 'materials', q: 'tack' }).map((i) => i.name)).toEqual(['Tack']);
    expect(filterItems(job, { sort: 'recent' }).map((i) => i.name)).toEqual(['Striping LLC', 'Surface 9.5A', 'Tack']);
  });
  it('builds card_material and card_sub rows', () => {
    const [mat] = addItemOptions('library', data);
    expect(addItemRow(mat, { quantity: '12.5', loads: '3', ticket_number: 'T1' }, 'c1', 2)).toEqual({
      table: 'card_material',
      row: { card_id: 'c1', item: 'Base 1.5', material_id: 'm1', cost_type: 'material', vendor_id: 'v1', vendor_name: 'Allen Plant', quantity: 12.5, unit: 'TON', card_cost_code_id: null, loads: 3, ticket_number: 'T1', sort: 2 },
    });
    const sub = addItemOptions('vendors', data)[1];
    expect(addItemRow(sub, { quantity: '' }, 'c1')).toEqual({ table: 'card_sub', row: { card_id: 'c1', sub_name: 'Crane Rental', vendor_id: 'v2', quantity: null, unit: null, card_cost_code_id: null, sort: 0 } });
  });
});
