import { describe, it, expect } from 'vitest';
import {
  ALLEN_SOURCES, ACCESS_TEXT, sourceResult, readSource, readSourceAll, ilsByPhase, ilsByDay, qcByMix, poMatchesJob,
} from './allenData.js';
import { diaryEntries, diaryRows, preview } from './diaryNotes.js';
import { peopleFor, jobsForPerson } from './digest.js';
import { groupPhases, phaseGroupKey, quantityDetails } from './quantities.js';
import { INTEGRATIONS, checkCsv, templateCsv, safeUrl, unitLink, FIELD_LINKS } from './integrations.js';
import { buildNav, mobileLinks, locate } from './nav.js';
import { makeFakeDb } from '../test/fakeDb.js';

describe('Allen read-only sources', () => {
  it('reads public sources through db.schema and field views directly', async () => {
    const db = makeFakeDb({ 'public.mix_designs': [{ id: 1 }], v_plant_tickets: [{ tons: 2 }] });
    const a = await readSource(db, 'mix_designs', (q) => q.select('*'));
    expect(a).toEqual({ rows: [{ id: 1 }], state: 'ok', note: '' });
    expect(db.calls[0].table).toBe('public.mix_designs');
    const b = await readSource(db, 'plant_tickets', (q) => q.select('*'));
    expect(b.state).toBe('ok');
    expect(db.calls[1].table).toBe('v_plant_tickets');
  });

  it('turns a refused query into a blocked access note, never an exception', async () => {
    const db = makeFakeDb({ 'public.plant_weather_daily': new Error('permission denied for table plant_weather_daily') });
    const r = await readSource(db, 'plant_weather', (q) => q.select('*'));
    expect(r).toEqual({ rows: [], state: 'blocked', note: ACCESS_TEXT.blocked });
    expect(sourceResult(ALLEN_SOURCES.mix_designs, { error: { message: 'The schema must be one of the following: field' } }).note)
      .toMatch(/not shared with TACCon yet/);
  });

  it('explains empty results from tables with limited access', () => {
    expect(sourceResult(ALLEN_SOURCES.po_orders, { data: [] })).toEqual({ rows: [], state: 'blocked', note: ACCESS_TEXT.blocked });
    expect(sourceResult(ALLEN_SOURCES.ils_recent, { data: [] })).toEqual({ rows: [], state: 'empty', note: ACCESS_TEXT.allen_staff });
    expect(sourceResult(ALLEN_SOURCES.qc_volumetrics, { data: [] }).note).toBe('No rows for this filter.');
    expect(sourceResult(ALLEN_SOURCES.ils_recent, { data: [{ a: 1 }] }).note).toBe(ACCESS_TEXT.allen_staff);
  });

  it('records the access found in the catalog check', () => {
    expect(ALLEN_SOURCES.po_orders.access).toBe('blocked');
    expect(ALLEN_SOURCES.po_lines.access).toBe('blocked');
    expect(ALLEN_SOURCES.plant_weather.access).toBe('blocked');
    expect(ALLEN_SOURCES.qc_volumetrics.access).toBe('open');
    expect(ALLEN_SOURCES.ils_recent.access).toBe('allen_staff');
  });

  it('pages past the 1000-row limit so tons to date are complete', async () => {
    const all = Array.from({ length: 2300 }, (_, i) => ({ i }));
    const db = makeFakeDb({
      v_plant_tickets: (ops) => { const [, a, b] = ops.find((o) => o[0] === 'range'); return all.slice(a, b + 1); },
    });
    const r = await readSourceAll(db, 'plant_tickets', (q) => q.select('*'));
    expect(r.rows).toHaveLength(2300);
    expect(db.calls).toHaveLength(3);
  });

  it('sums ILS tons by phase and mix and by day', () => {
    const t = [
      { phase_code: '2', mix_code: 'B', tons: 10.5, ticket_date: '2026-12-07' },
      { phase_code: '2', mix_code: 'B', tons: 4.25, ticket_date: '2026-12-08' },
      { phase_code: '10', mix_code: 'A', tons: 3, date_out: '2026-12-08T13:00:00Z' },
    ];
    const p = ilsByPhase(t);
    expect(p.map((x) => [x.phase_code, x.tons, x.tickets, x.first, x.last])).toEqual([
      ['2', 14.75, 2, '2026-12-07', '2026-12-08'], ['10', 3, 1, '2026-12-08', '2026-12-08'],
    ]);
    expect(ilsByDay(t)).toEqual([{ date: '2026-12-08', tons: 7.25, tickets: 2 }, { date: '2026-12-07', tons: 10.5, tickets: 1 }]);
  });

  it('averages QC tests per mix and skips voided tests', () => {
    const r = qcByMix([
      { jmf_number: 'J1', mix_type: 'Surface', air_voids: 4, vma: 15, ac_pct: 5.5, sampled_at: '2026-12-01T10:00:00Z' },
      { jmf_number: 'J1', mix_type: 'Surface', air_voids: 3, vma: 14, ac_pct: 5.7, sampled_at: '2026-12-03T10:00:00Z' },
      { jmf_number: 'J1', air_voids: 9, voided_at: '2026-12-04' },
    ]);
    expect(r).toEqual([{ mix: 'J1', mix_type: 'Surface', tests: 2, air_voids: 3.5, vma: 14.5, ac_pct: 5.6, last: '2026-12-03' }]);
  });

  it('matches POs to a job by job number or KYTC CID', () => {
    expect(poMatchesJob({ project: 'US 60 226436' }, { job_number: '226436' })).toBe(true);
    expect(poMatchesJob({ kytc_cid: '241234' }, { job_number: '1', cid: '241234' })).toBe(true);
    expect(poMatchesJob({ project: 'Other' }, { job_number: '226436' })).toBe(false);
    expect(poMatchesJob({ project: 'x' }, null)).toBe(true);
  });
});

