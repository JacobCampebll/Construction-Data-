import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';

const state = vi.hoisted(() => ({ tables: {}, session: null, docs: [] }));
vi.mock('../../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../../test/fakeDb.js');
  const db = makeFakeDb(state.tables);
  state.db = db;
  return { db, must: ({ data, error }) => { if (error) throw error; return data; }, friendly: (e) => String(e?.message || e), rpc: async () => null, configured: true };
});
vi.mock('../../../lib/session.jsx', () => ({ useSession: () => state.session, SessionProvider: ({ children }) => children }));
vi.mock('../../../lib/files.js', async (orig) => ({ ...(await orig()), callFn: async () => ({ docs: state.docs }) }));

const kit = await import('./kit.jsx');
const { default: FieldApp } = await import('../FieldApp.jsx');
const { PC_TEMPLATE_DEFS } = await import('../../../lib/projectControls.js');

const T = (kind) => ({ id: `t-${kind}`, kind: 'other', name: PC_TEMPLATE_DEFS[kind].name, version: 1, active: true, fields: PC_TEMPLATE_DEFS[kind].fields });
const issue = (id, title, status = 'Open') => ({ id, template_id: 't-issue', kind: 'other', job_number: '100800', work_date: kit.today(), status: 'submitted', created_at: `2026-12-0${id}T00:00:00Z`, answers: { _pc: 'issue', title, status } });
const inserts = (table) => state.db.calls.filter((c) => c.table === table).flatMap((c) => c.ops.filter((o) => o[0] === 'insert').map((o) => o[1]));
const SUPER = { ...kit.ME, email: 'super@allen.test' };

function setTables({ templates = true, forms = [] } = {}) {
  kit.resetTables(state, []);
  Object.assign(state.tables, {
    safety_form_template: templates ? [T('issue'), T('rfi'), T('dig_permit')] : [],
    safety_form: forms,
    change_order: [{ id: 'co1', job_number: '100800', co_number: 3, title: 'Extra base rock', status: 'pending', tm_sheet_id: null, created_at: '2026-12-01T00:00:00Z' }],
    v_co_lines: [{ change_order_id: 'co1', line_type: 'material', amount: 1500, price_missing: false }],
    tm_rate_sheet: [{ id: 's1', is_default: true, material_markup_pct: 10 }],
  });
}
const main = () => document.querySelector('.fa-pc-main-pane');

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  state.session = kit.session(kit.OFFICE);
  state.docs = [];
  kit.pickJob();
  setTables();
});

