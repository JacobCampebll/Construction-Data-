import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const data = {
  app_user_capability: [],
  employee: [{ id: 'e1', employee_no: '101', first_name: 'Tom', last_name: 'Reed' }],
  safety_observation: [{ id: 'o1', job_number: '226436', kind: 'hazard', body: 'Open trench, no barricade', created_by: 'tom@x.com', observed_at: '2026-12-09T14:00:00Z' }],
  safety_observation_comment: [{ id: 'c1', observation_id: 'o1', body: 'Barricaded at 3 pm', created_by: 'sam@x.com', created_at: '2026-12-09T15:00:00Z' }],
  safety_meeting: [{ id: 'm1', meeting_date: '2026-12-08', topic: 'Trench safety', job_number: '226436', leader: 'Bob Lee', created_by: 'me@x.com' }],
  safety_meeting_attendee: [{ id: 'a1', meeting_id: 'm1', name: 'Reed, Tom', signed_at: '2026-12-08T12:00:00Z' }],
  safety_incident: [{ id: 'i1', occurred_at: '2026-12-07T13:00:00Z', incident_type: 'near_miss', severity: 'minor', job_number: '226436', status: 'locked', description: 'Backhoe swung near a laborer', created_by: 'tom@x.com' }],
  safety_incident_collaborator: [],
  employee_cert: [
    { id: 'k1', employee_id: 'e1', kind: 'cert', name: 'OSHA 10', expires_on: '2026-12-01' },
    { id: 'k2', employee_id: 'e1', kind: 'license', name: 'CDL A', expires_on: '2028-01-01' },
  ],
  msds_item: [{ id: 's1', product_name: 'PG 64-22 binder', manufacturer: 'Marathon', url: 'https://example.com/sds.pdf', active: true }],
  job_note: [
    { id: 'n1', job_number: '226436', kind: 'high_risk_area', title: 'Overhead power lines', body: 'Sta. 120+00', severity: 'danger', show_banner: true, active: true },
    { id: 'n2', job_number: '226436', kind: 'general', title: 'Gate code 4411', severity: 'info', show_banner: false, active: true },
  ],
  job_location: [{ id: 'l1', job_number: '226436', kind: 'job', name: 'US 60 east', route_number: 'US 60', county: 'Fayette', latitude: 38.1, longitude: -84.5, sort: 0 }],
  budget_crew: [{ id: 'b1', job_number: '226436', pay_class_id: 'p1', head_count: 4, source: 'manual' }],
  pay_class: [{ id: 'p1', code: 'LAB', description: 'Laborer' }],
  equipment: [{ category: 'Paver' }],
  cost_code: [],
  app_user: [{ email: 'sam@x.com', display_name: 'Sam Safety', role: 'foreman', active: true }],
  v_jobs: [],
};

const fake = { db: null };
const session = { isOffice: false, isAdmin: false, profile: { email: 'me@x.com', display_name: 'Me' } };
vi.mock('../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../test/fakeDb.js');
  fake.db = makeFakeDb(data);
  return { db: fake.db, must: ({ data: d, error }) => { if (error) throw error; return d; }, friendly: (e) => String(e?.message || e), configured: true };
});
vi.mock('../../lib/session.jsx', () => ({ useSession: () => session }));
vi.mock('../../lib/dates.js', async (orig) => ({ ...(await orig()), today: () => '2026-12-10' }));

const { default: Safety } = await import('../Safety.jsx');
const { default: JobSetup, JobNotesBanner } = await import('../JobSetup.jsx');
const { default: Capabilities } = await import('../setup/Capabilities.jsx');

const at = (path, el, route = '/safety/:tab?') => render(
  <MemoryRouter initialEntries={[path]}><Routes><Route path={route} element={el} /></Routes></MemoryRouter>,
);
const writes = (table, op) => fake.db.calls.filter((c) => c.table === table && c.ops.some((o) => o[0] === op));

beforeEach(() => { fake.db.calls.length = 0; session.isOffice = false; session.isAdmin = false; data.app_user_capability = []; });