describe('General Diary Notes', () => {
  const cards = [
    { id: 'a', work_date: '2026-12-07', job_number: '2', job_name: 'KY 9', foreman_name: 'Ann Cole', status: 'submitted', diary: 'Rain\n\nPaved 200 tons' },
    { id: 'b', work_date: '2026-12-08', job_number: '1', job_name: 'US 60', foreman_name: 'Tom Reed', status: 'draft', diary: 'Milled lane 1' },
    { id: 'c', work_date: '2026-12-08', job_number: '1', foreman_name: 'Tom Reed', diary: '   ' },
  ];
  it('lists cards with a diary, newest first, with entry counts', () => {
    const r = diaryRows(cards);
    expect(r.map((x) => [x.id, x.entries])).toEqual([['b', 1], ['a', 2]]);
    expect(diaryEntries('one\n\n two \n\n\nthree')).toEqual(['one', 'two', 'three']);
  });
  it('filters by job, foreman, dates, job set and words', () => {
    expect(diaryRows(cards, { job: '2' }).map((x) => x.id)).toEqual(['a']);
    expect(diaryRows(cards, { foreman: 'tom' }).map((x) => x.id)).toEqual(['b']);
    expect(diaryRows(cards, { from: '2026-12-08' }).map((x) => x.id)).toEqual(['b']);
    expect(diaryRows(cards, { search: 'tons' }).map((x) => x.id)).toEqual(['a']);
    expect(diaryRows(cards, { jobs: new Set(['1']) }).map((x) => x.id)).toEqual(['b']);
  });
  it('shortens long previews', () => {
    expect(preview('a '.repeat(200), 20)).toHaveLength(20);
    expect(preview('short')).toBe('short');
  });
});

describe('PM and Superintendent feeds', () => {
  const jobs = [
    { job_number: '1', pm: 'Jane Smith', superintendent: 'Bob Lee' },
    { job_number: '2', pm: 'jane  smith', superintendent: 'Al Fox' },
    { job_number: '3', pm: null, superintendent: 'Bob Lee' },
  ];
  it('lists people per role with job counts', () => {
    expect(peopleFor(jobs, 'pm')).toEqual([{ name: 'Jane Smith', jobs: 2 }]);
    expect(peopleFor(jobs, 'super')).toEqual([{ name: 'Al Fox', jobs: 1 }, { name: 'Bob Lee', jobs: 2 }]);
  });
  it('finds a person\'s jobs ignoring case and spacing', () => {
    expect(jobsForPerson(jobs, 'pm', 'JANE SMITH')).toEqual(['1', '2']);
    expect(jobsForPerson(jobs, 'super', 'Bob Lee')).toEqual(['1', '3']);
    expect(jobsForPerson(jobs, 'pm', '')).toEqual([]);
  });
});

