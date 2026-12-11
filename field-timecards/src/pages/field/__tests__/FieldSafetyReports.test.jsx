import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within, render } from '@testing-library/react';

const state = vi.hoisted(() => ({ tables: {}, session: null }));
vi.mock('../../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../../test/fakeDb.js');
  const db = makeFakeDb(state.tables);
  state.db = db;
  return { db, must: ({ data, error }) => { if (error) throw error; return data; }, friendly: (e) => String(e?.message || e), rpc: async () => null, configured: true };
});
vi.mock('../../../lib/session.jsx', () => ({ useSession: () => state.session, SessionProvider: ({ children }) => children }));

const kit = await import('./kit.jsx');
const { default: FieldApp } = await import('../FieldApp.jsx');
const { IncidentDetail } = await import('../../safety/Incidents.jsx');
const { INCIDENT_FORM_TYPES } = await import('../../../lib/fieldSafety.js');

const inserts = (table) => state.db.calls.filter((c) => c.table === table).flatMap((c) => c.ops.filter((o) => o[0] === 'insert').map((o) => o[1]));
const jpg = (n) => new File(['x'], `p${n}.jpg`, { type: 'image/jpeg' });

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  state.session = kit.session(kit.ME);
  state.db.calls.length = 0;
  kit.resetTables(state, [kit.card()]);
  kit.pickJob();
  Object.assign(state.tables, {
    safety_incident: [], safety_incident_collaborator: [], safety_observation: [],
    equipment: [{ equipment_no: 'EX210', description: 'Excavator' }],
    app_user: [{ email: kit.ME.email, display_name: 'Jason Ward' }],
  });
});

