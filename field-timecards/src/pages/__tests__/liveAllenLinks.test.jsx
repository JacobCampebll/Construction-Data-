// Live Allen Data: Crew Schedule, QC lot summary + QC-Hub link, Fleet / Motive roster (all read only).
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const data = {
  v_crew_schedule_jobs: [
    { crew_schedule_id: 1, work_date: '2026-12-15', foreman_name: 'Zane Moss', foreman_key: 'ZANE MOSS', superintendent_code: 'GD', line_no: 1, crew_job_text: 'GDK', ord: 1, job_number: '226436', job_name: 'US 60 Resurfacing', match_state: 'confirmed' },
    { crew_schedule_id: 1, work_date: '2026-12-15', foreman_name: 'Zane Moss', foreman_key: 'ZANE MOSS', superintendent_code: 'GD', line_no: 1, crew_job_text: 'Sanctuary', ord: 2, job_number: null, job_name: null, match_state: 'no_match' },
    { crew_schedule_id: 2, work_date: '2026-12-14', foreman_name: 'Tom Reed', foreman_key: 'TOM REED', superintendent_code: 'RB', line_no: 1, crew_job_text: 'PTO', ord: 1, job_number: null, job_name: null, match_state: 'not_a_job' },
  ],
  v_crew_schedule: [{ report_date: '2026-12-14' }],
  'public.v_volumetric_summary': [
    { id: 9, sampled_at: '2026-12-08T15:00:00Z', jmf_number: 'J-77', mix_type: 'Surface', lot_number: 1, sublot_number: 1, air_voids: 4, vma: 15, ac_pct: 5.5, location: 'Lexington', is_process_control: false },
    { id: 10, sampled_at: '2026-12-09T15:00:00Z', jmf_number: 'J-77', mix_type: 'Surface', lot_number: 1, sublot_number: 2, air_voids: 4.4, vma: 15.4, ac_pct: 5.7, location: 'Lexington', is_process_control: true },
  ],
  'public.mix_designs': [], 'public.cores': [], 'public.v_qc_tests_daily': [],
  'public.tw_vehicles': [
    { id: 'v1', number: '412', make: 'Ford', model: 'F-250', model_year: '2019', division: 'Paving', motive_vehicle_id: 55, active: true },
    { id: 'v2', number: '999', make: 'Mack', model: 'Granite', model_year: '2020', division: 'Trucking', motive_vehicle_id: null, active: true },
  ],
  equipment: [{ equipment_no: '412', description: 'Service truck', category: 'LT' }],
  setting: [],
};

const fake = { db: null };
vi.mock('../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../test/fakeDb.js');
  fake.db = makeFakeDb(data);
  return { db: fake.db, must: ({ data: d, error }) => { if (error) throw error; return d; }, friendly: (e) => String(e?.message || e), configured: true, rpc: async () => null };
});
vi.mock('../../lib/session.jsx', () => ({ useSession: () => ({ weekStart: 1, isOffice: false, isAdmin: false, profile: { email: 'f@x.com', display_name: 'Tom Reed' }, reload() {} }) }));
vi.mock('../../lib/dates.js', async (orig) => ({ ...(await orig()), today: () => '2026-12-16' }));

const { default: LiveData } = await import('../LiveData.jsx');

const show = (path) => render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/live/:tab?" element={<LiveData />} /></Routes></MemoryRouter>);
const callsTo = (t) => fake.db.calls.filter((c) => c.table === t);
const noWrites = () => {
  for (const c of fake.db.calls) expect(c.ops.some((o) => ['update', 'insert', 'upsert', 'delete'].includes(o[0])), c.table).toBe(false);
};
const BANNED = [/\bAI\b/, /ask anything/i, /assistant/i, /artificial intelligence/i, /✦|✨|🤖/];

beforeEach(() => { fake.db.calls.length = 0; data.setting = []; });

