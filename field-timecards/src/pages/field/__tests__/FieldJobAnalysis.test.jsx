import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within, render } from '@testing-library/react';
import { useState } from 'react';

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
const { default: FieldSplit, useMaster, FilterRow, MasterPicker } = await import('../../../components/field/FieldSplit.jsx');
const { FieldCtx } = await import('../../../components/field/context.js');

const P = (code, bq, bh, qty, hrs) => ({ job_number: '100800', code, description: `Code ${code}`, unit: 'TN', budget_qty: bq, budget_hours: bh, qty_to_date: qty, hours_to_date: hrs });
const R = (code, quantity, labor_hours) => ({ job_number: '100800', code, description: `Code ${code}`, unit: 'TN', quantity, labor_hours, work_date: kit.addDays(kit.today(), -1) });

function setTables() {
  kit.resetTables(state, []);
  Object.assign(state.tables, {
    v_cost_code_progress: [P('A', 100, 100, 40, 50), P('B', 100, 200, 50, 100), P('C', 10, 100, 10, 120)],
    v_production: [R('A', 40, 50), R('B', 10, 20), R('C', 1, 12)],
    v_foremen: [{ foreman_key: 'HINKLE', foreman_name: 'Philip Hinkle', email: 'ph@allen.test' }],
    v_cost_detail: [{ job_number: '100800', cost_code: 'A', line_type: 'labor', cost: 2500, hours: 50 }],
  });
}
const prodCalls = () => state.db.calls.filter((c) => c.table === 'v_production');
const gauge = (label) => screen.getByRole('figure', { name: new RegExp(`${label}$`) });

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  state.session = kit.session(kit.OFFICE);
  kit.pickJob();
  setTables();
});

