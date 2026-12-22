// Crew Schedule, QC-Hub lot summary and the Fleet / Motive roster: helpers, sources, nav and tiles.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  QC_HUB_URL, MOTIVE_NOT_LIVE, MATCH_TEXT, matchText, scheduleWeek, scheduleEntries, entriesForJob, groupSchedule, foremanKeyOf,
  qcLotSummary, fleetRoster, filterRoster, rosterCounts, motiveLink,
} from '../allenLinks.js';
import { ALLEN_SOURCES } from '../allenData.js';
import { buildNav, locate, mobileLinks } from '../nav.js';
import { PLANNING_TILES, workPlanSections } from '../fieldApp.js';

const SCHED = [
  { crew_schedule_id: 1, work_date: '2026-12-15', foreman_name: 'Zane Moss', foreman_key: 'ZANE MOSS', superintendent_code: 'GD', line_no: 2, crew_job_text: 'GDK', ord: 1, job_number: '226436', job_name: 'US 60', match_state: 'confirmed' },
  { crew_schedule_id: 1, work_date: '2026-12-15', foreman_name: 'Zane Moss', foreman_key: 'ZANE MOSS', superintendent_code: 'GD', line_no: 2, crew_job_text: 'Sanctuary', ord: 2, job_number: null, job_name: null, match_state: 'no_match' },
  { crew_schedule_id: 2, work_date: '2026-12-14', foreman_name: 'Jason Ward', foreman_key: 'JASON WARD', superintendent_code: 'RB', line_no: 1, crew_job_text: 'PTO', ord: 1, job_number: null, match_state: 'not_a_job' },
  { crew_schedule_id: 3, work_date: '2026-12-15', foreman_name: 'Jason Ward', foreman_key: 'JASON WARD', superintendent_code: 'RB', line_no: 1, crew_job_text: 'Allenco', ord: 1, job_number: '100800', job_name: 'Allenco Trucking', match_state: 'suggested' },
  { crew_schedule_id: 4, work_date: '2026-12-15', foreman_name: 'Al Brown', foreman_key: 'AL BROWN', superintendent_code: 'GD', line_no: 3, crew_job_text: 'US 60', ord: 1, job_number: '226436', job_name: 'US 60', match_state: 'confirmed' },
];

describe('crew schedule helpers', () => {
  it('scheduleWeek gives the seven days of the week that holds the date', () => {
    expect(scheduleWeek('2026-12-17', 1)).toEqual({ from: '2026-12-14', to: '2026-12-20' });
    expect(scheduleWeek('2026-12-17', 0)).toEqual({ from: '2026-12-13', to: '2026-12-19' });
  });

  it('scheduleEntries joins the "/" parts of one schedule line in order', () => {
    const e = scheduleEntries([SCHED[1], SCHED[0]]);
    expect(e).toHaveLength(1);
    expect(e[0].crew_text).toBe('GDK / Sanctuary');
    expect(e[0].parts.map((p) => [p.job_number, p.match_state])).toEqual([['226436', 'confirmed'], [null, 'no_match']]);
  });

  it('entriesForJob keeps lines with any part matched to the job', () => {
    const e = scheduleEntries(SCHED);
    expect(entriesForJob(e, '226436').map((x) => x.id)).toEqual([1, 4]);
    expect(entriesForJob(e, '')).toHaveLength(4);
    expect(entriesForJob(e, '999999')).toEqual([]);
  });

  it('groupSchedule orders days oldest first and puts the signed-in foreman first', () => {
    const days = groupSchedule(scheduleEntries(SCHED), { myKey: 'Jason Ward' });
    expect(days.map((d) => d.date)).toEqual(['2026-12-14', '2026-12-15']);
    expect(days[1].foremen.map((f) => [f.foreman_name, f.mine])).toEqual([['Jason Ward', true], ['Al Brown', false], ['Zane Moss', false]]);
    const anon = groupSchedule(scheduleEntries(SCHED));
    expect(anon[1].foremen.map((f) => f.foreman_name)).toEqual(['Al Brown', 'Jason Ward', 'Zane Moss']);
  });

  it('match states read as plain words', () => {
    expect(Object.keys(MATCH_TEXT)).toEqual(['confirmed', 'suggested', 'choose', 'no_match', 'not_a_job']);
    expect(matchText('confirmed')).toBe('Matched');
    expect(matchText('not_a_job')).toBe('Not a job');
    expect(matchText(undefined)).toBe('No match');
    expect(foremanKeyOf('  Jason Ward ')).toBe('JASON WARD');
  });
});

