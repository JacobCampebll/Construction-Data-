import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';

const state = vi.hoisted(() => ({ tables: {}, session: null }));
vi.mock('../../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../../test/fakeDb.js');
  return { db: makeFakeDb(state.tables), must: ({ data, error }) => { if (error) throw error; return data; }, friendly: (e) => String(e?.message || e), rpc: async () => null, configured: true };
});
vi.mock('../../../lib/session.jsx', () => ({ useSession: () => state.session, SessionProvider: ({ children }) => children }));
vi.mock('../../card/DiaryTab.jsx', () => ({ photoCall: async () => ({ photos: [] }), shrinkImage: async () => 'AAAA', default: () => null }));

const kit = await import('./kit.jsx');
const { default: FieldApp } = await import('../FieldApp.jsx');
const queue = await import('../../../lib/fieldQueue.js');
const { JOB_KEY, DATE_KEY } = await import('../../../components/field/FieldShell.jsx');

const JOBS = [kit.JOB, { job_number: '122107', job_name: 'KY 9 Widening' }, { job_number: '000918', job_name: '' }];

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); queue.clear();
  kit.resetTables(state, []);
  // v_jobs answers .eq('job_number', x) with that one job.
  state.tables.v_jobs = (ops) => {
    const eq = ops.find((o) => o[0] === 'eq' && o[1] === 'job_number');
    return eq ? JOBS.filter((j) => j.job_number === eq[2]) : JOBS;
  };
  state.session = kit.session(kit.ME);
});

const savedDate = () => JSON.parse(sessionStorage.getItem(DATE_KEY) || 'null')?.date;
const savedJob = () => JSON.parse(localStorage.getItem(JOB_KEY) || 'null')?.job_number;

describe('Field Time Card deep links and header', () => {
  it('/field/time-card?job=<code>&d=<date> opens that job and day', async () => {
    kit.pickJob();
    await kit.renderField('/field/time-card?job=122107&d=2026-11-30', FieldApp);
    expect(await screen.findByRole('heading', { name: 'Time Card (122107 — KY 9 Widening)' })).toBeTruthy();
    expect(savedJob()).toBe('122107');
    expect(savedDate()).toBe('2026-11-30');
  });

  it('the /field/timecard alias honors the same params, even with no job picked yet', async () => {
    await kit.renderField('/field/timecard?job=122107&d=2026-12-01', FieldApp);
    expect(await screen.findByRole('heading', { name: 'Time Card (122107 — KY 9 Widening)' })).toBeTruthy();
    expect(savedDate()).toBe('2026-12-01');
  });

  it('ignores a malformed date and keeps today', async () => {
    kit.pickJob();
    await kit.renderField('/field/time-card?d=not-a-date', FieldApp);
    expect(await screen.findByRole('heading', { name: 'Time Card (100800 — Allenco Trucking)' })).toBeTruthy();
    expect(savedDate() ?? kit.today()).toBe(kit.today());
  });

  it('a job with no description shows just the code, with ellipsis styling for long names', async () => {
    await kit.renderField('/field/time-card?job=000918', FieldApp);
    const h = await screen.findByRole('heading', { name: 'Time Card (000918)' });
    expect(h.querySelector('.fa-tc-title')).toBeTruthy();
  });
});

describe('Field Photos back link', () => {
  it('reads "< Home" like every other /field screen', async () => {
    kit.pickJob();
    await kit.renderField('/field/photos', FieldApp);
    await screen.findByRole('heading', { name: 'Photos' });
    const back = screen.getByRole('link', { name: 'Home' });
    expect(back.getAttribute('href')).toBe('/field');
    expect(screen.queryByRole('link', { name: 'Back to Work Plan' })).toBeNull();
  });
});