describe('Project Controls (E1–E5)', () => {
  it('sidebar with the five sections; the rail keeps five named icon links', async () => {
    await kit.renderField('/field/project-controls', FieldApp);
    const side = await screen.findByRole('navigation', { name: 'Project Controls sections' });
    expect(within(side).getByRole('heading', { name: 'Project Controls' })).toBeTruthy();
    expect(within(side).getByText('ALLENCO TRUCKING')).toBeTruthy();
    expect(within(side).getByText('Issues')).toBeTruthy();
    expect(within(side).getByRole('link', { name: 'Issues' }).className).toContain('on');
    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    expect(localStorage.getItem('taccon.field.pcRail')).toBe('1');
    expect(within(side).queryByText('Issues')).toBeNull();
    const links = within(side).getAllByRole('link');
    expect(links.map((l) => l.getAttribute('aria-label'))).toEqual(['Issues', 'Potential Change Orders', 'RFIs', 'Submittals', 'Dig Permits']);
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toBeTruthy();
  });

  it('section routes switch the title; empty state "No Issues"', async () => {
    await kit.renderField('/field/project-controls', FieldApp);
    expect(await screen.findByText('No Issues')).toBeTruthy();
    expect(within(main()).getByRole('heading', { name: 'Issues' })).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: 'RFIs' }));
    expect(await within(main()).findByRole('heading', { name: 'RFIs' })).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toBe('/field/project-controls/rfis');
    expect(await screen.findByText('No RFIs')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add RFI' })).toBeTruthy();
  });

  it('+ Add Issue saves a safety_form tagged _pc issue on the job', async () => {
    state.session = kit.session(SUPER);
    state.tables.app_user_capability = [{ capability: 'superintendent' }];
    await kit.renderField('/field/project-controls/issues', FieldApp);
    fireEvent.click(await screen.findByRole('button', { name: 'Add Issue' }));
    const sheet = screen.getByRole('dialog', { name: 'Add Issue' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    expect(within(sheet).getByText('Fill in Title.')).toBeTruthy();
    fireEvent.change(within(sheet).getByRole('textbox', { name: 'Title *' }), { target: { value: 'Culvert washed out' } });
    fireEvent.change(within(sheet).getByRole('combobox', { name: 'Priority' }), { target: { value: 'High' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(inserts('safety_form')).toHaveLength(1));
    const row = inserts('safety_form')[0];
    expect(row).toMatchObject({ template_id: 't-issue', job_number: '100800', status: 'submitted', submitted_by: SUPER.email });
    expect(row.answers).toEqual({ title: 'Culvert washed out', priority: 'High', status: 'Open', _pc: 'issue' });
  });

  it('without templates: a superintendent is told to ask the office; the office sets them up', async () => {
    setTables({ templates: false });
    state.session = kit.session(SUPER);
    state.tables.app_user_capability = [{ capability: 'superintendent' }];
    await kit.renderField('/field/project-controls', FieldApp);
    expect(await screen.findByText('Ask the office to set up Project Controls.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add Issue' })).toBeNull();
    document.body.innerHTML = '';
    state.session = kit.session(kit.OFFICE);
    await kit.renderField('/field/project-controls', FieldApp);
    fireEvent.click(await screen.findByRole('button', { name: 'Set up Project Controls' }));
    await waitFor(() => expect(inserts('safety_form_template')).toHaveLength(1));
    expect(inserts('safety_form_template')[0].map((r) => r.name)).toEqual(['Project Controls · Issue', 'Project Controls · RFI', 'Project Controls · Dig Permit']);
  });

  it('Search and Open / All / Closed narrow the list', async () => {
    setTables({ forms: [issue('1', 'Culvert washed out'), issue('2', 'Fence down'), issue('3', 'Old culvert', 'Closed')] });
    await kit.renderField('/field/project-controls', FieldApp);
    const list = await screen.findByRole('list', { name: 'Issues' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search Issues' }), { target: { value: 'culvert' } });
    expect(within(screen.getByRole('list', { name: 'Issues' })).getAllByRole('listitem')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(within(screen.getByRole('list', { name: 'Issues' })).getAllByRole('listitem')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Closed' }));
    expect(within(screen.getByRole('list', { name: 'Issues' })).getByText('Old culvert')).toBeTruthy();
  });

  it('only the office edits an item after it is sent', async () => {
    setTables({ forms: [issue('1', 'Culvert washed out')] });
    state.session = kit.session(SUPER);
    state.tables.app_user_capability = [{ capability: 'pm' }];
    await kit.renderField('/field/project-controls', FieldApp);
    fireEvent.click(await screen.findByText('Culvert washed out'));
    const sheet = screen.getByRole('dialog', { name: 'Issue' });
    expect(within(sheet).queryByRole('button', { name: 'Save' })).toBeNull();
    expect(within(sheet).getByText('The office can change this after it is sent.')).toBeTruthy();
  });

  it('Potential Change Orders: the office sees totals, a PM sees no dollars', async () => {
    await kit.renderField('/field/project-controls/pcos', FieldApp);
    const list = await screen.findByRole('list', { name: 'Potential Change Orders' });
    expect(within(list).getByText('Extra base rock')).toBeTruthy();
    await waitFor(() => expect(within(list).getByText('$1,650.00')).toBeTruthy());
    document.body.innerHTML = '';
    state.session = kit.session(SUPER);
    state.tables.app_user_capability = [{ capability: 'pm' }];
    await kit.renderField('/field/project-controls/pcos', FieldApp);
    const l2 = await screen.findByRole('list', { name: 'Potential Change Orders' });
    expect(within(l2).getByText('Extra base rock')).toBeTruthy();
    expect(l2.textContent).not.toMatch(/\$/);
    fireEvent.click(within(l2).getByRole('button'));
    expect(screen.getByRole('dialog', { name: 'Change Order 3' }).textContent).not.toMatch(/\$/);
  });

  it('Submittals lists only Submittals documents; only the office can add', async () => {
    state.docs = [
      { id: 'd1', job_number: '100800', category: 'Submittals', name: 'Pipe shop drawing.pdf', url: 'https://files.example.org/1', size_bytes: 2048, created_at: '2026-12-02T00:00:00Z' },
      { id: 'd2', job_number: '100800', category: 'Plans', name: 'Plan sheet.pdf', url: 'https://files.example.org/2' },
      { id: 'd3', job_number: '100800', category: 'Permits', name: 'Dig ticket 811.pdf', url: 'https://files.example.org/3' },
    ];
    await kit.renderField('/field/project-controls/submittals', FieldApp);
    expect(await screen.findByText('Pipe shop drawing.pdf')).toBeTruthy();
    expect(screen.queryByText('Plan sheet.pdf')).toBeNull();
    expect(screen.getByRole('link', { name: /Pipe shop drawing/ }).getAttribute('href')).toBe('https://files.example.org/1');
    expect(screen.getByRole('button', { name: 'Add Submittal' })).toBeTruthy();
    document.body.innerHTML = '';
    state.session = kit.session(SUPER);
    state.tables.app_user_capability = [{ capability: 'superintendent' }];
    await kit.renderField('/field/project-controls/submittals', FieldApp);
    expect(await screen.findByText('Pipe shop drawing.pdf')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add Submittal' })).toBeNull();
    fireEvent.click(screen.getByRole('link', { name: 'Dig Permits' }));
    expect(await screen.findByText('Dig ticket 811.pdf')).toBeTruthy();
    expect(screen.getByText('PERMIT DOCUMENTS')).toBeTruthy();
  });

  it('a foreman without a manager capability is told who it is for', async () => {
    state.session = kit.session(kit.ME);
    await kit.renderField('/field/project-controls', FieldApp);
    expect(await screen.findByText(/office, project managers and superintendents/)).toBeTruthy();
  });
});
