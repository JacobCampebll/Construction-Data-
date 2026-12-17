// Field App: Crew Schedule, QC Tests and Fleet — read-only Allen data on native /field screens.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';

const state = vi.hoisted(() => ({ tables: {}, session: null, db: null }));
vi.mock('../../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../../test/fakeDb.js');
  state.db = makeFakeDb(state.tables);
  return { db: state.db, must: ({ data, error }) => { if (error) throw error; return data; }, friendly: (e) => String(e?.message || e), rpc: async () => null, configured: true };
});
vi.mock('../../../lib/session.jsx', () => ({ useSession: () => state.session, SessionProvider: ({ children }) => children }));

const kit = await import('./kit.jsx');
const { default: FieldApp } = await import('../FieldApp.jsx');
const { scheduleWeek } = await import('../../../lib/allenLinks.js');

const week = scheduleWeek(kit.today(), 1);
const d1 = week.from;
const d2 = kit.addDays(week.from, 1);
const SCHED = [
  { crew_schedule_id: 1, work_date: d2, foreman_name: 'Al Brown', foreman_key: 'AL BROWN', superintendent_code: 'GD', line_no: 1, crew_job_text: 'US 60', ord: 1, job_number: '226436', job_name: 'US 60 Resurfacing', match_state: 'confirmed' },
  { crew_schedule_id: 2, work_date: d2, foreman_name: 'Jason Ward', foreman_key: 'JASON WARD', superintendent_code: 'RB', line_no: 2, crew_job_text: 'Allenco', ord: 1, job_number: '100800', job_name: 'Allenco Trucking', match_state: 'suggested' },
  { crew_schedule_id: 3, work_date: d1, foreman_name: 'Jason Ward', foreman_key: 'JASON WARD', superintendent_code: 'RB', line_no: 1, crew_job_text: 'OFF', ord: 1, job_number: null, job_name: null, match_state: 'not_a_job' },
];
const QC = [
  { id: 1, jmf_number: 'J-77', mix_type: 'Surface', lot_number: 3, sublot_number: 1, air_voids: 4, vma: 15, ac_pct: 5.5, is_process_control: false, sampled_at: '2026-12-08T15:00:00Z', location: 'Lexington' },
  { id: 2, jmf_number: 'J-77', mix_type: 'Surface', lot_number: 3, sublot_number: 2, air_voids: 4.4, vma: 15.4, ac_pct: 5.7, is_process_control: true, sampled_at: '2026-12-09T15:00:00Z', location: 'Lexington' },
];
const VEH = [
  { id: 'v1', number: '412', make: 'Ford', model: 'F-250', model_year: '2019', division: 'Paving', motive_vehicle_id: 55, active: true },
  { id: 'v2', number: '999', make: 'Mack', model: 'Granite', model_year: '2020', division: 'Trucking', motive_vehicle_id: null, active: true },
];

const ROUTES = ['/field/schedule', '/field/qc', '/field/fleet'];
const BANNED = [/\bAI\b/, /ask anything/i, /assistant/i, /HCSS AI/i, /artificial intelligence/i, /✦|✨|🤖/];
const settle = async () => { await waitFor(() => expect(document.querySelector('.fa-page')).toBeTruthy()); await waitFor(() => expect(document.body.textContent).not.toMatch(/Loading…/)); };
const noWrites = () => {
  for (const c of state.db.calls) expect(c.ops.some((o) => ['update', 'insert', 'upsert', 'delete'].includes(o[0])), c.table).toBe(false);
};

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  state.db.calls.length = 0;
  kit.resetTables(state, [kit.card()]);
  Object.assign(state.tables, {
    v_crew_schedule_jobs: SCHED, v_crew_schedule: [{ report_date: d1 }],
    'public.v_volumetric_summary': QC, 'public.tw_vehicles': VEH,
    equipment: [{ equipment_no: '412', description: 'Service truck', category: 'LT' }],
  });
  state.session = kit.session(kit.ME);
  kit.pickJob();
});

describe('/field/schedule', () => {
  it('opens from the Planning tile with < Home and the job scope', async () => {
    await kit.renderField('/field', FieldApp);
    fireEvent.click(within(await screen.findByRole('region', { name: 'Planning' })).getByRole('link', { name: 'Crew Schedule' }));
    expect(await screen.findByRole('heading', { name: 'Crew Schedule' })).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toBe('/field/schedule');
    expect(screen.getByRole('link', { name: /Home/ }).getAttribute('href')).toBe('/field');
  });

  it('this job: only lines matched to the Field job, by day', async () => {
    await kit.renderField('/field/schedule', FieldApp);
    await settle();
    expect(screen.getByTestId('job-context').textContent).toBe('Job 100800');
    expect(screen.getByText('Allenco Trucking', { exact: false })).toBeTruthy();
    expect(screen.queryByText('Al Brown')).toBeNull();
    expect(screen.getByText('Suggested')).toBeTruthy();
    expect(document.body.textContent).toMatch(/Schedule loaded/);
    const q = state.db.calls.find((c) => c.table === 'v_crew_schedule_jobs');
    expect(q.ops).toContainEqual(['gte', 'work_date', week.from]);
    expect(q.ops).toContainEqual(['lte', 'work_date', week.to]);
    noWrites();
  });

  it('all jobs: every foreman by day, the signed-in foreman first', async () => {
    await kit.renderField('/field/schedule', FieldApp);
    await settle();
    fireEvent.click(screen.getByRole('tab', { name: 'All Jobs' }));
    const day2 = await screen.findByRole('region', { name: new RegExp(`${Number(d2.slice(8))}$`) });
    const rows = within(day2).getAllByRole('listitem').filter((li) => li.classList.contains('fa-allen-row'));
    expect(rows[0].textContent).toMatch(/^Jason Ward/);
    expect(rows[0].className).toContain('mine');
    expect(within(rows[0]).getByText('You')).toBeTruthy();
    expect(rows[1].textContent).toMatch(/^Al Brown/);
    expect(screen.getByText('Not a job')).toBeTruthy();
  });

  it('next week reads the following seven days', async () => {
    await kit.renderField('/field/schedule', FieldApp);
    await settle();
    state.db.calls.length = 0;
    fireEvent.click(screen.getByRole('tab', { name: 'Next Week' }));
    await waitFor(() => expect(state.db.calls.some((c) => c.table === 'v_crew_schedule_jobs')).toBe(true));
    const q = state.db.calls.find((c) => c.table === 'v_crew_schedule_jobs');
    expect(q.ops).toContainEqual(['gte', 'work_date', kit.addDays(week.from, 7)]);
  });
});