describe('Quantities phase grouping', () => {
  const rows = quantityDetails([
    { code: '201.10', description: 'Base', unit: 'TON', budget_qty: 100, qty_to_date: 40, budget_hours: 50, hours_to_date: 20 },
    { code: '201.20', description: 'Base 2', unit: 'TON', budget_qty: 100, qty_to_date: 60, budget_hours: 50, hours_to_date: 30 },
    { code: '305', description: 'Stripe', unit: 'LF', budget_qty: 1000, qty_to_date: 250, budget_hours: 10, hours_to_date: 5 },
  ]);
  it('makes group keys from prefixes and segments', () => {
    expect(phaseGroupKey('201.10', 2)).toBe('20');
    expect(phaseGroupKey('201.10', 'segment')).toBe('201');
    expect(phaseGroupKey('305-A', 'segment')).toBe('305');
  });
  it('returns null with no grouping', () => {
    expect(groupPhases(rows, 'none')).toBeNull();
  });
  it('groups by prefix and totals quantity within one unit', () => {
    const g = groupPhases(rows, 'prefix', { prefixLen: 'segment' });
    expect(g.map((x) => [x.key, x.count, x.unit, x.budget_qty, x.qty_to_date, x.pct, x.budget_hours, x.hours_to_date, x.hours_pct])).toEqual([
      ['201', 2, 'TON', 200, 100, 50, 100, 50, 50],
      ['305', 1, 'LF', 1000, 250, 25, 10, 5, 50],
    ]);
  });
  it('leaves quantity blank when units are mixed', () => {
    const [g] = groupPhases(rows, 'prefix', { prefixLen: 1 }).filter((x) => x.key === '2');
    expect(g.unit).toBe('TON');
    const mixed = groupPhases([...rows, { code: '22', unit: 'SY', qty_to_date: 5 }], 'prefix', { prefixLen: 1 }).find((x) => x.key === '2');
    expect(mixed.unit).toBe('Mixed');
    expect(mixed.qty_to_date).toBeNull();
    expect(mixed.pct).toBeNull();
  });
  it('groups by unit and by tag, with an Untagged group', () => {
    expect(groupPhases(rows, 'unit').map((x) => x.label)).toEqual(['LF', 'TON']);
    const t = groupPhases(rows, 'tag', { tagsByCode: { '201.10': ['Paving'], '201.20': ['Paving', 'Extra'] } });
    expect(t.map((x) => [x.label, x.codes])).toEqual([['Extra', ['201.20']], ['Paving', ['201.10', '201.20']], ['Untagged', ['305']]]);
  });
});

describe('Integrations hub', () => {
  it('lists every system on the whiteboard with endpoint and credential notes', () => {
    const keys = INTEGRATIONS.map((i) => i.key);
    for (const k of ['vista_jcjm', 'vista_jc_contract', 'vista_pr_craft', 'vista_hr_skills', 'vista_push', 'dynamics', 'buildwitt', 'minds', 'telematics', 'motive']) {
      expect(keys).toContain(k);
    }
    for (const i of INTEGRATIONS) {
      expect(i.endpoint.length).toBeGreaterThan(10);
      expect(i.credentials.length).toBeGreaterThan(5);
    }
  });
  it('checks CSV headers without storing anything', () => {
    const spec = { required: ['job_number', 'code'], optional: ['unit'] };
    expect(checkCsv(spec, ['Job Number', 'Code', 'Notes'], [{ 'Job Number': '1', Code: '100' }, { 'Job Number': '1', Code: '' }]))
      .toEqual({ ok: true, rows: 2, missing: [], extra: ['Notes'], blankRequired: 1 });
    expect(checkCsv(spec, ['code'], [{ code: '1' }])).toMatchObject({ ok: false, missing: ['job_number'] });
    expect(checkCsv(spec, ['job_number', 'code'], [])).toMatchObject({ ok: false, rows: 0 });
    expect(checkCsv(null, [], []).ok).toBe(false);
    expect(templateCsv(spec)).toBe('job_number,code,unit\r\n');
  });
  it('only opens http(s) links and fills in the unit number', () => {
    expect(safeUrl('javascript:alert(1)')).toBe('');
    expect(safeUrl(' https://moves.example/x ')).toBe('https://moves.example/x');
    expect(unitLink('https://moves.example/u/{unit}', 'EX 12')).toBe('https://moves.example/u/EX%2012');
    expect(unitLink('https://moves.example/', 'EX')).toBe('https://moves.example/');
    expect(FIELD_LINKS.map((l) => l.name)).toEqual(['Quick Find Equipment Moves', 'Plans & Specs', 'BuildWitt', 'Motive', 'Comdata Fueling', 'Pre-Trip Inspections']);
  });
});

describe('Navigation for the new pages', () => {
  it('puts the live data pages under Tools for everyone and keeps the phone strip flat', () => {
    const tree = buildNav({});
    const links = mobileLinks(tree);
    expect(links.find((l) => l.key === 'live')).toMatchObject({ label: 'Live Allen Data', to: '/live/ils' });
    expect(links.find((l) => l.key === 'field-links').to).toBe('/field-links');
    expect(locate(tree, '/live/qc', '?job=1').trail).toEqual(['Tools', 'Live Allen Data', 'Live QC Data']);
    expect(locate(buildNav({ isOffice: true, isAdmin: true }), '/setup/integrations').trail).toEqual(['Setup', 'Integrations']);
  });
});