describe('Safety', () => {
  it('lists observations with comments and posts a new one tied to the job', async () => {
    at('/safety/observations?job=226436', <Safety />);
    expect(await screen.findByText('Open trench, no barricade')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: '1 comment' }));
    expect(screen.getByText('Barricaded at 3 pm')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('What did you see?'), { target: { value: 'Good flagging at the gate' } });
    fireEvent.click(screen.getByRole('button', { name: 'Post observation' }));
    await waitFor(() => expect(writes('safety_observation', 'insert')).toHaveLength(1));
    const row = writes('safety_observation', 'insert')[0].ops.find((o) => o[0] === 'insert')[1];
    expect(row).toEqual({ kind: 'observation', body: 'Good flagging at the gate', job_number: '226436' });
  });

  it('opens a toolbox talk and its sign-in list', async () => {
    at('/safety/meetings', <Safety />);
    fireEvent.click(await screen.findByRole('button', { name: 'Trench safety' }));
    expect(await screen.findByText('Attendees (1)')).toBeTruthy();
    expect(screen.getByText(/Signed/)).toBeTruthy();
    expect(screen.getByRole('form', { name: 'Add attendee' })).toBeTruthy();
  });

  it('keeps a locked incident read-only for a foreman, and offers unlock and close to safety', async () => {
    at('/safety/incidents', <Safety />);
    fireEvent.click(await screen.findByRole('button', { name: 'Near miss' }));
    expect(await screen.findByText(/Only safety can change it now/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  });

  it('gives safety the lock controls', async () => {
    data.app_user_capability = [{ capability: 'safety' }];
    at('/safety/incidents', <Safety />);
    fireEvent.click(await screen.findByRole('button', { name: 'Near miss' }));
    expect(await screen.findByRole('button', { name: 'Close' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }));
    await waitFor(() => expect(writes('safety_incident', 'update')).toHaveLength(1));
  });

  it('flags expired certifications and filters to the ones due', async () => {
    at('/safety/certs', <Safety />);
    expect(await screen.findByText('Expired')).toBeTruthy();
    expect(screen.getByText('CDL A')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'due' } });
    await waitFor(() => expect(screen.queryByText('CDL A')).toBeNull());
    expect(screen.queryByRole('button', { name: 'Add certification' })).toBeNull();
  });

  it('lists safety data sheets with a safe link', async () => {
    at('/safety/sds', <Safety />);
    const link = await screen.findByRole('link', { name: 'Open SDS' });
    expect(link.getAttribute('href')).toBe('https://example.com/sds.pdf');
  });
});

describe('Job Setup', () => {
  it('shows banner notes and lets the office add a note', async () => {
    session.isOffice = true;
    at('/job-setup?job=226436', <JobSetup />, '/job-setup');
    const today = await screen.findByRole('region', { name: "On today's cards" });
    expect(within(today).getByText('Overhead power lines')).toBeTruthy();
    expect(screen.getByText('Gate code 4411')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add note' }));
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Night work only' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(writes('job_note', 'insert')).toHaveLength(1));
  });

  it('shows locations with a map link, read-only for a foreman', async () => {
    at('/job-setup?job=226436&tab=locations', <JobSetup />, '/job-setup');
    const link = await screen.findByRole('link', { name: 'Open map' });
    expect(link.getAttribute('href')).toContain('38.1,-84.5');
    expect(screen.queryByRole('button', { name: 'Add location' })).toBeNull();
    expect(screen.getByText('The office edits this.')).toBeTruthy();
  });

  it('totals the budgeted crew', async () => {
    session.isOffice = true;
    at('/job-setup?job=226436&tab=crew', <JobSetup />, '/job-setup');
    expect(await screen.findByText('Budgeted people')).toBeTruthy();
    expect((await screen.findAllByText('LAB Laborer')).length).toBeGreaterThan(1);
    expect(screen.getAllByText('4').length).toBeGreaterThan(0);
  });

  it('puts danger notes on the time card', async () => {
    render(<JobNotesBanner job="226436" date="2026-12-10" />);
    expect((await screen.findByRole('alert')).textContent).toContain('Overhead power lines');
  });
});

describe('Setup → User Capabilities', () => {
  it('adds a capability with a checkbox', async () => {
    session.isAdmin = true;
    render(<Capabilities />);
    fireEvent.click(await screen.findByLabelText('Safety for Sam Safety'));
    await waitFor(() => expect(writes('app_user_capability', 'insert')).toHaveLength(1));
    const row = writes('app_user_capability', 'insert')[0].ops.find((o) => o[0] === 'insert')[1];
    expect(row).toEqual({ email: 'sam@x.com', capability: 'safety' });
  });
});