describe('QC lot summary', () => {
  const rows = [
    { id: 1, jmf_number: 'J-77', mix_type: 'Surface', lot_number: 1, sublot_number: 1, air_voids: 4, vma: 15, ac_pct: 5.5, is_process_control: false, sampled_at: '2026-12-01T10:00:00Z' },
    { id: 2, jmf_number: 'J-77', mix_type: 'Surface', lot_number: 1, sublot_number: 2, air_voids: 4.4, vma: 15.4, ac_pct: 5.7, is_process_control: true, sampled_at: '2026-12-03T10:00:00Z' },
    { id: 3, jmf_number: 'J-77', mix_type: 'Surface', lot_number: 2, sublot_number: 1, air_voids: 3.9, vma: null, ac_pct: 5.6, is_process_control: false, sampled_at: '2026-12-05T10:00:00Z' },
    { id: 4, jmf_number: 'J-10', mix_type: 'Base', lot_number: null, sublot_number: null, air_voids: 5, vma: 14, ac_pct: 4.8, is_process_control: true, sampled_at: '2026-12-02T10:00:00Z' },
    { id: 5, jmf_number: 'J-77', lot_number: 1, sublot_number: 3, air_voids: 9, voided_at: '2026-12-04T00:00:00Z' },
  ];
  it('groups by JMF and lot with averages, sublots and acceptance vs process control', () => {
    const s = qcLotSummary(rows);
    expect(s.map((l) => [l.jmf_number, l.lot_label])).toEqual([['J-10', 'No lot'], ['J-77', 'Lot 1'], ['J-77', 'Lot 2']]);
    const lot1 = s[1];
    expect(lot1).toMatchObject({ tests: 2, sublots: 2, air_voids: 4.2, vma: 15.2, ac_pct: 5.6, acceptance: 1, process_control: 1, last: '2026-12-03' });
    expect(s[2].vma).toBeNull();
  });
  it('leaves voided tests out and returns nothing for no rows', () => {
    expect(qcLotSummary(rows).reduce((n, l) => n + l.tests, 0)).toBe(4);
    expect(qcLotSummary([])).toEqual([]);
  });
  it('QC-Hub link is the Allen QC entry app over https', () => {
    expect(QC_HUB_URL).toBe('https://allen-qc-entry.netlify.app/');
  });
});

describe('fleet roster (Motive ids, no live locations)', () => {
  const vehicles = [
    { id: 'v2', number: '1012', make: 'Mack', model: 'Granite', model_year: '2020', division: 'Trucking', motive_vehicle_id: 55, active: true },
    { id: 'v1', number: '412', make: 'Ford', model: 'F-250', model_year: '2019', division: 'Paving', motive_vehicle_id: null, active: false },
    { id: 'v3', number: '77', make: 'Kenworth', motive_vehicle_id: 9, active: true },
  ];
  const equipment = [{ equipment_no: '412', description: 'Service truck', category: 'LT' }, { equipment_no: '1012 ', description: 'Dump', category: 'DT' }];
  it('joins tw_vehicles to TACCon equipment on unit number, sorted by unit', () => {
    const r = fleetRoster(vehicles, equipment);
    expect(r.map((x) => x.unit)).toEqual(['77', '412', '1012']);
    expect(r[1]).toMatchObject({ description: 'Service truck', category: 'LT', motive: false, active: false, in_taccon: true });
    expect(r[2]).toMatchObject({ description: 'Dump', category: 'DT', motive: true, in_taccon: true });
    expect(r[0]).toMatchObject({ description: '', in_taccon: false, motive: true });
  });
  it('counts and search', () => {
    const r = fleetRoster(vehicles, equipment);
    expect(rosterCounts(r)).toEqual({ units: 3, motive: 2, inTaccon: 2, active: 2 });
    expect(filterRoster(r, 'mack').map((x) => x.unit)).toEqual(['1012']);
    expect(filterRoster(r, '  ')).toHaveLength(3);
  });
  it('the Motive Field Link is used only when it is an http(s) address', () => {
    expect(motiveLink({ motive: 'https://app.gomotive.com/' })).toBe('https://app.gomotive.com/');
    expect(motiveLink({ motive: 'javascript:alert(1)' })).toBe('');
    expect(motiveLink(null)).toBe('');
  });
  it('says plainly that live locations are not connected', () => {
    expect(MOTIVE_NOT_LIVE).toMatch(/not connected yet/);
  });
});