describe('FieldSplit (C1)', () => {
  function Harness({ mode, layout = 'landscape' }) {
    const ctl = useMaster(mode);
    const [picked, setPicked] = useState(null);
    const [val, setVal] = useState('a');
    const master = picked
      ? <MasterPicker title="Things" options={[['a', 'Alpha'], ['b', 'Beta']]} value={val} onChange={setVal} onBack={() => setPicked(null)} />
      : <FilterRow label="Thing" value={val} onClick={() => setPicked('x')} />;
    return (
      <>
        <button type="button" onClick={ctl.toggle}>toggle</button>
        <FieldSplit ctl={ctl} masterTitle="Entries" master={master} detail={<p>the detail</p>} />
        <span data-testid="layout">{layout}</span>
      </>
    );
  }
  const withLayout = (layout, ui) => render(<FieldCtx.Provider value={{ layout, refreshedAt: Date.now(), refresh() {} }}>{ui}</FieldCtx.Provider>);

  it('pinned: both panes; the toggle hides and shows the list and is remembered', () => {
    withLayout('landscape', <Harness mode="pinned" />);
    expect(screen.getByRole('complementary', { name: 'Entries' })).toBeTruthy();
    expect(screen.getByText('the detail')).toBeTruthy();
    fireEvent.click(screen.getByText('toggle'));
    expect(screen.queryByRole('complementary', { name: 'Entries' })).toBeNull();
    expect(localStorage.getItem('taccon.field.master')).toBe('0');
  });

  it('drawer: hidden until toggled, closes on the scrim and on ✕', () => {
    withLayout('landscape', <Harness mode="drawer" />);
    expect(screen.queryByRole('complementary', { name: 'Entries' })).toBeNull();
    fireEvent.click(screen.getByText('toggle'));
    expect(screen.getByRole('complementary', { name: 'Entries' })).toBeTruthy();
    fireEvent.mouseDown(screen.getByTestId('master-scrim'));
    expect(screen.queryByRole('complementary', { name: 'Entries' })).toBeNull();
    fireEvent.click(screen.getByText('toggle'));
    fireEvent.click(screen.getByRole('button', { name: 'Close list' }));
    expect(screen.queryByRole('complementary', { name: 'Entries' })).toBeNull();
  });

  it('portrait turns a pinned list into a drawer', () => {
    withLayout('portrait', <Harness mode="pinned" />);
    expect(screen.queryByRole('complementary', { name: 'Entries' })).toBeNull();
  });

  it('a filter row pushes its picker; picking goes back with the new value', () => {
    withLayout('landscape', <Harness mode="pinned" />);
    fireEvent.click(screen.getByRole('button', { name: 'Thing: a' }));
    expect(screen.getByRole('listbox', { name: 'Things' })).toBeTruthy();
    fireEvent.click(screen.getByRole('option', { name: 'Beta' }));
    expect(screen.getByRole('button', { name: 'Thing: b' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Thing: b' }));
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    expect(screen.getByRole('button', { name: 'Thing: b' })).toBeTruthy();
  });
});

describe('Job Analysis (C2–C4)', () => {
  const open = async () => {
    await kit.renderField('/field/job-analysis', FieldApp);
    await waitFor(() => expect(screen.getByText('Viewing all 3')).toBeTruthy());
  };

  it('gauges and Performance Factor for the whole job', async () => {
    await open();
    expect(screen.getByRole('heading', { name: 'Job Analysis' })).toBeTruthy();
    // completed: (40 + 100 + 100) / 400 = 60 %; labor used: 270 / 400 = 67.5 %.
    expect(gauge('of job completed').getAttribute('aria-label')).toBe('60% of job completed');
    expect(gauge('of labor hours used').getAttribute('aria-label')).toBe('68% of labor hours used');
    expect(screen.getByText(/^Performance Factor:/)).toBeTruthy();
  });

  it('Date Range lists the eight presets in order; Last 7 Days refetches from today − 6', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Show list' }));
    const drawer = screen.getByRole('complementary', { name: 'Entries' });
    expect(within(drawer).getByText('FILTERED ENTRIES')).toBeTruthy();
    fireEvent.click(within(drawer).getByRole('button', { name: 'Date Range: Yesterday' }));
    const opts = within(drawer).getAllByRole('option').map((o) => o.textContent);
    expect(opts).toEqual(['Yesterday', 'Today', 'Last 7 Days', 'Last 30 Days', 'Last Week', 'This Week', 'To-Date', 'Custom']);
    const before = prodCalls().length;
    fireEvent.click(within(drawer).getByRole('option', { name: 'Last 7 Days' }));
    await waitFor(() => expect(prodCalls().length).toBeGreaterThan(before));
    const last = prodCalls().at(-1).ops;
    expect(last).toContainEqual(['gte', 'work_date', kit.addDays(kit.today(), -6)]);
    expect(last).toContainEqual(['lte', 'work_date', kit.today()]);
  });

  it('stepping to code 2 shows its numbers and Viewing 2 of 3', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Next cost code' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next cost code' }));
    expect(screen.getByText('Viewing 2 of 3')).toBeTruthy();
    expect(gauge('of job completed').getAttribute('aria-label')).toBe('50% of job completed');
    expect(gauge('of labor hours used').getAttribute('aria-label')).toBe('50% of labor hours used');
    expect(screen.getByRole('heading', { level: 2, name: /· B$/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next cost code' }));
    expect(screen.getByText('Viewing 3 of 3')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next cost code' }).disabled).toBe(true);
  });

  it('a filtered entry jumps to that code; the gear hides the cost code list', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Show list' }));
    fireEvent.click(within(screen.getByRole('list', { name: 'Filtered entries' })).getAllByRole('listitem')[2]);
    expect(screen.getByText('Viewing 3 of 3')).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Cost codes' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show by cost code' }));
    expect(screen.queryByRole('list', { name: 'Cost codes' })).toBeNull();
  });

  it('the office sees % of budget spent; a superintendent sees — and Office only', async () => {
    await open();
    expect(gauge('of budget spent').getAttribute('aria-label')).not.toMatch(/^—/);
    const costCalls = () => state.db.calls.filter((c) => c.table === 'v_cost_detail').length;
    const before = costCalls();
    state.session = kit.session({ ...kit.ME });
    state.tables.app_user_capability = [{ capability: 'superintendent' }];
    document.body.innerHTML = '';
    await kit.renderField('/field/job-analysis', FieldApp);
    await waitFor(() => expect(screen.getByText('Viewing all 3')).toBeTruthy());
    expect(gauge('of budget spent').getAttribute('aria-label')).toBe('— of budget spent');
    expect(screen.getByText('Office only')).toBeTruthy();
    expect(costCalls()).toBe(before);
  });

  it('opened from Time Card Review: the job and day come from the link', async () => {
    const d = kit.addDays(kit.today(), -3);
    await kit.renderField(`/field/job-analysis?job=226436&from=${d}&to=${d}`, FieldApp);
    await waitFor(() => expect(prodCalls().length).toBeGreaterThan(0));
    const ops = prodCalls().at(-1).ops;
    expect(ops).toContainEqual(['eq', 'job_number', '226436']);
    expect(ops).toContainEqual(['gte', 'work_date', d]);
  });
});