describe('/field/qc', () => {
  it('lot summary and tests for the Field job, with Open QC-Hub in a new tab', async () => {
    await kit.renderField('/field/qc', FieldApp);
    await settle();
    expect(screen.getByRole('heading', { name: 'QC Tests' })).toBeTruthy();
    const lots = screen.getByRole('list', { name: 'QC lots' });
    expect(within(lots).getByText('Lot 3')).toBeTruthy();
    expect(lots.textContent).toMatch(/2 tests · 2 sublots · Voids 4\.20% · VMA 15\.20% · AC 5\.60%/);
    expect(lots.textContent).toMatch(/1 acceptance · 1 process control/);
    expect(within(screen.getByRole('list', { name: 'QC tests' })).getAllByRole('listitem')).toHaveLength(2);
    const hub = screen.getByRole('link', { name: 'Open QC-Hub' });
    expect(hub.getAttribute('href')).toBe('https://allen-qc-entry.netlify.app/');
    expect(hub.getAttribute('target')).toBe('_blank');
    expect(hub.getAttribute('rel')).toBe('noopener noreferrer');
    expect(state.db.calls.find((c) => c.table === 'public.v_volumetric_summary').ops).toContainEqual(['eq', 'allen_job_number', '100800']);
    noWrites();
  });

  it('says "No QC tests for this job" when there are none', async () => {
    state.tables['public.v_volumetric_summary'] = [];
    await kit.renderField('/field/qc', FieldApp);
    await settle();
    expect(screen.getByText('No QC tests for this job')).toBeTruthy();
  });
});

describe('/field/fleet', () => {
  it('lists the roster, marked roster only, and searches', async () => {
    await kit.renderField('/field/fleet', FieldApp);
    await settle();
    expect(screen.getByRole('note').textContent).toMatch(/Roster only, not live GPS\..*not connected yet/);
    expect(document.body.textContent).toMatch(/2 units · 1 with a Motive ID · 1 in TACCon equipment/);
    expect(screen.getByText('Service truck')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search units' }), { target: { value: 'mack' } });
    const list = screen.getByRole('list', { name: 'Fleet units' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    expect(list.textContent).toMatch(/999/);
    noWrites();
  });

  it('shows an access note, not rows, when the fleet list is refused', async () => {
    state.tables['public.tw_vehicles'] = new Error('permission denied for table tw_vehicles');
    await kit.renderField('/field/fleet', FieldApp);
    await settle();
    expect(document.body.textContent).toMatch(/Not readable by TACCon users/);
  });
});

describe('Crew Schedule, QC Tests and Fleet guards (Section F)', () => {
  it('stay inside /field, name every control and carry no assistant wording', async () => {
    for (const who of [kit.ME, kit.OFFICE]) {
      state.session = kit.session(who);
      for (const path of ROUTES) {
        const { unmount } = await kit.renderField(path, FieldApp);
        await settle();
        expect(document.querySelector('.fa-pagehead'), path).toBeTruthy();
        expect(screen.getByTestId('where').textContent).toBe(path);
        for (const a of document.querySelectorAll('.fa-app a[href]')) {
          const href = a.getAttribute('href');
          if (/^https:/.test(href)) {
            expect(href, path).toBe('https://allen-qc-entry.netlify.app/');
            expect(a.getAttribute('target')).toBe('_blank');
          } else expect(href, path).toMatch(/^\/field(\/|$)/);
        }
        for (const el of document.querySelectorAll('.fa-app button, .fa-app a')) {
          expect((el.getAttribute('aria-label') || el.textContent || '').trim(), `${path}: ${el.outerHTML.slice(0, 120)}`).not.toBe('');
        }
        const text = document.body.textContent;
        const labels = [...document.querySelectorAll('[aria-label],[placeholder],[title]')].map((e) => `${e.getAttribute('aria-label') || ''} ${e.getAttribute('placeholder') || ''} ${e.getAttribute('title') || ''}`).join(' ');
        for (const re of BANNED) {
          expect(re.test(text), `${path} text ${re}`).toBe(false);
          expect(re.test(labels), `${path} labels ${re}`).toBe(false);
        }
        unmount();
      }
    }
  });
});
