import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const data = {
  app_user_capability: [],
  employee: [{ id: 'e1', employee_no: '101', first_name: 'Tom', last_name: 'Reed' }],
  safety_observation: [{ id: 'o1', job_number: '226436', kind: 'hazard', body: 'Open trench, no barricade', created_by: 'tom@x.com', observed_at: '2026-12-09T14:00:00Z' }],
  safety_observation_comment: [{ id: 'c1', observation_id: 'o1', body: 'Barricaded at 3 pm', created_by: 'sam@x.com', created_at: '2026-12-09T15:00:00Z' }],
  safety_meeting: [{ id: 'm1', meeting_date: '2026-12-08', topic: 'Trench safety', job_number: '226436', leader: 'Bob Lee', created_by: 'me@x.com' }],
  safety_meeting_attendee: [{ id: 'a1', meeting_id: 'm1', employee_id: 'e1', name: 'Reed, Tom', signed_at: '2026-12-08T12:00:00Z' }],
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
  safety_form_template: [{
    id: 't1', kind: 'safety', name: 'Shop Inspection', version: 1, active: true, fields: [
      { key: 'extinguisher', label: 'Fire extinguisher charged', type: 'yesno', required: true },
      { key: 'clearance', label: '36" access clearance around circuit breaker panels.', type: 'yesno', required: true },
      { key: 'exits', label: 'Exits marked', type: 'yesno', required: true },
    ],
  }],
  safety_form: [{
    id: 'sf1', template_id: 't1', kind: 'safety', job_number: '226436', work_date: '2026-12-04', status: 'submitted',
    submitted_by: 'sam@x.com', submitted_at: '2026-12-04T15:00:00Z', created_at: '2026-12-04T15:00:00Z',
    answers: { extinguisher: 'no', clearance: 'no', exits: 'yes', notes: 'Shop floor' },
  }],
  pre_trip_inspection: [{ id: 'p1', equipment_id: 'q1', work_date: '2026-12-08', job_number: '226436', inspector: 'tom@x.com', items: { lights: 'ok', brakes: 'defect' }, defects_found: true, created_at: '2026-12-08T11:00:00Z' }],
  equipment_repair_request: [],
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

const at = (path, el, route = '/safety/*') => render(
  <MemoryRouter initialEntries={[path]}><Routes><Route path={route} element={el} /></Routes></MemoryRouter>,
);
const writes = (table, op) => fake.db.calls.filter((c) => c.table === table && c.ops.some((o) => o[0] === op));

beforeEach(() => { fake.db.calls.length = 0; session.isOffice = false; session.isAdmin = false; data.app_user_capability = []; window.location.hash = ''; });

describe('Safety', () => {
  it('lists observations with comments and posts a new one tied to the job', async () => {
    // An old ?job= link fills the Jobs filter; one job picked = the post goes on that job.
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

  it('lists Meeting History with attendance and opens a meeting laid out like its report', async () => {
    at('/safety/meetings', <Safety />);
    expect(await screen.findByRole('heading', { name: 'Meeting History' })).toBeTruthy();
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.getByRole('button', { name: 'New Meeting' })).toBeTruthy();
    expect(await screen.findByText('Attendance: 100%')).toBeTruthy();
    expect(screen.getByText('1 of 1 employees')).toBeTruthy();
    expect(screen.getByText('0 of 0 visitors')).toBeTruthy();
    const heads = [...document.querySelectorAll('.sf-history-grid thead th')].map((th) => th.textContent.replace(/[⇅▲▼]/g, ''));
    expect(heads).toEqual(['', 'Meeting Date', 'Job', 'Recorder', 'Duration (Minutes)', 'Attendance', 'Meeting Details', '']);
    // An older meeting has no type: its link reads "Meeting", with the subject under it.
    expect(screen.getByRole('button', { name: 'Meeting' })).toBeTruthy();
    fireEvent.click(screen.getByText('Trench safety'));
    expect(await screen.findByRole('heading', { name: 'ATTENDANCE' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download PDF' })).toBeTruthy();
    expect(screen.getByText(/Employees: 100% \(1 on site, 1 attended\)/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'DOCUMENTS' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'SIGNATURES' })).toBeTruthy();
    expect(await screen.findByText('101')).toBeTruthy();
    expect(screen.getByRole('form', { name: 'Add attendee' })).toBeTruthy();
    expect(within(screen.getByRole('form', { name: 'Add attendee' })).getByRole('checkbox', { name: 'Attended' }).checked).toBe(true);
  });

  it('saves a new meeting topic as "<Type> — <Subject>"', async () => {
    at('/safety/meetings', <Safety />);
    fireEvent.click(await screen.findByRole('button', { name: 'New Meeting' }));
    fireEvent.change(screen.getByLabelText('Meeting Type'), { target: { value: 'MSHA 2022+' } });
    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Lockout/Tagout' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save and add attendees' }));
    await waitFor(() => expect(writes('safety_meeting', 'insert')).toHaveLength(1));
    const row = writes('safety_meeting', 'insert')[0].ops.find((o) => o[0] === 'insert')[1];
    expect(row.topic).toBe('MSHA 2022+ — Lockout/Tagout');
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

describe('Safety pages (HCSS chrome)', () => {
  it('gives every page its HCSS title, no tab strip and no AI text', async () => {
    session.isOffice = true; session.isAdmin = true;
    const titles = {
      '/safety/outstanding': 'Outstanding Items', '/safety/meetings': 'Meeting History', '/safety/inspections': 'Inspection History',
      '/safety/observations-link': 'Observations Web Link', '/safety/setup/alerts': 'Alerts', '/safety/reports/employee-metrics': 'Employee Metrics Report',
      '/safety/reports/analytics': 'Analytics', '/safety/reports/meeting-details': 'Meeting Details Report',
      '/safety/dashboard': 'Safety Dashboard', '/safety/incidents': 'Incidents', '/safety/observations': 'Observations',
    };
    for (const [path, title] of Object.entries(titles)) {
      const { container, unmount } = at(path, <Safety />);
      expect(await screen.findByRole('heading', { name: title, level: 1 })).toBeTruthy();
      expect(container.querySelector('[role="tablist"]')).toBeNull();
      expect(container.textContent).not.toMatch(/\bAI\b|Permission Error/);
      unmount();
    }
  });

  it('shows the HCSS filter row and table words on Inspection History', async () => {
    at('/safety/inspections', <Safety />);
    expect(await screen.findByLabelText('Inspection Date Range')).toBeTruthy();
    expect(screen.getByLabelText('From').disabled).toBe(true);
    expect(await screen.findByText(/Showing 1 to 2 of 2 entries/)).toBeTruthy();
    expect(document.querySelector('.hj-dt-length').textContent).toMatch(/^Display.*records$/);
    expect(document.querySelector('.hj-dt-search').textContent).toBe('Search:');
    expect(screen.getByRole('button', { name: 'Previous' }).textContent).toBe('«');
    expect(screen.getByText('Inspected Items: 3')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Create PDF/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show Advanced Filters' }));
    expect(screen.getByRole('button', { name: 'Hide Advanced Filters' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Inspection Date Range'), { target: { value: 'custom' } });
    expect(screen.getByLabelText('From').disabled).toBe(false);
  });

  it('opens a filled inspection read-only with its summary, details, location and follow-ups', async () => {
    at('/safety/inspections/sf1', <Safety />);
    expect(await screen.findByRole('heading', { name: 'Shop Inspection' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /DOWNLOAD PDF/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /2 Failed Items/ })).toBeTruthy();
    expect(screen.getByText(/1\/3 items passed/)).toBeTruthy();
    expect(screen.getByText(/0 N\/A items/)).toBeTruthy();
    expect(screen.getByText('FACILITY')).toBeTruthy();
    expect(screen.getByText('INSPECTION NOTES')).toBeTruthy();
    expect(screen.getByText('Shop floor')).toBeTruthy();
    expect(document.getElementById('item-clearance')).toBeTruthy();
    expect(screen.getAllByText('FOLLOW UP').length).toBe(2);
    // A foreman reads it; office or safety may edit the answers.
    expect(screen.queryByRole('button', { name: 'Edit answers' })).toBeNull();
    expect(screen.queryByRole('radiogroup')).toBeNull();
    const map = await screen.findByTitle('Job location map');
    expect(map.getAttribute('src')).toBe('https://maps.google.com/maps?q=38.1,-84.5&z=15&output=embed');
    expect(screen.getByRole('button', { name: 'View created location' }).disabled).toBe(true);
  });

  it('lets safety edit the answers of a filled inspection', async () => {
    data.app_user_capability = [{ capability: 'safety' }];
    at('/safety/inspections/sf1', <Safety />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit answers' }));
    expect(await screen.findByRole('button', { name: 'Save changes' })).toBeTruthy();
    expect(screen.getAllByLabelText('Pass').length).toBe(3);
  });

  it('lists inspection results and narrows to Equipment', async () => {
    at('/safety/inspections', <Safety />);
    expect(await screen.findByText('Inspected Items: 3')).toBeTruthy();
    expect(screen.getByText('Inspected Items: 2')).toBeTruthy();
    const heads = [...document.querySelectorAll('.sf-history-grid thead th')].map((th) => th.textContent.replace(/[⇅▲▼]/g, ''));
    expect(heads).toEqual(['', 'Inspection Date', 'Job', 'Recorder', 'Type', 'Equipment', 'Form', 'Results', '']);
    fireEvent.click(screen.getByRole('button', { name: 'Show Advanced Filters' }));
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'Equipment' } });
    fireEvent.click(screen.getByRole('button', { name: /Apply/ }));
    await waitFor(() => expect(screen.queryByText('Inspected Items: 3')).toBeNull());
    expect(screen.getByRole('link', { name: 'Pre-Trip Inspection' })).toBeTruthy();
  });

  it('builds a dashboard from existing records', async () => {
    at('/safety/dashboard', <Safety />);
    const tile = await screen.findByRole('link', { name: /Outstanding Items/ });
    await waitFor(() => expect(tile.textContent).toContain('3'));
    expect(screen.getByRole('link', { name: /Open Incidents/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Certifications expiring in 30 days/ })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Recent activity' })).toBeTruthy();
  });
});

describe('Outstanding Items', () => {
  const rowsOf = () => [...document.querySelectorAll('.sf-out-grid tbody tr')];

  it('lists each failed item with HCSS columns and day counts', async () => {
    at('/safety/outstanding', <Safety />);
    const card = await screen.findByRole('region', { name: 'Inspections' });
    await waitFor(() => expect(rowsOf().length).toBe(3));
    expect(within(card).getByLabelText('3 outstanding')).toBeTruthy();
    const heads = [...card.querySelectorAll('thead th')].map((th) => th.textContent.replace(/[⇅▲▼]/g, ''));
    expect(heads).toEqual(['', 'Date', 'Job', 'Form', 'Type', 'Inspection Item', 'Inspection', 'Recorder', 'Status', 'Assignee', 'Days Outstanding', 'Since Last Update']);
    expect(screen.getAllByText('Facility')).toHaveLength(2);
    expect(screen.getByText('Equipment')).toBeTruthy();
    // Dec 4 to Dec 10 = 6 days: red at threshold 5. Dec 8 = 2 days: black.
    const six = screen.getAllByText('6').find((el) => el.closest('td'));
    expect(six.className).toContain('sf-red');
    expect(screen.getAllByText('2').find((el) => el.closest('td') && el.tagName === 'SPAN').className).not.toContain('sf-red');
    expect(screen.getByText('Showing 3 entries')).toBeTruthy();
    expect(screen.getAllByText('Unassigned').length).toBe(3);
    const long = screen.getByTitle('36" access clearance around circuit breaker panels.');
    expect(long.className).toContain('sf-trunc');
    // Search narrows the rows; the foreman sees no Edit.
    expect(screen.queryByRole('button', { name: /Edit/ })).toBeNull();
    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'circuit' } });
    await waitFor(() => expect(rowsOf().length).toBe(1));
  });

  it('filters from the drawer and groups By Item', async () => {
    at('/safety/outstanding', <Safety />);
    await waitFor(() => expect(rowsOf().length).toBe(3));
    fireEvent.click(screen.getByRole('button', { name: 'Open filters' }));
    fireEvent.change(screen.getByLabelText('Days Outstanding Threshold'), { target: { value: '7' } });
    await waitFor(() => expect(screen.getAllByText('6').find((el) => el.closest('td')).className).not.toContain('sf-red'));
    fireEvent.click(screen.getByRole('button', { name: 'By Item' }));
    expect(document.querySelectorAll('.sf-out-grid .hj-group-row').length).toBe(3);
    fireEvent.change(screen.getByLabelText('Date range'), { target: { value: 'custom' } });
    fireEvent.change(screen.getAllByLabelText('From').at(-1), { target: { value: '2026-12-06' } });
    await waitFor(() => expect(screen.getByLabelText('1 outstanding')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /Clear/ }));
    await waitFor(() => expect(screen.getByLabelText('3 outstanding')).toBeTruthy());
    expect(screen.getByRole('list', { name: 'Section order' }).textContent).toContain('Inspections');
  });

  it('bulk edits follow-ups into the form answers and keeps every other answer', async () => {
    session.isOffice = true;
    at('/safety/outstanding', <Safety />);
    await waitFor(() => expect(rowsOf().length).toBe(3));
    const edit = screen.getByRole('button', { name: /Edit/ });
    expect(edit.disabled).toBe(true);
    const facility = rowsOf().filter((tr) => tr.textContent.includes('Facility'));
    facility.forEach((tr) => fireEvent.click(within(tr).getByRole('checkbox')));
    expect(edit.disabled).toBe(false);
    fireEvent.click(edit);
    const dlg = screen.getByRole('dialog', { name: 'Edit Inspections' });
    expect(within(dlg).getByText('Changes will affect all selected Inspections')).toBeTruthy();
    expect(within(dlg).getAllByText(/Current Status: Issue Reported/)).toHaveLength(2);
    const save = within(dlg).getByRole('button', { name: /Save/ });
    expect(save.disabled).toBe(true);
    fireEvent.change(within(dlg).getByLabelText('Status'), { target: { value: 'Corrected' } });
    fireEvent.change(within(dlg).getByLabelText('Assigned to'), { target: { value: 'Reed, Tom' } });
    fireEvent.keyDown(within(dlg).getByLabelText('Assigned to'), { key: 'Enter' });
    fireEvent.change(within(dlg).getByLabelText('Follow-up Comments'), { target: { value: 'Recharged and posted' } });
    fireEvent.click(save);
    await waitFor(() => expect(writes('safety_form', 'update')).toHaveLength(1));
    const answers = writes('safety_form', 'update')[0].ops.find((o) => o[0] === 'update')[1].answers;
    expect(answers).toMatchObject({ extinguisher: 'no', clearance: 'no', exits: 'yes', notes: 'Shop floor' });
    expect(answers._followups.extinguisher).toMatchObject({ status: 'Corrected', assignees: [{ employee_id: 'e1', name: 'Reed, Tom' }] });
    expect(answers._followups.clearance.comments[0]).toMatchObject({ by: 'me@x.com', text: 'Recharged and posted' });
  });

  it('opens Edit Inspections from a Status link, and keeps equipment rows to Repair Requests', async () => {
    session.isOffice = true;
    at('/safety/outstanding', <Safety />);
    await waitFor(() => expect(rowsOf().length).toBe(3));
    fireEvent.click(screen.getAllByRole('button', { name: 'Issue Reported' })[0]);
    expect(within(screen.getByRole('dialog', { name: 'Edit Inspections' })).getAllByText(/Current Status/)).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /Cancel/ }));
    const eq = rowsOf().find((tr) => tr.textContent.includes('Equipment'));
    fireEvent.click(within(eq).getByRole('checkbox'));
    expect(screen.getByRole('button', { name: /Edit/ }).disabled).toBe(true);
    expect(screen.getByRole('link', { name: 'Repair Requests' })).toBeTruthy();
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

describe('Safety pass 3', () => {
  it('sends a quick observation with kind, job and time (E3)', async () => {
    at('/safety/observe?job=226436', <Safety />);
    const form = await screen.findByRole('form', { name: 'Quick observation' });
    fireEvent.change(within(form).getByLabelText(/Date/), { target: { value: '2026-12-09' } });
    fireEvent.change(within(form).getByLabelText(/Time/), { target: { value: '09:30' } });
    fireEvent.change(within(form).getByLabelText(/Describe what you saw/), { target: { value: 'Worker in the swing radius' } });
    fireEvent.click(within(form).getByRole('button', { name: /^3 of 5/ }));
    fireEvent.change(within(form).getByLabelText('Select a type'), { target: { value: 'Near Miss' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Send observation' }));
    expect(await screen.findByText('Thanks — observation sent')).toBeTruthy();
    const ins = writes('safety_observation', 'insert');
    expect(ins).toHaveLength(1);
    const row = ins[0].ops.find((o) => o[0] === 'insert')[1];
    expect(row.kind).toBe('near_miss');
    expect(row.job_number).toBe('226436');
    expect(row.observed_at).toBe(new Date('2026-12-09T09:30').toISOString());
    expect(row.body).toMatch(/^Worker in the swing radius\n— Rating 3\/5 · Cause: .+ · Type: Near Miss$/);
    expect(screen.getByRole('button', { name: 'Send another' })).toBeTruthy();
  });

  it('shows a positive observation without cause and type, and asks for a job', async () => {
    at('/safety/observe', <Safety />);
    const form = await screen.findByRole('form', { name: 'Quick observation' });
    fireEvent.click(within(form).getByRole('button', { name: 'Positive' }));
    expect(within(form).queryByLabelText('Select a cause')).toBeNull();
    fireEvent.click(within(form).getByRole('button', { name: 'Send observation' }));
    expect(await screen.findByText('Select a job.')).toBeTruthy();
    expect(writes('safety_observation', 'insert')).toHaveLength(0);
  });

  it('draws the Observations Web Link QR for the form URL (E1, E2, E6)', async () => {
    const { container } = at('/safety/observations-link', <Safety />);
    await screen.findByRole('heading', { name: 'Observations Web Link', level: 1 });
    const qr = container.querySelector('svg[data-url]');
    expect(qr.getAttribute('data-url')).toBe(`${window.location.origin}/safety/observe`);
    expect(screen.getByRole('button', { name: /Print/ })).toBeTruthy();
    const view = screen.getByRole('link', { name: /View Link/ });
    expect(view.getAttribute('target')).toBe('_blank');
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeTruthy();
    expect(screen.getByText('People sign in with their TACCon account to send an observation.')).toBeTruthy();
    expect(screen.getByText('Report a Safety Observation')).toBeTruthy();
  });

  it('puts the 12/8 meeting on Tuesday and moves a week with ▶ (F1–F3)', async () => {
    const { container } = at('/safety/schedule', <Safety />);
    expect(await screen.findByText('December 6, 2026 - December 12, 2026')).toBeTruthy();
    expect(screen.getByText('TUESDAY 12/8')).toBeTruthy();
    await waitFor(() => expect(container.querySelector('[data-day="2026-12-08"]').textContent).toMatch(/Meeting · 226436/));
    expect(container.querySelector('[data-day="2026-12-04"]')).toBeNull();
    expect(container.querySelector('h1')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Next week' }));
    expect(screen.getByText('December 13, 2026 - December 19, 2026')).toBeTruthy();
    expect(container.querySelector('[role="tablist"]')).toBeNull();
  });

  it('opens Add Event; a foreman cannot save yet (F4, F7)', async () => {
    at('/safety/schedule', <Safety />);
    fireEvent.click(await screen.findByRole('button', { name: /New Event/ }));
    expect(await screen.findByText('Add Event')).toBeTruthy();
    expect(screen.getByText('Only Setup admins can save scheduled events for now.')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Save/ }).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Event'), { target: { value: 'inspection' } });
    expect(screen.getByText(/Form\(s\)/)).toBeTruthy();
    expect(screen.queryByText('Meeting Type')).toBeNull();
  });

  it('saves a weekly event to the schedule setting as an admin (F5, F7)', async () => {
    session.isAdmin = true; session.isOffice = true;
    data.setting = [];
    at('/safety/schedule', <Safety />);
    fireEvent.click(await screen.findByRole('button', { name: /New Event/ }));
    fireEvent.change(await screen.findByLabelText('Event'), { target: { value: 'meeting_company' } });
    expect(screen.queryByLabelText('Schedule for')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Repeat' }));
    fireEvent.change(screen.getByLabelText('Repeats'), { target: { value: 'weekly' } });
    fireEvent.click(screen.getByLabelText('Mo'));
    fireEvent.click(screen.getByLabelText(/After/));
    fireEvent.change(screen.getByLabelText('Occurrences'), { target: { value: '4' } });
    expect(screen.getByText(/4 dates/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Save/ }));
    await waitFor(() => expect(writes('setting', 'upsert')).toHaveLength(1));
    const up = writes('setting', 'upsert')[0].ops.find((o) => o[0] === 'upsert');
    expect(up[1].key).toBe('safety_schedule_events');
    expect(up[1].value[0]).toMatchObject({ event: 'meeting_company', targets: [], repeat: { freq: 'weekly', ends: 'after' } });
    delete data.setting;
  });

  it('lays out the Employee Metrics Report form (G1, G2)', async () => {
    at('/safety/reports/employee-metrics', <Safety />);
    await screen.findByRole('heading', { name: 'Employee Metrics Report', level: 1 });
    expect(screen.getByText(/Use the/).textContent).toBe('Use the Groups page to set up employee and pay class groups for this report.');
    expect(screen.getByLabelText('Template').value).toBe('Employee Metrics Default Report');
    expect(screen.getByDisplayValue('2026-11-01')).toBeTruthy();
    expect(screen.getByDisplayValue('2026-11-30')).toBeTruthy();
    for (const t of ['Include inactive employees', 'Include employees without recorded data']) expect(screen.getByText(t)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Run Report/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Template Options/ }));
    expect(screen.getByRole('menuitem', { name: 'Rename' }).disabled).toBe(true);
    expect(screen.getByRole('menuitem', { name: 'Delete' }).disabled).toBe(true);
    expect(screen.getByRole('menuitem', { name: 'Save' }).disabled).toBe(true);
    expect(screen.getByRole('menuitem', { name: 'Save as…' }).disabled).toBe(false);
  });

  it('renders every Analytics tab, even with no rows (G5–G8)', async () => {
    at('/safety/reports/analytics', <Safety />);
    await screen.findByRole('heading', { name: 'Analytics', level: 1 });
    for (const tab of ['Near Miss', 'Incidents', 'Observations', 'Inspections']) {
      fireEvent.click(screen.getByRole('button', { name: tab }));
      expect(await screen.findByText('Drag a column header here to group by that column')).toBeTruthy();
    }
    expect(screen.getByText('Inspection Issues Found')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Print' })).toBeTruthy();
  });

  it('defaults Meeting Details to This Month (G9) and lists the reports (G10)', async () => {
    const { unmount } = at('/safety/reports/meeting-details', <Safety />);
    await screen.findByRole('heading', { name: 'Meeting Details Report', level: 1 });
    expect(screen.getByLabelText('Template').value).toBe('All Meeting Details');
    expect(screen.getByDisplayValue('2026-12-01')).toBeTruthy();
    expect(screen.getByDisplayValue('2026-12-31')).toBeTruthy();
    unmount();
    at('/safety/reports', <Safety />);
    for (const r of ['Employee Metrics Report', 'Analytics', 'Meeting Details Report']) expect(await screen.findByRole('link', { name: r })).toBeTruthy();
  });

  it('adds an alert recipient to the setting (H1–H3, H6)', async () => {
    session.isAdmin = true; session.isOffice = true;
    data.setting = [];
    at('/safety/setup/alerts', <Safety />);
    await screen.findByRole('heading', { name: 'Alerts', level: 1 });
    for (const h of ['First Name', 'Last Name', 'Email', 'Phone', 'Incident Alerts', 'Near Miss Alerts', 'Observation Alerts', 'Inspection Alerts']) {
      expect(screen.getByRole('columnheader', { name: new RegExp(`^${h}`) })).toBeTruthy();
    }
    expect(screen.getByText('Recipients are saved. Automatic alert sending is not set up yet.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /New Recipient/ }));
    expect(await screen.findByText('Add New Recipient')).toBeTruthy();
    const save = screen.getByRole('button', { name: /Save/ });
    expect(save.disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Send Test Alert' }).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('First Name'), { target: { value: 'Dana' } });
    fireEvent.change(screen.getByLabelText('Last Name'), { target: { value: 'Ross' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'E-mail' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'E-mail' }), { target: { value: 'bad' } });
    fireEvent.click(save);
    expect(await screen.findByText('Enter a valid e-mail.')).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: 'E-mail' }), { target: { value: 'dana@theallen.com' } });
    fireEvent.click(save);
    await waitFor(() => expect(writes('setting', 'upsert')).toHaveLength(1));
    const up = writes('setting', 'upsert')[0].ops.find((o) => o[0] === 'upsert');
    expect(up[1].key).toBe('safety_alert_recipients');
    expect(up[1].value[0]).toMatchObject({ first_name: 'Dana', last_name: 'Ross', email: 'dana@theallen.com', email_on: true, jobs: 'all' });
    expect(up[2]).toMatchObject({ onConflict: 'key' });
    delete data.setting;
  });

  it('suggests employees by first name and fills the phone (H5)', async () => {
    session.isAdmin = true; session.isOffice = true;
    data.employee[0].phone = '8592707752';
    at('/safety/setup/alerts', <Safety />);
    fireEvent.click(await screen.findByRole('button', { name: /New Recipient/ }));
    fireEvent.change(await screen.findByLabelText('First Name'), { target: { value: 'To' } });
    fireEvent.click(await screen.findByRole('button', { name: /Reed, Tom|Tom Reed/ }));
    expect(screen.getByLabelText('Last Name').value).toBe('Reed');
    expect(screen.getByRole('textbox', { name: 'Text (SMS)' }).value).toBe('(859) 270-7752');
    delete data.employee[0].phone;
  });
});