async function pickOption(name, option) {
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${name}: `) }));
  const sheet = screen.getAllByRole('dialog').pop();
  fireEvent.click(within(sheet).getByRole('button', { name: option }));
}

describe('Near Miss (D11)', () => {
  it('Send inserts one near_miss incident with the seven categories under details.near_miss', async () => {
    await kit.renderField('/field/near-miss', FieldApp);
    await screen.findByRole('heading', { name: 'Near Miss' });
    fireEvent.change(screen.getByLabelText('When did it happen?'), { target: { value: `${kit.today()}T09:30` } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Description' }), { target: { value: 'Loader backed toward the flagger' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Location' }), { target: { value: 'North haul road' } });
    expect(screen.getByRole('button', { name: 'Type: What kind of near miss was it?' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Probability: What are the odds of this occurring?' })).toBeTruthy();
    await pickOption('Type', 'Struck by');
    await pickOption('Severity', 'Medical treatment');
    await pickOption('Probability', 'Likely');
    await pickOption('Exposure', '2–5');
    await pickOption('Unsafe Act', 'Rushing');
    await pickOption('Unsafe Condition', 'Traffic');
    await waitFor(() => expect(screen.getByRole('button', { name: /^Equipment: / })).toBeTruthy());
    await pickOption('Equipment', 'EX210 Excavator');
    await pickOption('Action Taken', 'Stopped work');
    fireEvent.change(screen.getByRole('textbox', { name: 'Corrective Action' }), { target: { value: 'Added a spotter' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(inserts('safety_incident').length).toBe(1));
    const row = inserts('safety_incident')[0];
    expect(row).toMatchObject({ incident_type: 'near_miss', severity: 'recordable', location: 'North haul road', job_number: '100800', description: 'Loader backed toward the flagger' });
    expect(row.details.source).toBe('field_near_miss');
    expect(row.details.near_miss).toMatchObject({
      type: 'Struck by', severity: 'Medical treatment', probability: 'Likely', exposure: '2–5', unsafe_act: 'Rushing', unsafe_condition: 'Traffic',
      equipment: 'EX210 Excavator', action_taken: 'Stopped work', corrective_action: 'Added a spotter',
    });
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/field'));
  });

  it('the Photos counter stops at 15 and the photos go into photo_paths', async () => {
    await kit.renderField('/field/near-miss', FieldApp);
    const input = await screen.findByLabelText('Add photos');
    fireEvent.change(input, { target: { files: Array.from({ length: 10 }, (_, i) => jpg(i)) } });
    expect(screen.getByTestId('photo-count').textContent).toBe('Photos: 10/15');
    fireEvent.change(input, { target: { files: Array.from({ length: 10 }, (_, i) => jpg(i + 10)) } });
    expect(screen.getByTestId('photo-count').textContent).toBe('Photos: 15/15');
    expect(screen.getByText('Up to 15 photos')).toBeTruthy();
    expect(input.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('When did it happen?'), { target: { value: `${kit.today()}T09:30` } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Description' }), { target: { value: 'x' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Location' }), { target: { value: 'y' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(inserts('safety_incident').length).toBe(1));
    const paths = inserts('safety_incident')[0].photo_paths;
    expect(paths.length).toBe(15);
    expect(paths.every((p) => /^incidents\/[^/]+\/[^/]+\.jpg$/.test(p))).toBe(true);
  });

  it('a missing Description blocks Send', async () => {
    await kit.renderField('/field/near-miss', FieldApp);
    await screen.findByRole('heading', { name: 'Near Miss' });
    fireEvent.change(screen.getByLabelText('When did it happen?'), { target: { value: `${kit.today()}T09:30` } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Location' }), { target: { value: 'Pit' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText(/Describe what happened\./)).toBeTruthy();
    expect(inserts('safety_incident').length).toBe(0);
  });
});

describe('Incidents list (D12)', () => {
  beforeEach(() => {
    state.tables.safety_incident = [
      { id: 'i1', job_number: '100800', occurred_at: '2026-12-02T15:00:00Z', incident_type: 'injury', severity: 'minor', status: 'open', created_by: kit.ME.email, description: 'Cut hand on rebar' },
      { id: 'i2', job_number: '226436', occurred_at: '2026-12-03T15:00:00Z', incident_type: 'vehicle', severity: 'minor', status: 'locked', created_by: kit.ME.email, description: 'Truck mirror clipped' },
    ];
    state.tables.v_jobs = [{ job_number: '100800', job_name: 'Allenco Trucking' }, { job_number: '226436', job_name: 'US 60 Resurfacing' }];
  });

  it('two jobs make two group bars with ✓ Sent rows; Collapse All hides the rows', async () => {
    await kit.renderField('/field/incidents', FieldApp);
    const g1 = await screen.findByRole('region', { name: '100800 ALLENCO TRUCKING' });
    const g2 = screen.getByRole('region', { name: '226436 US 60 RESURFACING' });
    expect(within(g1).getByText('12/02/26')).toBeTruthy();
    expect(within(g1).getByText('Sent')).toBeTruthy();
    expect(within(g1).getByText('Recorded by: Jason Ward')).toBeTruthy();
    expect(within(g1).getByText('Cut hand on rebar')).toBeTruthy();
    expect(within(g2).getByText('Locked')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Collapse All' }));
    expect(screen.queryByText('Cut hand on rebar')).toBeNull();
    expect(screen.queryByText('Truck mirror clipped')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Expand All' }));
    expect(screen.getByText('Cut hand on rebar')).toBeTruthy();
  });

  it('Filters: choosing a type shows badge 1 and narrows the list', async () => {
    await kit.renderField('/field/incidents', FieldApp);
    await screen.findByText('Cut hand on rebar');
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    const sheet = screen.getByRole('dialog', { name: 'Filters' });
    fireEvent.click(within(within(sheet).getByRole('list', { name: 'Type' })).getByRole('button', { name: 'Vehicle' }));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }));
    expect(screen.getByTestId('filter-badge').textContent).toBe('1');
    expect(screen.queryByText('Cut hand on rebar')).toBeNull();
    expect(screen.getByText('Truck mirror clipped')).toBeTruthy();
  });

  it('tapping a locked report opens it read-only for its author', async () => {
    state.tables.safety_incident = (ops) => (ops.some((o) => o[0] === 'eq' && o[1] === 'id')
      ? [{ id: 'i2', job_number: '226436', occurred_at: '2026-12-03T15:00:00Z', incident_type: 'vehicle', severity: 'minor', status: 'locked', created_by: kit.ME.email, description: 'Truck mirror clipped', location: 'Gate', details: { address: { city: 'Winchester' } } }]
      : []);
    await kit.renderField('/field/incidents/i2', FieldApp);
    expect(await screen.findByText('This report is locked. Only safety can change it now.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'City' }).value).toBe('Winchester');
    expect(screen.getByRole('textbox', { name: 'City' }).disabled).toBe(true);
  });
});

describe('New Incident (D13–D15)', () => {
  it('required fields block Send', async () => {
    await kit.renderField('/field/incidents/new', FieldApp);
    fireEvent.click(await screen.findByRole('button', { name: 'Send' }));
    expect(await screen.findByText(/When did the incident happen\? What happened\? Where on the job site\?/)).toBeTruthy();
    expect(inserts('safety_incident').length).toBe(0);
  });

  it('Send writes the columns and details: address, contacts (PIC copied), forms, notes', async () => {
    await kit.renderField('/field/incidents/new', FieldApp);
    await screen.findByRole('heading', { name: 'New Incident' });
    const pills = () => screen.getByRole('navigation', { name: 'Notes, photos and attachments' });
    expect(within(pills()).getByRole('button', { name: /Notes/ })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('When did the incident happen?'), { target: { value: `${kit.today()}T07:15` } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Incident Description' }), { target: { value: 'Backhoe struck a water line' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Location' }), { target: { value: 'Station 12+50' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'City' }), { target: { value: 'Lexington' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'State' }), { target: { value: 'KY' } });
    await pickOption('Type', 'Property damage');
    // Contact Info
    fireEvent.click(screen.getByRole('tab', { name: 'Contact Info' }));
    expect(within(pills()).getByText(/Photos/)).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: 'Person in Charge Name' }), { target: { value: 'Jason Ward' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Person in Charge Phone' }), { target: { value: '859-555-0100' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Same as Person in Charge' }));
    expect(screen.getByRole('textbox', { name: 'Person Most Familiar Name' }).value).toBe('Jason Ward');
    expect(screen.getByRole('textbox', { name: 'Person Most Familiar Name' }).disabled).toBe(true);
    // Forms
    fireEvent.click(screen.getByRole('tab', { name: 'Forms' }));
    expect(within(pills()).getByText(/Attachments/)).toBeTruthy();
    expect(screen.getByText('No incident forms added')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add Form' }));
    const pop = screen.getByRole('dialog', { name: 'Add Form' });
    expect(within(pop).getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(within(within(pop).getByRole('list')).getAllByRole('button').map((b) => b.textContent)).toEqual(INCIDENT_FORM_TYPES.map((t) => t.label));
    expect(INCIDENT_FORM_TYPES.length).toBe(11);
    fireEvent.click(within(pop).getByRole('button', { name: 'Utility Strike' }));
    const card = screen.getByRole('region', { name: 'Utility Strike' });
    fireEvent.change(within(card).getByRole('textbox', { name: 'Locate ticket no.' }), { target: { value: 'KY811-4471' } });
    fireEvent.click(within(card).getByRole('checkbox', { name: 'Marked?' }));
    // Notes pill
    fireEvent.click(within(pills()).getByRole('button', { name: /Notes/ }));
    const notes = screen.getByRole('dialog', { name: 'Notes' });
    fireEvent.change(within(notes).getByRole('textbox', { name: 'New note' }), { target: { value: 'Water shut off at 7:40' } });
    fireEvent.click(within(notes).getByRole('button', { name: 'Add' }));
    fireEvent.click(within(notes).getByRole('button', { name: 'Close' }));
    expect(within(pills()).getByRole('button', { name: 'Notes (1)' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(inserts('safety_incident').length).toBe(1));
    const row = inserts('safety_incident')[0];
    expect(row).toMatchObject({ incident_type: 'property_damage', severity: 'minor', job_number: '100800', location: 'Station 12+50', description: 'Backhoe struck a water line' });
    expect(row.details.source).toBe('field_incident');
    expect(row.details.address).toMatchObject({ city: 'Lexington', state: 'KY', country: 'USA' });
    expect(row.details.person_in_charge).toEqual({ name: 'Jason Ward', phone: '859-555-0100', email: '' });
    expect(row.details.person_most_familiar).toEqual(row.details.person_in_charge);
    expect(row.details.same_as_pic).toBe(true);
    expect(row.details.forms).toHaveLength(1);
    expect(row.details.forms[0]).toMatchObject({ type: 'utility_strike', answers: { locate_ticket_no: 'KY811-4471', marked: true } });
    expect(row.details.notes).toHaveLength(1);
    expect(row.details.notes[0]).toMatchObject({ by: kit.ME.email, text: 'Water shut off at 7:40' });
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/field/incidents'));
  });

  it('Photos and Attachments pills hold files until Send, then store them', async () => {
    await kit.renderField('/field/incidents/new', FieldApp);
    await screen.findByRole('heading', { name: 'New Incident' });
    fireEvent.change(screen.getByLabelText('Add incident photos'), { target: { files: [jpg(1), jpg(2)] } });
    fireEvent.change(screen.getByLabelText('Add attachments'), { target: { files: [new File(['%PDF'], 'police.pdf', { type: 'application/pdf' })] } });
    expect(screen.getByText('Photos (2)')).toBeTruthy();
    expect(screen.getByText('Attachments (1)')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('When did the incident happen?'), { target: { value: `${kit.today()}T07:15` } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Incident Description' }), { target: { value: 'x' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Location' }), { target: { value: 'y' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(inserts('safety_incident').length).toBe(1));
    const row = inserts('safety_incident')[0];
    expect(row.photo_paths).toHaveLength(2);
    expect(row.details.attachments).toEqual([expect.objectContaining({ name: 'police.pdf', type: 'application/pdf' })]);
    expect(row.details.attachments[0].path).toMatch(/^incidents\/.+\.pdf$/);
  });
});

describe('Observations (D16)', () => {
  it('renders the observation form with the job preselected and sends it from the header', async () => {
    state.tables.safety_observation = (ops) => (ops.some((o) => o[0] === 'insert') ? [] : [{ id: 'o1', kind: 'hazard', body: 'Loose guardrail', job_number: '100800', observed_at: '2026-12-09T15:00:00Z' }]);
    await kit.renderField('/field/observations', FieldApp);
    expect(await screen.findByRole('heading', { name: 'Observations' })).toBeTruthy();
    expect(await screen.findByText('Loose guardrail')).toBeTruthy();
    const form = screen.getByRole('form', { name: 'Quick observation' });
    expect(within(form).queryByRole('heading', { name: 'Safety Observation' })).toBeNull();
    fireEvent.change(within(form).getByRole('textbox', { name: /Describe what you saw/ }), { target: { value: 'No hard hat at the screen' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(inserts('safety_observation').length).toBe(1));
    expect(inserts('safety_observation')[0]).toMatchObject({ job_number: '100800' });
    expect(inserts('safety_observation')[0].body).toMatch(/^No hard hat at the screen/);
  });
});

describe('desktop incident: Field details (additive)', () => {
  it('prints the details a Field App report saved; a report without details shows no block', () => {
    const me = { email: 'office@allen.test', isAdmin: false, isSafety: false };
    const inc = { id: 'i1', incident_type: 'near_miss', severity: 'minor', status: 'open', occurred_at: '2026-12-02T15:00:00Z', created_by: 'x@allen.test', description: 'd',
      details: { source: 'field_near_miss', near_miss: { type: 'Struck by', exposure: '2–5' }, address: { city: 'Lexington' } }, photo_paths: ['a.jpg'] };
    const { unmount } = render(<IncidentDetail inc={inc} me={me} collaborators={[]} onBack={() => {}} onChange={() => {}} />);
    const block = screen.getByRole('region', { name: 'Field details' });
    expect(within(block).getByText('type: Struck by; exposure: 2–5')).toBeTruthy();
    expect(within(block).getByText('city: Lexington')).toBeTruthy();
    expect(within(block).getByText('Photos:')).toBeTruthy();
    unmount();
    render(<IncidentDetail inc={{ ...inc, details: {}, photo_paths: [] }} me={me} collaborators={[]} onBack={() => {}} onChange={() => {}} />);
    expect(screen.queryByRole('region', { name: 'Field details' })).toBeNull();
  });
});