describe('sources, nav and Planning tiles', () => {
  it('new sources are read-only TACCon views open to every member', () => {
    expect(ALLEN_SOURCES.crew_schedule_jobs).toMatchObject({ schema: 'field', table: 'v_crew_schedule_jobs', access: 'open', jobCol: 'job_number' });
    expect(ALLEN_SOURCES.crew_schedule).toMatchObject({ schema: 'field', table: 'v_crew_schedule', access: 'open' });
    expect(ALLEN_SOURCES.equipment).toMatchObject({ schema: 'field', table: 'equipment', access: 'open' });
    expect(ALLEN_SOURCES.tw_vehicles).toMatchObject({ schema: 'public', access: 'open' });
  });

  it('Live Allen Data lists Crew Schedule and Fleet / Motive for everyone', () => {
    for (const who of [{}, { isOffice: true }, { isOffice: true, isAdmin: true }]) {
      const tree = buildNav(who);
      expect(locate(tree, '/live/schedule').trail).toEqual(['Tools', 'Live Allen Data', 'Crew Schedule']);
      expect(locate(tree, '/live/motive', '?job=1').trail).toEqual(['Tools', 'Live Allen Data', 'Fleet / Motive']);
      expect(locate(tree, '/live/schedule').activeKey).toBe('live-schedule');
      expect(mobileLinks(tree).find((l) => l.key === 'live').to).toBe('/live/ils');
    }
  });

  it('Planning holds Crew Schedule, QC Tests, Fleet, Bid Items and References, all inside /field', () => {
    expect(PLANNING_TILES.slice(3).map((t) => [t.label, t.to])).toEqual([['Crew Schedule', '/field/schedule'], ['QC Tests', '/field/qc'], ['Fleet', '/field/fleet'],
      ['Bid Items & Specs', '/field/bid-items'], ['Field References', '/field/references']]);
    for (const s of workPlanSections({ isOffice: true })) for (const t of s.tiles) expect(t.to).toMatch(/^\/field\//);
    expect(workPlanSections({}).find((s) => s.key === 'planning').tiles).toHaveLength(8);
  });

  it('no Motive function, env var or schema object was added', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/lib/allenLinks.js'), 'utf8');
    expect(src).not.toMatch(/MOTIVE_API_KEY|netlify\/functions|vehicle_locations|X-Api-Key/);
  });
});

describe('device-strict routing is unchanged for the new screens', async () => {
  const { deviceRedirect } = await import('../deviceMode.js');
  it('desktop keeps /live/schedule, /live/qc and /live/motive; field devices go to /field', () => {
    for (const p of ['/live/schedule', '/live/qc', '/live/motive']) {
      expect(deviceRedirect(p, '', false), p).toBeNull();
      expect(deviceRedirect(p, '', true), p).toBe('/field');
    }
  });
  it('field devices keep /field/schedule, /field/qc and /field/fleet; desktop goes to /', () => {
    for (const p of ['/field/schedule', '/field/qc', '/field/fleet']) {
      expect(deviceRedirect(p, '', true), p).toBeNull();
      expect(deviceRedirect(p, '', false), p).toBe('/');
    }
  });
});
