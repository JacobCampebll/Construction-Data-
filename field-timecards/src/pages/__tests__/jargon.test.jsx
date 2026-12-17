// P0-07: no database or developer words on field and office screens.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const data = {
  setting: [],
  tag: [], job_tag: [],
  v_jobs: [{ job_number: '226436', job_name: 'US 60 Resurfacing', customer: 'KYTC', on_monday_report: true, in_ils: true, is_test: true }],
  'public.tw_vehicles': [{ id: 'v1', number: '101', motive_vehicle_id: 55, active: true }],
  v_schedule_status: [], v_card_summary: [], v_crew_job_suggest: [], v_production: [], time_card: [],
  audit_log: [
    { id: 1, at: '2026-12-09T15:00:00Z', table_name: 'tm_labor_rate', action: 'insert', actor: 'postgres', after: { pay_class: 'LAB' } },
    { id: 2, at: '2026-12-09T14:00:00Z', table_name: 'crew_job_link', action: 'insert', actor: null, after: {} },
    { id: 3, at: '2026-12-09T13:00:00Z', table_name: 'public.some_new_table', action: 'update', actor: 'service_role', before: {}, after: {} },
    { id: 4, at: '2026-12-09T12:00:00Z', table_name: 'pay_class', action: 'update', actor: 'test.foreman@example.invalid', before: {}, after: {} },
  ],
};

const sess = vi.hoisted(() => ({ isAdmin: false }));
vi.mock('../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../test/fakeDb.js');
  return { db: makeFakeDb(data), must: ({ data: d, error }) => { if (error) throw error; return d; }, friendly: (e) => String(e?.message || e), configured: true, rpc: async () => null };
});
vi.mock('../../lib/session.jsx', () => ({
  useSession: () => ({ weekStart: 1, isOffice: true, isAdmin: sess.isAdmin, profile: { email: 'o@x.com', display_name: 'Office' }, settings: {}, reload() {} }),
}));
vi.mock('../../lib/cardLinks.jsx', async (orig) => ({ ...(await orig()), lookupCards: async () => ({}) }));
// Pin the clock: the Safety Schedule check below looks for the week of December 6, 2026.
vi.mock('../../lib/dates.js', async (orig) => ({ ...(await orig()), today: () => '2026-12-09' }));

const { IntegrationsHub } = await import('../Integrations.jsx');
const { default: ExportAccounting } = await import('../setup/ExportAccounting.jsx');
const { default: Jobs } = await import('../setup/JobList.jsx');
const { default: Dashboard } = await import('../Dashboard.jsx');
const { describe: describeAudit, changes, tableLabel, humanize } = await import('../../lib/audit.js');
const { actorName, personName } = await import('../../lib/people.js');
const { default: Safety } = await import('../Safety.jsx');
const { Routes, Route } = await import('react-router-dom');

const JARGON = [/\b[a-z0-9]+_[a-z0-9_]+\b/, /public\./, /postgres/, /\benv\b/i, /\.md\b/, /fabric_job/];
// Visible text only: option values and hidden attributes don't count, option labels do.
const visible = (root) => root.textContent;
const expectClean = (root) => { for (const re of JARGON) expect(visible(root)).not.toMatch(re); };
const show = (el) => render(<MemoryRouter>{el}</MemoryRouter>);

beforeEach(() => { sess.isAdmin = false; });

describe('plain words for people (P0-07)', () => {
  it('Integrations as office: business info only, no technical details', async () => {
    const { container } = show(<IntegrationsHub />);
    await screen.findByText(/1 fleet vehicles, 1 with a Motive vehicle ID/);
    expect(screen.queryByText(/Technical details/)).toBeNull();
    expect(screen.getAllByText('Blank template').length).toBeGreaterThan(0);
    expectClean(container);
  });

  it('Integrations as admin: endpoint and credentials behind Technical details (for IT)', async () => {
    sess.isAdmin = true;
    const { container } = show(<IntegrationsHub />);
    await screen.findByText(/fleet vehicles/);
    expect(screen.getAllByText('Technical details (for IT)').length).toBeGreaterThan(0);
    expect(container.querySelector('.ig-tech').textContent).toMatch(/Endpoint:/);
    expect(container.textContent).not.toMatch(/integrations\.md|field-timecards\/docs/);
  });

  it('Export to Accounting: field choices read as descriptions only; Developer JSON is admin-only', async () => {
    const { container } = show(<ExportAccounting />);
    await screen.findByRole('combobox', { name: 'Accounting System Template' });
    expect(screen.queryByText('Developer')).toBeNull();
    expect(screen.queryByText('Advanced JSON')).toBeNull();
    expectClean(container);
  });

  it('Setup → Jobs note names no tables', async () => {
    const { container } = show(<Jobs />);
    await screen.findByText('US 60 Resurfacing');
    expect(container.textContent).toContain('These are the Monday Morning Report jobs');
    expectClean(container);
  });

  it('Dashboard Recent activity: table labels and System sync, no raw names', async () => {
    const { container } = show(<Dashboard />);
    fireEvent.click(screen.getByRole('button', { name: /Recent activity/ }));
    await screen.findByText('T&M labor rate added');
    const panel = container.querySelector('#activity');
    expect(panel.textContent).toContain('Crew job link added');
    expect(panel.textContent).toContain('System sync');
    // Test accounts (.invalid addresses) never show as a person.
    expect(panel.textContent).toContain('Someone');
    expect(panel.textContent).not.toContain('Test Foreman');
    await waitFor(() => expectClean(panel));
    expect(panel.textContent).not.toMatch(/@/);
  });
});