describe('Crew Schedule tab (/live/schedule)', () => {
  it('reads this week from the crew schedule view, grouped by day then foreman, with match tags', async () => {
    show('/live/schedule');
    const block = await screen.findByRole('region', { name: /^Crew schedule · Mon 12\/14\/2026 to Sun 12\/20\/2026$/ });
    await within(block).findByText('GDK / Sanctuary');
    expect(within(block).getByText('Schedule loaded Mon 12/14/2026')).toBeTruthy();
    const days = within(block).getAllByRole('region');
    expect(days.map((d) => d.getAttribute('aria-label'))).toEqual(['Mon 12/14/2026', 'Tue 12/15/2026']);
    expect(within(days[1]).getByText('226436')).toBeTruthy();
    expect(within(days[1]).getByText('Matched')).toBeTruthy();
    expect(within(days[1]).getByText('No match')).toBeTruthy();
    expect(within(days[0]).getByText('Not a job')).toBeTruthy();
    const q = callsTo('v_crew_schedule_jobs')[0];
    expect(q.ops).toContainEqual(['gte', 'work_date', '2026-12-14']);
    expect(q.ops).toContainEqual(['lte', 'work_date', '2026-12-20']);
    noWrites();
    expect(callsTo('crew_job_link')).toHaveLength(0);
  });

  it('filters by the picked job and moves by week', async () => {
    show('/live/schedule?job=226436&week=2026-12-24');
    const block = await screen.findByRole('region', { name: /Mon 12\/21\/2026 to Sun 12\/27\/2026 · 226436$/ });
    await within(block).findByText('GDK / Sanctuary');
    expect(within(block).queryByText('PTO')).toBeNull();
    expect(screen.getByRole('button', { name: 'Previous week' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next week' })).toBeTruthy();
  });

  it('says so when no crews are scheduled on the job', async () => {
    show('/live/schedule?job=555555');
    expect((await screen.findByRole('note')).textContent).toBe('No crews scheduled on this job this week.');
  });
});

describe('Live QC Data: lot summary and QC-Hub', () => {
  it('shows a lot summary for the job and an Open QC-Hub link in a new tab', async () => {
    show('/live/qc?job=226436');
    const tests = await screen.findByRole('region', { name: 'QC tests · 226436' });
    expect(within(tests).getByText('Lot summary')).toBeTruthy();
    await within(tests).findAllByText('Lot 1');
    const hub = screen.getByRole('link', { name: 'Open QC-Hub' });
    expect(hub.getAttribute('href')).toBe('https://allen-qc-entry.netlify.app/');
    expect(hub.getAttribute('target')).toBe('_blank');
    expect(hub.getAttribute('rel')).toBe('noopener noreferrer');
    noWrites();
  });

  it('says "No QC tests for this job" rather than guessing', async () => {
    const keep = data['public.v_volumetric_summary'];
    data['public.v_volumetric_summary'] = [];
    try {
      show('/live/qc?job=100100');
      const block = await screen.findByRole('region', { name: 'QC tests · 100100' });
      expect((await within(block).findByRole('note')).textContent).toBe('No QC tests for this job.');
    } finally { data['public.v_volumetric_summary'] = keep; }
  });
});

describe('Fleet / Motive tab (/live/motive)', () => {
  it('lists the fleet roster joined to TACCon equipment, marked roster only', async () => {
    show('/live/motive');
    expect(screen.getByRole('note').textContent).toMatch(/Roster only, not live GPS\..*Live locations from Motive are not connected yet/);
    const block = await screen.findByRole('region', { name: 'Fleet roster' });
    await within(block).findByText('Service truck');
    expect(within(block).getByText('With a Motive ID')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Open Motive' })).toBeNull();
    expect(callsTo('public.tw_vehicles')).toHaveLength(1);
    expect(callsTo('equipment')).toHaveLength(1);
    noWrites();
  });

  it('adds the Motive Field Link when one is set', async () => {
    data.setting = [{ key: 'field_links', value: { motive: 'https://app.gomotive.com/' } }];
    show('/live/motive');
    const a = await screen.findByRole('link', { name: 'Open Motive' });
    expect(a.getAttribute('href')).toBe('https://app.gomotive.com/');
    expect(a.getAttribute('rel')).toBe('noopener noreferrer');
  });
});

describe('guards on the new desktop tabs (Section F)', () => {
  for (const tab of ['schedule', 'qc', 'motive']) {
    it(`${tab}: no database names and no assistant wording`, async () => {
      const { container } = show(`/live/${tab}?job=226436`);
      await waitFor(() => expect(container.querySelector('.hj-spinner')).toBeNull());
      const text = container.textContent;
      expect(text).not.toMatch(/public\.|ils_app|qt_|\bv_[a-z_]+|tw_vehicles|match_state/);
      for (const re of BANNED) expect(re.test(text), `${tab} ${re}`).toBe(false);
    });
  }

  it('the new sources use the Allen palette only and name no assistant features', () => {
    for (const f of ['src/lib/allenLinks.js', 'src/pages/LiveData.jsx']) {
      const src = readFileSync(resolve(process.cwd(), f), 'utf8');
      expect(/#[0-9a-fA-F]{3,8}\b/.test(src), `${f} has a hard-coded color`).toBe(false);
      expect(/\b(blue|navy|teal|purple)\b/i.test(src), `${f} names an off-brand color`).toBe(false);
      for (const re of [/\bAI\b/, /ask anything/i, /assistant/i, /artificial intelligence/i, /✦|✨|🤖/]) expect(re.test(src), `${f} ${re}`).toBe(false);
    }
    const css = readFileSync(resolve(process.cwd(), 'src/pages/tools.css'), 'utf8');
    const block = css.slice(css.indexOf('Live Allen Data: Crew Schedule'));
    expect(block.length).toBeGreaterThan(50);
    expect((block.match(/#[0-9a-fA-F]{3,8}\b/g) || []).every((h) => h.toLowerCase() === '#fff')).toBe(true);
    expect(block).toMatch(/var\(--primary\)/);
    expect(block).toMatch(/var\(--accent\)/);
  });
});