describe('Safety pages say no table, column or setting names, and nothing about AI', () => {
  it('Outstanding Items, Inspections, Dashboard, Meetings, Incidents, Observations', async () => {
    sess.isAdmin = true;
    data.safety_form_template = [{ id: 't1', kind: 'safety', name: 'Shop Inspection', active: true, version: 1, fields: [{ key: 'fire_ext', label: 'Fire extinguisher charged', type: 'yesno' }] }];
    data.safety_form = [{
      id: 'f1', template_id: 't1', kind: 'safety', status: 'submitted', work_date: '2026-12-09', submitted_by: 'sam@x.com', submitted_at: '2026-12-09T12:00:00Z',
      answers: { fire_ext: 'no', _followups: { fire_ext: { status: 'In Progress', assignees: [{ name: 'Tom Reed' }], comments: [{ by: 'o@x.com', at: '2026-12-09T13:00:00Z', text: 'Ordered' }], updated_at: '2026-12-09T13:00:00Z' } } },
    }];
    data.pre_trip_inspection = [{ id: 'p1', equipment_id: 'q1', work_date: '2026-12-09', inspector: 'tom@x.com', items: { air_brakes: 'defect' }, defects_found: true }];
    for (const path of ['/safety/outstanding', '/safety/inspections', '/safety/inspections/f1', '/safety/dashboard', '/safety/meetings', '/safety/incidents', '/safety/observations', '/safety/certs',
      '/safety/observations-link', '/safety/observe', '/safety/schedule', '/safety/reports', '/safety/reports/employee-metrics',
      '/safety/reports/analytics', '/safety/reports/meeting-details', '/safety/setup/alerts']) {
      const { container, unmount } = render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/safety/*" element={<Safety />} /></Routes></MemoryRouter>);
      if (path === '/safety/schedule') await screen.findByText(/December 6, 2026/); else await screen.findByRole('heading', { level: 1 });
      await waitFor(() => expect(container.querySelector('.hj-spinner, .spinner')).toBeNull());
      if (path === '/safety/outstanding') await screen.findByText('In Progress');
      else await new Promise((r) => { setTimeout(r, 30); });
      expect(container.querySelector('[role="tablist"]')).toBeNull();
      const text = visible(container);
      for (const re of [...JARGON, /_followups/, /safety_form/, /\bsetting\b/]) expect(text).not.toMatch(re);
      expect(text).not.toMatch(/\bAI\b/);
      unmount();
    }
  });
});

describe('audit and people helpers', () => {
  it('labels tables, humanizes unknown ones and field names', () => {
    expect(tableLabel('tm_labor_rate')).toBe('T&M labor rate');
    expect(tableLabel('public.some_new_table')).toBe('Some new table');
    expect(humanize('work_date')).toBe('Work date');
    expect(describeAudit({ table_name: 'crew_job_link', action: 'insert' })).toBe('Crew job link added');
    expect(changes({ action: 'update', before: { work_date: 'a' }, after: { work_date: 'b' } })).toEqual(['Work date: a → b']);
  });
  it('names people, never raw emails or database accounts', () => {
    expect(actorName('postgres')).toBe('System sync');
    expect(actorName(null)).toBe('System sync');
    expect(actorName('service_role')).toBe('System sync');
    expect(actorName('test.foreman@example.invalid')).toBe('Someone');
    expect(personName('test.foreman@example.invalid')).toBe('');
    expect(personName('x@x.com', { 'x@x.com': 'Test Data' })).toBe('X');
    expect(personName('Test Data')).toBe('');
    expect(personName('pat.lee@allen.com')).toBe('Pat Lee');
    expect(personName('cf@x.com', { 'cf@x.com': 'Chris Frazier' })).toBe('Chris Frazier');
    expect(personName('Chris Frazier')).toBe('Chris Frazier');
  });
});
