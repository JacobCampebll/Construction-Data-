import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

const session = { weekStart: 1, isOffice: true, isAdmin: true, reload() {} };
const data = {
  v_production: [
    { id: 'p1', card_id: 'C1', job_number: '226436', job_name: 'US 60 Resurfacing', work_date: '2026-12-07', foreman_name: 'Tom Reed', status: 'approved', code: '572100', cost_code_id: 'CC1', description: 'Asphalt surface', unit: 'ton', quantity: 300, labor_hours: 40, equipment_hours: 20, internal_note: 'Lane 1', inspector_note: 'Passed density' },
    { id: 'p2', card_id: 'C2', job_number: '230001', job_name: 'KY 9 Milling', work_date: '2026-12-08', foreman_name: 'Ana Lopez', status: 'submitted', code: '1001', description: 'Milling', unit: 'sy', quantity: 1000, labor_hours: 20, equipment_hours: 10 },
  ],
  v_cost_code_progress: [
    { job_number: '226436', code: '572100', description: 'Asphalt surface', unit: 'ton', budget_qty: 1000, budget_hours: 100, qty_to_date: 300, hours_to_date: 40, pct_complete: 30, has_budget: true },
    { job_number: '230001', code: '1001', description: 'Milling', unit: 'sy', budget_qty: 4000, budget_hours: 100, qty_to_date: 1000, hours_to_date: 20, pct_complete: 25, has_budget: true },
  ],
  // Office cost lines (the fake database answers every query with all of them).
  v_cost_detail: [
    { card_id: 'C1', card_cost_code_id: 'p1', job_number: '226436', cost_code: '572100', line_type: 'labor', cost: 2000, hours: 40, status: 'approved' },
    { card_id: 'C1', card_cost_code_id: 'p1', job_number: '226436', cost_code: '572100', line_type: 'equipment', cost: 1000, hours: 20, status: 'approved' },
    { card_id: 'C1', card_cost_code_id: 'p1', job_number: '226436', cost_code: '572100', line_type: 'material', cost: 500, source_id: 'm1', status: 'approved' },
    { card_id: 'C2', card_cost_code_id: 'p2', job_number: '230001', cost_code: '1001', line_type: 'labor', cost: 800, hours: 20, status: 'submitted' },
  ],
  v_material_detail: [{ id: 'm1', card_id: 'C1', job_number: '226436', job_name: 'US 60 Resurfacing', work_date: '2026-12-07', foreman_name: 'Tom Reed', item: 'Asphalt', material_code: 'ASPH-1', cost_type: 'Supplies', quantity: 20, unit: 'ton', received_installed: 'installed', cost_code: '572100', cost_code_description: 'Asphalt surface' }],
  v_sub_detail: [{ id: 's1', card_id: 'C1', job_number: '226436', job_name: 'US 60 Resurfacing', work_date: '2026-12-07', foreman_name: 'Tom Reed', subcontractor: 'Stripe Co', description: 'Striping', quantity: 500, unit: 'lf', workers: 2, hours: 6, cost_code: '572100', cost_code_description: 'Asphalt surface' }],
  // Pass 3: hours (with a paid hour code), sign-offs and their audit trail.
  v_hours_detail: [
    { id: 'h1', card_id: 'C1', status: 'approved', work_date: '2026-12-07', job_number: '226436', job_name: 'US 60 Resurfacing', foreman_name: 'Tom Reed', row_type: 'employee', employee_id: 'E1', employee_no: '07345', employee_name: 'Correll, Richard', pay_class: 'OP1', cost_code: '572100', cost_code_description: 'Asphalt surface', is_hour_code: false, hours: 8 },
    { id: 'h2', card_id: 'C1', status: 'approved', work_date: '2026-12-07', job_number: '226436', job_name: 'US 60 Resurfacing', foreman_name: 'Tom Reed', row_type: 'employee', employee_id: 'E1', employee_no: '07345', employee_name: 'Correll, Richard', pay_class: 'OP1', cost_code: 'E0', cost_code_description: 'Paid leave', is_hour_code: true, hours: 2 },
    { id: 'q1', card_id: 'C1', status: 'approved', work_date: '2026-12-07', job_number: '226436', job_name: 'US 60 Resurfacing', foreman_name: 'Tom Reed', row_type: 'equipment', equipment_id: 'Q1', equipment_no: 'CH-1274', equipment_description: 'Komatsu PC290LCi-11 Excavator', cost_code: '572100', cost_code_description: 'Asphalt surface', is_hour_code: false, hours: 6 },
  ],
  hour_code: [{ code: 'E0', paid: true }],
  v_signoff_detail: [{ card_id: 'C1', job_number: '226436', job_name: 'US 60 Resurfacing', work_date: '2026-12-07', foreman_name: 'Tom Reed', status: 'approved', employee_id: 'E1', employee_no: '07345', employee_name: 'Correll, Richard', question_id: 'Q1', prompt: 'Did any of the employees on your crew report an injury today?', sort: 1, answer: 'yes' }],
  signoff_question: [{ id: 'Q1', prompt: 'Did any of the employees on your crew report an injury today?', sort: 1, active: true }],
  card_employee: [{ id: 'CE1', card_id: 'C1', employee_id: 'E1' }],
  card_signoff: [{ card_id: 'C1', card_employee_id: 'CE1', created_at: '2026-12-07T18:00:00Z' }],
  audit_log: [{ card_id: 'C1', at: '2026-12-07T19:00:00Z', table_name: 'card_hours', row_id: 'h1', action: 'update', before: { hours: 6, card_employee_id: 'CE1' }, after: { hours: 8, card_employee_id: 'CE1' } }],
  v_jobs: [
    { job_number: '226436', job_name: 'US 60 Resurfacing', completion_date: null },
    { job_number: '230001', job_name: 'KY 9 Milling', completion_date: null },
    { job_number: '240000', job_name: 'BOONESBORO QUARRY', completion_date: null },
  ],
  v_phase_budget: [{ job_number: '226436', phase: '999000 Traffic control', unit: '$', budget: 5000, used: 1200, remain: 3800, report_date: '2026-12-07' }],
  v_mmr_jobs: [{ job_number: '226436', job_name: 'US 60 Resurfacing', customer: 'KYTC', superintendent: 'Sam Hill', report_date: '2026-12-07' }],
  cost_code_tag: [{ cost_code_id: 'CC1', tag_id: 'T1' }],
  v_foremen: [{ foreman_key: 'tom', foreman_name: 'Tom Reed' }],
  tag: [{ id: 'T1', name: 'Paving', applies_to: 'any' }],
  v_tag_rollup: [
    { tag_id: 'T1', tag: 'Paving', tagged_by: 'cost_code', card_id: 'C1', card_cost_code_id: 'K1', job_number: '226436', job_name: 'US 60 Resurfacing', work_date: '2026-12-07', code: '572100', description: 'Asphalt surface', unit: 'ton', quantity: 300, labor_hours: 40, equipment_hours: 20 },
  ],
  v_tag_cost: [],
  tm_ticket: [{ id: 'tk1', ticket_number: '7', job_number: '226436', work_date: '2026-12-07', status: 'signed', change_order: { co_number: '2', title: 'Extra curb' } }],
  v_tm_ticket_lines: [
    { ticket_id: 'tk1', line_type: 'labor', total: 1200, price_missing: false },
    { ticket_id: 'tk1', line_type: 'equipment', total: 800.5, price_missing: false },
    { ticket_id: 'tk1', line_type: 'material', total: 99.5, price_missing: true },
  ],
  v_card_summary: [],
  // Only the "most recent day with cards" lookup finds a card; the report's own query finds none.
  time_card: (ops) => (ops.some((o) => o[0] === 'select' && o[1] === 'work_date') ? [{ work_date: '2026-12-08' }] : []),
};

vi.mock('../../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../../test/fakeDb.js');
  return { db: makeFakeDb(data), must: ({ data: d, error }) => { if (error) throw error; return d; }, friendly: (e) => String(e?.message || e), configured: true };
});
vi.mock('../../../lib/session.jsx', () => ({ useSession: () => session }));
vi.mock('../../../lib/pdf.js', () => ({ dailyReportPdf: vi.fn(), showPdf: vi.fn() }));

const { default: Reports } = await import('../../Reports.jsx');
const { VarianceChart, axisTicks, chartLayout } = await import('../production.jsx');
const { initialReportFilter, summarize, matchesPeople, UnitWarning, firstVisitOpen, markPanelSeen } = await import('../panel.jsx');
const { noCardsText, DailyJob, MEETING_LINK, INSPECTION_LINK } = await import('../daily.jsx');
const { dailyJobBlocks } = await import('../../../lib/reportCalc.js');
const { weekCell } = await import('../weekly.jsx');
const { historyFilter, historyRows, statusRows, mdy, HISTORY_OPTIONS } = await import('../history.jsx');
const { jobSummaryRows } = await import('../job.jsx');
const { costCodeSummaryRows } = await import('../pages.jsx');
const { default: PickTableModal } = await import('../../../components/hj/PickTableModal.jsx');
const { approvedStatuses } = await import('../pages.jsx');
const { tmReportRows } = await import('../tm.jsx');
const { loadTemplates, saveTemplate, deleteTemplate, templateValue, defaultTemplate, setDefaultTemplate, renameTemplate } = await import('../../../lib/templates.js');
const { ResultTable, money, numKind, codeHref } = await import('../kit.jsx');

function Where() {
  const l = useLocation();
  return <output data-testid="where">{l.pathname}{l.search}</output>;
}
const open = (path) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/reports" element={<Reports />} />
      <Route path="/reports/:slug" element={<Reports />} />
    </Routes>
    <Where />
  </MemoryRouter>,
);

beforeEach(() => { session.isOffice = true; window.history.replaceState(null, '', '/'); sessionStorage.clear(); });

describe('ready on first load (P0-09)', () => {
  const panelOpen = (c) => c.querySelector('.hj-filter-panel').className.includes('is-open');

  it('first visit per session opens the filter panel; the next visit does not', () => {
    const m = new Map();
    const store = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
    expect(firstVisitOpen('daily-report', store)).toBe(true);
    markPanelSeen('daily-report', store);
    expect(firstVisitOpen('daily-report', store)).toBe(false);
    expect(firstVisitOpen('', store)).toBe(false);
  });

  for (const slug of ['tm-report', 'daily-report', 'time-card-status', 'costs-by-tag', 'quantities-by-tag', 'signatures', 'employee-detail', 'equipment-detail', 'materials-and-subs']) {
    it(`${slug} opens its filter panel on the first visit`, () => {
      const first = open(`/reports/${slug}`);
      expect(panelOpen(first.container)).toBe(true);
      first.unmount();
      const again = open(`/reports/${slug}`);
      expect(panelOpen(again.container)).toBe(false);
    });
  }

  it('I1: the page makes room for the open filter panel and gives it back on close', () => {
    const { container } = open('/reports/tm-report');
    const page = container.querySelector('.hj-report-page');
    expect(panelOpen(container)).toBe(true);
    expect(page.className).toContain('hj-filter-open');
    fireEvent.click(container.querySelector('.hj-filter-x'));
    expect(page.className).not.toContain('hj-filter-open');
  });

  it('Daily Report with no cards names the day and offers the most recent day with cards', async () => {
    expect(noCardsText('2026-12-09', '2026-12-09')).toBe('No time cards on Wed 12/9');
    expect(noCardsText('2026-12-01', '2026-12-09')).toBe('No time cards for these filters');
    window.history.replaceState(null, '', '/reports/daily-report?from=2026-12-09&to=2026-12-09');
    open('/reports/daily-report?from=2026-12-09&to=2026-12-09');
    expect(await screen.findByText('No time cards on Wed 12/9.')).toBeTruthy();
    const link = await screen.findByRole('button', { name: 'Show most recent day with cards (Tue 12/8)' });
    fireEvent.click(link);
    await waitFor(() => expect(screen.queryByText('No time cards on Wed 12/9.')).toBeNull());
  });

  it('C8: Quantities By Tag lists every card × cost code row with its Setup Tags', async () => {
    const { container } = open('/reports/quantities-by-tag');
    expect(screen.queryByRole('combobox', { name: 'Tag', hidden: true })).toBeNull();
    expect([...container.querySelectorAll('.hj-filter-panel .hj-section-bar')].map((b) => b.textContent)).toEqual(['Date', 'Jobs', 'Foremen', 'Cost Codes']);
    const grid = await waitFor(() => { const g = container.querySelector('.hj-report-grid'); if (!g?.querySelector('tbody td a')) throw new Error('no rows'); return g; });
    const heads = [...grid.querySelectorAll('thead tr:nth-child(2) th')].map((t) => t.textContent.replace(/[↑↓]\d/g, ''));
    expect(heads).toEqual(['Date', 'Job Code', 'Foreman Code', 'Cost Code & Description', 'Quantity', 'Unit', 'Setup Tags', 'Transaction Tags', 'Internal Notes', 'Public Notes']);
    expect([...grid.querySelectorAll('.hj-band-row th')].map((t) => t.textContent).filter(Boolean)).toEqual(['Job', 'Foreman', 'Cost Code', 'Notes']);
    expect(within(grid).getByText('Paving')).toBeTruthy();
    expect(within(grid).getByText('572100: Asphalt surface')).toBeTruthy();
    expect(within(grid).getByText('Passed density')).toBeTruthy();
    // No Show Totals: quantities mix units (HeavyJob has none here).
    expect(within(grid).queryByRole('button', { name: /Show Totals/ })).toBeNull();
    expect(container.textContent).not.toMatch(/All tags/);
  });
});

describe('report filters', () => {
  it('starts from the preset and the URL', () => {
    const v = initialReportFilter('?job=226436&from=2026-12-05&to=2026-12-05', { preset: 'last7' }, 1, '2026-12-09');
    expect(v.date).toEqual({ preset: 'custom', from: '2026-12-05', to: '2026-12-05' });
    expect(v).toMatchObject({ jobs: 'custom', job: { job_number: '226436' }, jobList: [{ job_number: '226436' }], foremen: 'all', codes: 'all', scope: 'active' });
    // A7: Jobs start on Active when the link names no job; ?code= sets Cost Codes: Custom.
    expect(initialReportFilter('', { preset: 'last7' }, 1, '2026-12-09').jobs).toBe('active');
    expect(initialReportFilter('?code=572100', { preset: 'last7' }, 1, '2026-12-09')).toMatchObject({ codes: 'custom', codeText: '572100' });
    expect(initialReportFilter('', { preset: 'thisPayWeek' }, 1, '2026-12-09').date).toEqual({ preset: 'thisPayWeek', from: '2026-12-07', to: '2026-12-13' });
    expect(initialReportFilter('', { preset: 'today' }, 1, '2026-12-09').date).toMatchObject({ from: '2026-12-09', to: '2026-12-09' });
  });

  it('?employee= (Weekly Hours names) narrows reports that have an Employees section', () => {
    const v = initialReportFilter('?employee=1001&from=2026-11-30&to=2026-12-06', { preset: 'last7', value: { who: 'all' } }, 1, '2026-12-09');
    expect(v).toMatchObject({ who: 'custom', whoText: '1001', date: { from: '2026-11-30', to: '2026-12-06' } });
    expect(initialReportFilter('?employee=1001', { preset: 'last7' }, 1, '2026-12-09').who).toBeUndefined();
  });

  it('?foreman= (Daily Digest › View Daily Report) sets a custom foreman', () => {
    const v = initialReportFilter('?job=126425&from=2026-12-10&to=2026-12-10&foreman=Derrick%20Vaught', { preset: 'today' }, 1, '2026-12-10');
    expect(v).toMatchObject({ foremen: 'custom', foreman: 'Derrick Vaught', jobs: 'custom', job: { job_number: '126425' }, date: { preset: 'custom', from: '2026-12-10', to: '2026-12-10' } });
    expect(initialReportFilter('?job=1', { preset: 'today' }, 1, '2026-12-10')).toMatchObject({ foremen: 'all', foreman: '' });
  });

  it('summarizes what a report shows', () => {
    const line = summarize({ date: { preset: 'today', from: '2026-12-09', to: '2026-12-09' }, jobs: 'custom', job: { job_number: '226436', job_name: 'US 60' }, foremen: 'custom', foreman: 'Tom Reed', codes: 'custom', codeText: '5721' });
    expect(line[0]).toMatch(/^Today \(/);
    expect(line.slice(1)).toEqual(['Job 226436 US 60', 'Foreman Tom Reed', 'Cost codes 5721']);
    expect(summarize({ jobs: 'all' })).toEqual(['All jobs']);
    expect(summarize({ jobs: 'active' })).toEqual(['Active jobs']);
    expect(summarize({ jobs: 'custom', jobList: [{ job_number: '1' }, { job_number: '2' }] })).toEqual(['Jobs 1, 2']);
    expect(summarize({ jobs: 'active', foremen: 'custom', foremenList: ['A', 'B'] })).toEqual(['Active jobs', 'Foremen A, B']);
  });

  it('matches custom people filters by name or number', () => {
    expect(matchesPeople('reed, 2002', 'Reed, Tom', '1001')).toBe(true);
    expect(matchesPeople('2002', 'Lopez, Ana', '2002')).toBe(true);
    expect(matchesPeople('smith', 'Reed, Tom', '1001')).toBe(false);
    expect(matchesPeople('', 'x')).toBe(true);
  });

  it('maps Approved Yes / No / Both and the history form', () => {
    expect(approvedStatuses('yes')).toEqual(['approved', 'sent_to_payroll']);
    expect(approvedStatuses('no')).toEqual(['draft', 'submitted']);
    expect(approvedStatuses('both')).toBeNull();
    // F4: rejected and draft cards are always in Time Card History (no options for them).
    const f = historyFilter({ from: 'a', to: 'b', jobMode: 'pick', jobs: [{ job_number: '1' }], foremanMode: 'pick', foremen: ['F'], options: [] });
    expect(f).toMatchObject({ from: 'a', to: 'b', jobs: ['1'], foremen: ['F'], statuses: ['draft', 'submitted', 'approved', 'sent_to_payroll', 'rejected'] });
    expect(historyFilter({ from: 'a', to: 'b', jobMode: 'tag', jobs: [], foremanMode: 'all', foremen: [], options: ['revisions'] }, ['9']).jobs).toEqual(['9']);
  });

  it('shows the unit of measure warning', () => {
    render(<UnitWarning />);
    expect(screen.getByRole('note').textContent).toBe('▲ Quantity totals and subtotals may be incorrect if units of measure are different.');
  });
});

describe('variance chart', () => {
  it('lays out bars to fill the width, scrolling and rotating only below 44px a band', () => {
    const one = chartLayout(1, 1366);
    expect(one.width).toBe(1366);
    expect(one.rotate).toBe(false);
    expect(one.scrolls).toBe(false);
    expect(one.barW).toBe(56);
    const twelve = chartLayout(12, 1366);
    expect(twelve.rotate).toBe(false);
    expect(twelve.scrolls).toBe(false);
    const many = chartLayout(40, 1366);
    expect(many.band).toBe(44);
    expect(many.rotate).toBe(true);
    expect(many.scrolls).toBe(true);
    expect(many.width).toBeGreaterThan(1366);
  });

  it('one job: a centered bar in a full-width plot with both axis titles', () => {
    const { container } = render(<VarianceChart data={[{ job_number: '226436', job_name: 'US 60', expected: 40, actual: 60, variance: -20 }]} />);
    const svg = container.querySelector('svg');
    expect(svg.getAttribute('width')).toBe('100%');
    const bar = container.querySelector('rect.hj-bar');
    const [, , vbW] = svg.getAttribute('viewBox').split(' ').map(Number);
    const cx = Number(bar.getAttribute('x')) + Number(bar.getAttribute('width')) / 2;
    expect(Math.abs(cx - (78 + (vbW - 78 - 16) / 2))).toBeLessThan(1);
    // B4: "Variance (Expected - Actual)" with the unit; job labels at −45°.
    expect(screen.getByText('Variance (Expected - Actual) (hours)')).toBeTruthy();
    expect(screen.getByText('Jobs')).toBeTruthy();
    expect(container.querySelector('.hj-bar-label').getAttribute('transform')).toMatch(/^rotate\(-45 /);
  });

  it('draws a bar per job with rotated labels when crowded', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ job_number: `2300${String(i).padStart(2, '0')}`, expected: 30, actual: 25, variance: 5 }));
    const { container } = render(<VarianceChart data={[
      { job_number: '226436', job_name: 'US 60', expected: 40, actual: 50, variance: -10 },
      { job_number: '230001', job_name: 'KY 9', expected: 30, actual: 25, variance: 5 },
      ...many,
    ]} />);
    const bars = container.querySelectorAll('rect.hj-bar');
    expect(bars).toHaveLength(32);
    expect(bars[0].getAttribute('class')).toContain('neg');
    expect(bars[1].getAttribute('class')).toContain('pos');
    const labels = [...container.querySelectorAll('.hj-bar-label')];
    expect(labels.slice(0, 2).map((l) => l.textContent)).toEqual(['226436', '230001']);
    expect(labels[0].getAttribute('transform')).toMatch(/^rotate\(-45 /);
    expect(screen.getByText(/Expected − Actual by job/)).toBeTruthy();
  });

  it('explains an empty chart and picks round ticks', () => {
    render(<VarianceChart data={[]} />);
    expect(screen.getByText(/Nothing to chart/)).toBeTruthy();
    expect(axisTicks(-10, 5)).toEqual([-10, -5, 0, 5]);
  });
});

describe('report routes', () => {
  it('Production Analysis: title, Analyzing select, filter strip, chart above a banded grid', async () => {
    const { container } = open('/reports/production-analysis');
    expect(screen.getByRole('heading', { name: 'Production Analysis Report' })).toBeTruthy();
    const strip = container.querySelector('.hj-report-strip');
    expect([...strip.querySelectorAll('.hj-strip-label')].map((l) => l.textContent)).toEqual(['SEARCH', 'DATE RANGE', 'JOB(S)', 'MORE FILTERS']);
    // B4: M/D/YYYY - M/D/YYYY, capitalised jobs and the MORE FILTERS placeholder.
    expect(strip.textContent).toMatch(/\d{1,2}\/\d{1,2}\/\d{4} - \d{1,2}\/\d{1,2}\/\d{4}/);
    expect(strip.textContent).toContain('Active Jobs');
    expect(strip.textContent).toContain('Foreman, cost type, cost code…');
    const titleRow = container.querySelector('.hj-page-title-row');
    expect(titleRow.compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // B1: office starts on Total Cost and can pick every measure.
    const sel = screen.getByRole('combobox', { name: 'Analyzing' });
    expect(sel.value).toBe('total_cost');
    expect([...sel.options].map((o) => o.textContent)).toEqual(['Labor Hours', 'Total Cost', 'Labor Cost', 'Equipment Cost', 'Labor & Equipment Cost', 'Equipment Hours']);
    await waitFor(() => expect(container.querySelectorAll('rect.hj-bar')).toHaveLength(2));
    expect(screen.getByText('Variance (Expected - Actual) ($)')).toBeTruthy();
    const grid = container.querySelector('.hj-report-grid');
    expect([...grid.querySelectorAll('.hj-band-row th')].map((t) => t.textContent).filter(Boolean)).toEqual(['Job', 'Cost Code']);
    const heads = [...grid.querySelectorAll('thead tr:nth-child(2) th')].map((t) => t.textContent.replace(/[↑↓]\d/g, ''));
    expect(heads).toEqual(['Code', 'Description', 'Code', 'Description', 'Unit', 'Budgeted Quantity', 'Actual Quantity', 'Completion', 'Performance Factor', 'Expected', 'Actual', 'Variance']);
    // B2: worst first (Variance ascending); the cost code links to Cost Code Detail.
    expect(grid.querySelector('thead tr:nth-child(2) th:last-child').textContent).toBe('Variance↑1');
    const first = grid.querySelector('tbody tr');
    expect(first.textContent).toContain('572100');
    expect(first.textContent).toContain('$2,625.00');
    expect(first.textContent).toContain('$3,500.00');
    expect(first.querySelector('.neg').textContent).toBe('-$875.00');
    expect(within(first).getByRole('link', { name: '572100' }).getAttribute('href')).toContain('/reports/cost-code-detail?job=226436&code=572100');
    // B2 toolbar: columns, Show totals switch, DOWNLOAD and the ⋮ menu.
    expect(within(grid).getByRole('button', { name: 'Show/Hide Columns' })).toBeTruthy();
    expect(within(grid).getByRole('button', { name: /DOWNLOAD/ })).toBeTruthy();
    fireEvent.click(within(grid).getByRole('button', { name: 'More grid actions' }));
    expect(within(grid).getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Show/Hide Columns', 'Export to PDF']);
    fireEvent.click(within(grid).getByRole('switch'));
    expect(grid.querySelector('.hj-totals').textContent).toContain('$3,625.00');
    expect(grid.querySelector('.hj-totals').textContent).toContain('$4,300.00');
    // Chart bars follow the search box.
    fireEvent.change(container.querySelector('.hj-strip-input'), { target: { value: 'KY 9' } });
    expect(container.querySelectorAll('rect.hj-bar')).toHaveLength(1);
  });

  it('B1: the measure changes the chart, the columns and ?measure=; foremen see hours only', async () => {
    window.history.replaceState(null, '', '/reports/production-analysis');
    const { container, unmount } = open('/reports/production-analysis');
    await waitFor(() => expect(container.querySelectorAll('rect.hj-bar')).toHaveLength(2));
    fireEvent.change(screen.getByRole('combobox', { name: 'Analyzing' }), { target: { value: 'labor_hours' } });
    expect(window.location.search).toBe('?measure=labor_hours');
    await waitFor(() => expect(screen.getByText('Variance (Expected - Actual) (hours)')).toBeTruthy());
    const grid = container.querySelector('.hj-report-grid');
    expect(grid.querySelector('tbody tr').textContent).toContain('-10.00');
    fireEvent.change(screen.getByRole('combobox', { name: 'Analyzing' }), { target: { value: 'equipment_hours' } });
    expect(await screen.findByText('Expected equipment hours use job-to-date rates.')).toBeTruthy();
    unmount();
    window.history.replaceState(null, '', '/reports/production-analysis');
    session.isOffice = false;
    open('/reports/production-analysis');
    const sel = screen.getByRole('combobox', { name: 'Analyzing' });
    expect(sel.value).toBe('labor_hours');
    expect([...sel.options].map((o) => o.textContent)).toEqual(['Labor Hours', 'Equipment Hours']);
  });

  it('Production Analysis grid groups rows from the row-group bar (P2-05)', async () => {
    const { container } = open('/reports/production-analysis');
    await waitFor(() => expect(container.querySelectorAll('rect.hj-bar')).toHaveLength(2));
    const grid = container.querySelector('.hj-report-grid');
    expect(grid.querySelector('.hj-group-bar').textContent).toContain('Drag here to set row groups');
    fireEvent.change(within(grid).getByLabelText('Group rows by'), { target: { value: 'job_number' } });
    const groupRows = grid.querySelectorAll('tr.hj-group-row');
    expect(groupRows.length).toBeGreaterThan(0);
    fireEvent.click(within(grid).getAllByRole('button', { name: /Stop grouping by/ })[0]);
    expect(grid.querySelectorAll('tr.hj-group-row')).toHaveLength(0);
  });

  it('opens the filter panel from the strip', () => {
    const { container } = open('/reports/production-analysis');
    fireEvent.click(screen.getByRole('button', { name: /DATE RANGE/ }));
    const panel = container.querySelector('.hj-filter-panel');
    expect(panel.className).toContain('is-open');
    expect([...panel.querySelectorAll('.hj-section-bar')].map((b) => b.textContent)).toEqual(['Date', 'Jobs', 'Foremen', 'Cost Codes', 'Time Cards']);
  });

  it('sends old ?r= links to the new route, keeping the filters', async () => {
    open('/reports?r=production&job=226436&from=2026-12-05&to=2026-12-05');
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/reports/production-analysis?job=226436&from=2026-12-05&to=2026-12-05'));
  });

  it('lists every report on /reports', () => {
    open('/reports');
    expect(screen.getByRole('heading', { name: 'Reports' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Time Card History' }).getAttribute('href')).toBe('/reports/time-card-history');
    expect(screen.getByRole('link', { name: 'Summary' }).getAttribute('href')).toBe('/reports/cost-code-summary');
    expect(screen.getByRole('heading', { name: 'Allen Reports' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Schedule vs Cards' })).toBeTruthy();
  });

  it('keeps office reports from foremen', async () => {
    session.isOffice = false;
    open('/reports/costs-by-tag');
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/reports'));
    expect(screen.queryByRole('heading', { name: 'Allen Reports' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Quantities By Tag' })).toBeTruthy();
  });

  it('B9: End-Of-Job Review needs a job; Cost Codes and Estimates wait for one', () => {
    const { container } = open('/reports/end-of-job-review');
    const panel = container.querySelector('.hj-filter-panel');
    expect(panel.className).toContain('is-open');
    expect(panel.querySelector('.hj-filter-head').textContent).toBe('Filters');
    expect(within(panel).getByText('No Job Selected')).toBeTruthy();
    expect(within(panel).getByText('Job is required').tagName).toBe('EM');
    expect(within(panel).getByRole('button', { name: /Apply/ }).disabled).toBe(true);
    expect([...panel.querySelectorAll('.hj-section-bar')].map((b) => b.textContent)).toEqual(['Job', 'Cost Codes', 'Estimates']);
    const codes = [...panel.querySelectorAll('.hj-filter-section')][1];
    expect(codes.className).toContain('is-disabled');
    expect(codes.querySelector('fieldset').disabled).toBe(true);
    expect(within(codes).getByRole('radiogroup', { hidden: true }).textContent).toBe('AllBy Cost Code TagsCustom');
    expect(within(panel).getByText('Please select a job first.')).toBeTruthy();
    // Change job opens the Select Job list; picking a job unlocks the rest.
    fireEvent.click(within(panel).getByRole('button', { name: 'Change job ▾' }));
    expect(screen.getByRole('dialog', { name: 'Select Job' })).toBeTruthy();
  });

  it('End-Of-Job Review heading: just the code, no trailing colon, when the job has no description', async () => {
    // The fake answers every job with the same rows: blank out the names for this job.
    const mmr = data.v_mmr_jobs;
    data.v_mmr_jobs = [];
    try {
      window.history.replaceState(null, '', '/reports/end-of-job-review?job=TEST01');
      open('/reports/end-of-job-review?job=TEST01');
      const h = await screen.findByRole('heading', { name: 'TEST01' });
      expect(h.className).toContain('hj-eoj-title');
      expect(h.textContent).toBe('TEST01');
    } finally { data.v_mmr_jobs = mmr; }
  });

  it('B10–B16: End-Of-Job Review for a job: title, estimates, summary, chart, totals, by code, unmatched', async () => {
    window.history.replaceState(null, '', '/reports/end-of-job-review?job=226436');
    const { container } = open('/reports/end-of-job-review?job=226436');
    expect(await screen.findByRole('heading', { name: '226436: US 60 RESURFACING' })).toBeTruthy();
    const est = screen.getByRole('region', { name: 'Estimates' });
    expect(est.textContent).toContain('Setup cost-code budgets (2 codes)');
    expect(est.textContent).toContain('Monday Morning Report of');
    expect(est.textContent).not.toMatch(/HeavyBid/);
    const bar = screen.getByRole('group', { name: 'Summary' });
    expect([...bar.querySelectorAll('span')].map((x) => x.textContent).filter((t) => /^[A-Z ]+$/.test(t))).toEqual(['ESTIMATED COST', 'ACTUAL COST', 'VARIANCE']);
    expect(bar.textContent).toContain('$ 4,300.00');
    // B12: Estimated and Actual bars per cost type, a legend and the chart menu.
    expect(container.querySelectorAll('.hj-eoj-chart rect.hj-bar')).toHaveLength(12);
    expect(screen.getByLabelText('Legend').textContent).toBe('EstimatedActual');
    fireEvent.click(screen.getByRole('button', { name: 'Chart menu' }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Download PNG', 'Download CSV', 'Print chart']);
    // B13: six cost types and a Total.
    const totals = container.querySelector('.hj-eoj-totals');
    expect([...totals.querySelectorAll('tbody tr')].map((r) => r.querySelector('td').textContent)).toEqual(['Labor', 'Equipment', 'Material', 'Supplies', 'Subcontracts', 'Misc/Custom', 'Total']);
    expect([...totals.querySelectorAll('tbody tr')][3].textContent).toContain('$500.00');
    // B14 / B15 / B16.
    expect(screen.getByRole('heading', { name: 'By Cost Code' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Activities Without Matching Cost Codes' })).toBeTruthy();
    expect(container.textContent).toContain('999000 Traffic control');
    expect(container.querySelector('details.hj-report-more summary').textContent).toBe('Hours, sign-offs & MMR phases');
    expect(container.textContent).not.toMatch(/problem getting estimate/i);
  });

  it('Cost Code Detail and Materials and Subs carry the unit warning', () => {
    open('/reports/cost-code-detail');
    expect(screen.getByRole('note').textContent).toMatch(/units of measure/);
    expect(screen.getByRole('heading', { name: 'Cost Code Detail' })).toBeTruthy();
  });

  it('G13: Materials and Subs has one MATERIALS & SUBS section with three sub-groups', () => {
    const { container } = open('/reports/materials-and-subs');
    const bars = [...container.querySelectorAll('.hj-filter-panel .hj-section-bar')].map((b) => b.textContent);
    expect(bars).toEqual(['Date', 'Jobs', 'Foremen', 'Cost Codes', 'Materials & Subs']);
    for (const name of ['Materials', 'Subs', 'Custom Cost Type Items']) {
      expect(screen.getByRole('radiogroup', { name, hidden: true }).textContent, name).toBe('AllNoneCustom');
    }
  });

  it('D1: Daily Report OPTIONS read as HeavyJob\'s, Signatures off, Pictures under Diary', () => {
    const { container } = open('/reports/daily-report');
    const panel = container.querySelector('.hj-filter-panel');
    const opts = [...panel.querySelectorAll('.hj-daily-options label.hj-radio')].map((l) => l.textContent);
    expect(opts).toEqual(['Use Accounting Codes', 'Diary', 'Pictures', 'Time Card', 'Cost Code Notes', 'Matl-Sub-Exp', 'Signatures',
      'Include Schedules', 'Include Equipment', 'As Entered', 'After Labor', 'Show Costs', 'Show Expected Values']);
    expect([...panel.querySelectorAll('.hj-daily-options .hj-sublabel')].map((l) => l.textContent))
      .toEqual(['Entries', 'Time Card Options', 'Display Equipment', 'Cost and Analysis Options']);
    const box = (name) => within(panel).getByRole('checkbox', { name, hidden: true });
    expect([box('Diary').checked, box('Pictures').checked, box('Signatures').checked, box('Include Schedules').checked]).toEqual([true, true, false, true]);
    expect(within(panel).getByRole('combobox', { name: 'Image size', hidden: true }).textContent).toBe('ThumbnailSmallMediumLarge');
    fireEvent.click(box('Diary'));
    expect([box('Pictures').checked, box('Pictures').disabled]).toEqual([false, true]);
    expect(screen.getByRole('radiogroup', { name: 'Display Equipment', hidden: true }).textContent).toBe('As EnteredAfter Labor');
    // A20: the green print tab sits under the funnel; A6: no Template row.
    expect(screen.getByRole('button', { name: 'Print report' }).className).toContain('hj-print-handle');
    expect(screen.queryByRole('combobox', { name: 'Template' })).toBeNull();
  });

  it('D1: Show Costs is office only', () => {
    session.isOffice = false;
    const { container } = open('/reports/daily-report');
    const opts = [...container.querySelectorAll('.hj-daily-options label.hj-radio')].map((l) => l.textContent);
    expect(opts).not.toContain('Show Costs');
    expect(opts).toContain('Show Expected Values');
  });

  it('E3: Weekly has Employees with linked equipment, Equipment and OPTIONS', () => {
    const { container } = open('/reports/weekly');
    const bars = [...container.querySelectorAll('.hj-filter-panel .hj-section-bar')].map((b) => b.textContent);
    expect(bars).toEqual(['Date', 'Jobs', 'Foremen', 'Employees', 'Equipment', 'Options']);
    expect(screen.getByLabelText('Show linked equipment')).toBeTruthy();
    expect(screen.getByRole('radiogroup', { name: 'Equipment', hidden: true }).textContent).toBe('AllCustomNone');
    expect(screen.getByRole('radiogroup', { name: 'Sort by', hidden: true }).textContent).toBe('Name/DescriptionCode');
    const name = screen.getByRole('radiogroup', { name: 'Display name by', hidden: true });
    expect(name.textContent).toBe('First Name Last NameLast Name, First Name');
    expect(within(name).getByRole('radio', { name: 'Last Name, First Name', hidden: true }).checked).toBe(true);
    expect(screen.getByLabelText('Include hour codes').checked).toBe(true);
  });

  it('E9: Equipment Hours keeps "Include equipment without hours" inside EQUIPMENT; no Time Cards section', () => {
    const { container } = open('/reports/equipment-hours');
    const bars = [...container.querySelectorAll('.hj-filter-panel .hj-section-bar')].map((b) => b.textContent);
    expect(bars).toEqual(['Date', 'Jobs', 'Foremen', 'Equipment']);
    const section = [...container.querySelectorAll('.hj-filter-section')].find((x) => x.textContent.startsWith('Equipment'));
    expect(within(section).getByLabelText('Include equipment without hours')).toBeTruthy();
    expect(within(section).getByRole('radiogroup', { name: 'Equipment', hidden: true }).textContent).toBe('AllActiveCustom');
  });

  it('Signatures and detail reports use the HeavyJob filters', () => {
    const { container, unmount } = open('/reports/signatures');
    expect(screen.getByRole('radiogroup', { name: 'Include', hidden: true }).textContent).toBe('SignedUnsignedBoth');
    expect(screen.getByRole('radiogroup', { name: 'Employees', hidden: true }).textContent).toBe('AllActiveCustom');
    // G9: Include sits under OPTIONS and starts on Signed.
    expect(within(screen.getByRole('radiogroup', { name: 'Include', hidden: true })).getByRole('radio', { name: 'Signed', hidden: true }).checked).toBe(true);
    expect([...container.querySelectorAll('.hj-filter-panel .hj-section-bar')].map((b) => b.textContent)).toEqual(['Date', 'Foremen', 'Employees', 'Options']);
    unmount();
    const r = open('/reports/employee-detail');
    expect(screen.getByRole('radiogroup', { name: 'Approved', hidden: true }).textContent).toBe('ApprovedYesNoBoth');
    expect(screen.getByRole('radiogroup', { name: 'Reviewed', hidden: true }).textContent).toBe('ReviewedYesNoBoth');
    expect([...r.container.querySelectorAll('.hj-filter-panel .hj-section-bar')].map((b) => b.textContent)).toEqual(['Date', 'Jobs', 'Foremen', 'Employees', 'Cost Codes', 'Status']);
    void container;
  });

  it('Time Card Status offers the payroll revision option', () => {
    open('/reports/time-card-status');
    expect(screen.getByLabelText('Only time cards revised since being sent to payroll')).toBeTruthy();
  });

  it('Time Card History of Changes is a full-page form', () => {
    open('/reports/time-card-history');
    const form = screen.getByRole('form', { name: 'Time Card History of Changes' });
    expect(within(form).getByRole('group', { name: 'Date range' }).textContent).toBe('This Pay WeekLast Pay WeekThis MonthLast MonthCustom');
    expect(within(form).getByLabelText('FROM')).toBeTruthy();
    expect(within(form).getByLabelText('TO')).toBeTruthy();
    expect(within(form).getByRole('radiogroup', { name: 'Jobs', hidden: true }).textContent).toBe('All jobsSelect individual jobsSelect jobs by tag');
    expect(within(form).getByRole('radiogroup', { name: 'Foremen', hidden: true }).textContent).toBe('All foremenSelect individual foremen');
    fireEvent.click(within(form).getByRole('button', { name: 'Last Month' }));
    expect(within(form).getByRole('button', { name: 'Last Month' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(form).getByLabelText('Select jobs by tag'));
    expect(within(form).getByRole('combobox', { name: 'Job tag' })).toBeTruthy();
    expect(within(form).getByRole('button', { name: 'CREATE REPORT' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Open filters/ })).toBeNull();
  });

  it('Schedule vs Cards stays as its own report', () => {
    open('/reports/schedule-vs-cards');
    expect(screen.getByRole('heading', { name: 'Schedule vs Cards' })).toBeTruthy();
  });
});

describe('T&M Report (P1-15)', () => {
  it('rolls ticket lines up into labor, equipment and total dollars', () => {
    const [r] = tmReportRows(data.tm_ticket, data.v_tm_ticket_lines);
    expect(r.labor).toBe(1200);
    expect(r.equipment).toBe(800.5);
    expect(r.material).toBe(99.5);
    expect(r.total).toBe(2100);
    expect(r.missing).toBe(1);
    expect(r.co).toBe('2 Extra curb');
  });

  it('opens from Reports with the filter panel and the report grid toolbar', async () => {
    const { container } = open('/reports/tm-report');
    expect(container.querySelector('.hj-filter-panel').className).toContain('is-open');
    const grid = await waitFor(() => { const g = container.querySelector('.hj-report-grid'); if (!g?.querySelector('tbody tr')) throw new Error('no rows'); return g; });
    expect(grid.querySelector('tbody tr').textContent).toContain('$2,100.00');
    expect(within(grid).getByRole('button', { name: 'Export' })).toBeTruthy();
  });

  it('is office only', () => {
    session.isOffice = false;
    open('/reports/tm-report');
    expect(screen.getByTestId('where').textContent).toBe('/reports');
  });
});

describe('Report templates (P2-06)', () => {
  const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

  it('saves, lists and deletes per-report templates', () => {
    const s = store();
    expect(loadTemplates('daily-report', s)).toEqual({});
    saveTemplate('daily-report', 'My jobs', { jobs: 'custom', job: { job_number: '1' } }, s);
    expect(Object.keys(loadTemplates('daily-report', s))).toEqual(['My jobs']);
    expect(loadTemplates('weekly', s)).toEqual({});
    deleteTemplate('daily-report', 'My jobs', s);
    expect(loadTemplates('daily-report', s)).toEqual({});
  });

  it('a saved preset is worked out again on the day it is used', () => {
    const v = templateValue({ date: { preset: 'last7', from: '2020-01-01', to: '2020-01-07' } }, '2026-12-10');
    expect(v.date).toEqual({ preset: 'last7', from: '2026-12-04', to: '2026-12-10' });
    const c = templateValue({ date: { preset: 'custom', from: '2026-01-01', to: '2026-01-02' } }, '2026-12-10');
    expect(c.date.from).toBe('2026-01-01');
  });

  it('the Template row saves the current filters and picks them back', () => {
    localStorage.clear();
    open('/reports/time-card-status');
    fireEvent.click(screen.getByRole('button', { name: 'Save template' }));
    fireEvent.change(screen.getByLabelText('Template name'), { target: { value: 'Mine' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect([...screen.getByRole('combobox', { name: 'Template' }).options].map((o) => o.textContent)).toContain('Mine');
    expect(screen.getByRole('button', { name: 'Shared template' }).disabled).toBe(true);
    localStorage.clear();
  });
});

// ---------------------------------------------------------------------------
// Reports Pass 1 — Section A: navigation, filters and the shared grid shell
// ---------------------------------------------------------------------------
describe('Section A: shared report shell', () => {
  const bars = (c) => [...c.querySelectorAll('.hj-filter-panel .hj-section-bar')].map((b) => b.textContent);

  it('A6: no Template row on the print-style and special reports', () => {
    for (const slug of ['production-analysis', 'end-of-job-review', 'daily-report', 'weekly', 'time-card-history']) {
      const r = open(`/reports/${slug}`);
      expect(screen.queryByRole('combobox', { name: 'Template' }), slug).toBeNull();
      r.unmount();
    }
    for (const slug of ['job-summary', 'cost-code-summary', 'employee-hours', 'time-card-status', 'signatures', 'materials-and-subs']) {
      const r = open(`/reports/${slug}`);
      expect(screen.getByRole('combobox', { name: 'Template' }), slug).toBeTruthy();
      r.unmount();
    }
  });

  it('A7: Jobs is Active / By Job Tags / Custom, Active by default; Signatures has no Jobs section', () => {
    const { container, unmount } = open('/reports/job-summary');
    const jobs = screen.getByRole('radiogroup', { name: 'Jobs', hidden: true });
    expect(jobs.textContent).toBe('ActiveBy Job TagsCustom');
    expect(within(jobs).getByRole('radio', { name: 'Active', hidden: true }).checked).toBe(true);
    fireEvent.click(within(jobs).getByRole('radio', { name: 'By Job Tags', hidden: true }));
    expect(screen.getByRole('group', { name: 'Job tags', hidden: true })).toBeTruthy();
    fireEvent.click(within(jobs).getByRole('radio', { name: 'Custom', hidden: true }));
    expect(container.querySelector('.hj-job-chips')).toBeTruthy();
    unmount();
    const sig = open('/reports/signatures');
    expect(bars(sig.container)).not.toContain('Jobs');
  });

  it('A9: Cost Code Summary keeps "Include all active cost codes" inside Cost Codes; End-Of-Job adds By Cost Code Tags', () => {
    const { container, unmount } = open('/reports/cost-code-summary');
    expect(bars(container)).toEqual(['Date', 'Jobs', 'Cost Codes']);
    const section = [...container.querySelectorAll('.hj-filter-section')].find((x) => x.textContent.startsWith('Cost Codes'));
    expect(within(section).getByLabelText('Include all active cost codes', { selector: 'input' })).toBeTruthy();
    unmount();
    const eoj = open('/reports/end-of-job-review');
    expect(screen.getByRole('radiogroup', { name: 'Cost Codes', hidden: true }).textContent).toBe('AllBy Cost Code TagsCustom');
    // A20: End-Of-Job's drawer has the solid "Filters" title bar.
    expect(eoj.container.querySelector('.hj-filter-head').textContent).toBe('Filters');
  });

  it('A11: Foremen Custom is a checklist', () => {
    open('/reports/cost-code-detail');
    const foremen = screen.getByRole('radiogroup', { name: 'Foremen', hidden: true });
    fireEvent.click(within(foremen).getByRole('radio', { name: 'Custom', hidden: true }));
    return waitFor(() => expect(screen.getByRole('checkbox', { name: 'Tom Reed', hidden: true })).toBeTruthy());
  });

  it('A10: weekly reports stack the date preset; others keep one row', () => {
    const a = open('/reports/employee-hours');
    expect(a.container.querySelector('.hj-date-row').className).toContain('stacked');
    a.unmount();
    const b = open('/reports/cost-code-detail');
    expect(b.container.querySelector('.hj-date-row').className).not.toContain('stacked');
    expect(screen.getByRole('button', { name: 'Pick From date', hidden: true })).toBeTruthy();
  });

  it('A12: ResultTable renders the HeavyJob toolbar in order, with search, for 5 rows', () => {
    const list = Array.from({ length: 5 }, (_, i) => ({ id: i, code: `C${i}`, hours: i + 1, quantity: 1.5 }));
    const { container } = render(
      <MemoryRouter><ResultTable rows={list} columns={[{ key: 'code', label: 'Code' }, { key: 'quantity', label: 'Qty', num: true, total: 'sum' }, { key: 'hours', label: 'Hours', num: true, total: 'sum' }]} name="t" /></MemoryRouter>,
    );
    const bar = container.querySelector('.hj-report-tools');
    expect(within(bar).getAllByRole('button').map((b) => b.getAttribute('aria-label') || b.textContent)).toEqual(['Show Totals', 'Expand All', 'Collapse All', 'Export', 'Copy rows']);
    expect(within(bar).getByRole('searchbox', { name: 'Search' })).toBeTruthy();
    expect(container.querySelectorAll('tbody tr')).toHaveLength(5);
    expect(container.querySelector('.hj-group-hint').textContent).toBe('Drag a column header here to group by that column');
    // A19: quantities print 3 decimals, hours 2.
    expect(container.querySelector('tbody tr').textContent).toBe('C01.5001.00');
  });

  it('A21: pages only past 1000 rows', () => {
    const many = (n) => Array.from({ length: n }, (_, i) => ({ id: i, code: `C${i}` }));
    const a = render(<MemoryRouter><ResultTable rows={many(1000)} columns={[{ key: 'code', label: 'Code' }]} name="t" /></MemoryRouter>);
    expect(a.container.querySelector('.hj-pager')).toBeNull();
    a.unmount();
    const b = render(<MemoryRouter><ResultTable rows={many(1001)} columns={[{ key: 'code', label: 'Code' }]} name="t" /></MemoryRouter>);
    expect(b.container.querySelector('.hj-pager')).toBeTruthy();
  });

  it('A19: money, number kinds and cost code links', () => {
    expect(money(1906.69)).toBe('$1,906.69');
    expect(money(-2432.96)).toBe('-$2,432.96');
    expect(money('')).toBe('');
    expect(numKind({ key: 'period_qty' })).toBe('qty');
    expect(numKind({ key: 'crew' })).toBe('int');
    expect(numKind({ key: 'hours' })).toBe('num');
    expect(codeHref('226436', '572100', { from: '2026-12-01', to: '2026-12-07' })).toBe('/reports/cost-code-detail?job=226436&code=572100&from=2026-12-01&to=2026-12-07');
  });

  it('A18: grid reports have no headline tiles; the filter line links back to the filters', async () => {
    const { container } = open('/reports/employee-detail');
    expect(container.querySelector('.stats')).toBeNull();
    const link = within(container.querySelector('.hj-report-filters')).getByRole('button', { name: 'Change filters' });
    expect(link.className).toContain('hj-text-link');
    expect(container.querySelector('.hj-report-filters').textContent).toContain('Active jobs');
  });

  it('F1: Time Card Status is flat with HeavyJob\'s columns; no Group by selects remain', async () => {
    const { container } = open('/reports/time-card-status');
    expect(screen.queryByRole('combobox', { name: 'Group by' })).toBeNull();
    const grid = await waitFor(() => { const g = container.querySelector('.hj-report-grid'); if (!g) throw new Error('no grid'); return g; });
    expect(grid.querySelector('.hj-group-chip')).toBeNull();
    expect([...grid.querySelectorAll('.hj-band-row th')].map((t) => t.textContent).filter(Boolean)).toEqual(['Job', 'Foreman', 'Payroll Sent', 'Last Changed', 'Approved', 'Rejected']);
    const heads = [...grid.querySelectorAll('thead tr:nth-child(2) th')].map((t) => t.textContent.replace(/[↑↓]\d/g, ''));
    expect(heads).toEqual(['Code', 'Description', 'Name', 'Date', 'Revision', 'Date', 'User', 'Date', 'User', 'Date', 'User', 'Date']);
    expect(within(grid).queryByRole('button', { name: /Show Totals/ })).toBeNull();
  });
});

describe('Section A: templates (A5)', () => {
  const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };

  it('keeps a per-user default template that follows renames and deletes', () => {
    const s = store();
    saveTemplate('weekly', 'Mine', { jobs: 'active' }, s);
    expect(defaultTemplate('weekly', s)).toBe('');
    setDefaultTemplate('weekly', 'Mine', s);
    expect(defaultTemplate('weekly', s)).toBe('Mine');
    renameTemplate('weekly', 'Mine', 'Ours', s);
    expect(defaultTemplate('weekly', s)).toBe('Ours');
    deleteTemplate('weekly', 'Ours', s);
    expect(defaultTemplate('weekly', s)).toBe('');
  });

  it('label above, Default when none, ☆ / 🌐 / ⚙ group, gear menu, default applied on open', () => {
    localStorage.clear();
    saveTemplate('time-card-status', 'Approved only', { date: { preset: 'last7' }, jobs: 'active', options: ['revised'] });
    const { unmount, container } = open('/reports/time-card-status');
    const select = screen.getByRole('combobox', { name: 'Template' });
    expect(select.value).toBe('');
    expect(select.options[0].textContent).toBe('Default');
    expect(within(container.querySelector('.hj-template-bar')).getByText('Template').tagName).toBe('LABEL');
    const group = screen.getByRole('group', { name: 'Template actions' });
    expect(within(group).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Save template', 'Shared template', 'Template options']);
    expect(screen.getByRole('button', { name: 'Shared template' }).title).toBe('Shared templates are not available yet');
    fireEvent.change(select, { target: { value: 'Approved only' } });
    fireEvent.click(screen.getByRole('button', { name: 'Template options' }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Save as…', 'Rename', 'Set as my default', 'Delete']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Set as my default' }));
    expect(screen.getByRole('button', { name: 'Save template' }).className).toContain('on');
    unmount();
    open('/reports/time-card-status');
    expect(screen.getByRole('combobox', { name: 'Template' }).value).toBe('Approved only');
    fireEvent.click(screen.getByRole('button', { name: 'Open filters' }));
    expect(screen.getByLabelText('Only time cards revised since being sent to payroll').checked).toBe(true);
    localStorage.clear();
  });
});

// Guardrail: Production Analysis carries none of HeavyJob's assistant features.
describe('B3 guard: no assistant features on Production Analysis', () => {
  it('renders none of "AI", "Root Cause", "AI Settings"', async () => {
    const { container } = open('/reports/production-analysis');
    await waitFor(() => expect(container.querySelectorAll('rect.hj-bar')).toHaveLength(2));
    const text = document.body.textContent;
    expect(text).not.toMatch(/\bAI\b/);
    expect(text).not.toMatch(/Root Cause/i);
    expect(text).not.toMatch(/AI Settings/i);
    expect(container.querySelector('[title*="AI"], [aria-label*="AI"]')).toBeNull();
  });

  it('B3: with sample rows, in every measure: no Root Cause banner, no settings button, no ✦ marks', async () => {
    const { container } = open('/reports/production-analysis');
    await waitFor(() => expect(container.querySelectorAll('.hj-report-grid tbody tr').length).toBeGreaterThan(0));
    for (const m of ['total_cost', 'labor_hours', 'labor_cost', 'equipment_cost', 'labor_equipment_cost', 'equipment_hours']) {
      fireEvent.change(screen.getByRole('combobox', { name: 'Analyzing' }), { target: { value: m } });
      // eslint-disable-next-line no-await-in-loop
      await waitFor(() => expect(container.querySelectorAll('.hj-report-grid tbody tr').length).toBeGreaterThan(0));
      const text = document.body.textContent;
      expect(text).not.toMatch(/root cause/i);
      expect(text).not.toMatch(/\bAI\b/);
      expect(text).not.toMatch(/ai settings/i);
      expect(text).not.toMatch(/[✦✧✨]/);
    }
  });
});

// ---------------------------------------------------------------------------
// Reports Pass 2: Job, Cost Code and Time Card reports (Sections B, C, F)
// ---------------------------------------------------------------------------
describe('Section B: Job Reports', () => {
  it('B5/B6: Job Summary is one row per job, every Active job included at $0', async () => {
    const { container } = open('/reports/job-summary');
    const grid = await waitFor(() => { const g = container.querySelector('.hj-report-grid'); if ((g?.querySelectorAll('tbody tr').length || 0) < 3) throw new Error('rows'); return g; });
    expect([...grid.querySelectorAll('.hj-band-row th')].map((t) => t.textContent).filter(Boolean)).toEqual(['Total All Cost']);
    const heads = [...grid.querySelectorAll('thead tr:nth-child(2) th')].map((t) => t.textContent.replace(/[↑↓]\d/g, ''));
    expect(heads).toEqual(['Job Code', 'Job Description', 'Budgeted', 'Expected', 'Actual', 'Variance', 'Total Complete Cost']);
    expect(grid.querySelector('thead tr:nth-child(2) th').textContent).toBe('Job Code↑1');
    const rows = [...grid.querySelectorAll('tbody tr')].map((r) => [...r.querySelectorAll('td')].map((td) => td.textContent));
    // 226436: budget 100 h × $87.50 = $8,750; expected 30 h × $87.50 = $2,625; actual $3,500.
    expect(rows[0]).toEqual(['226436', 'US 60 Resurfacing', '$8,750.00', '$2,625.00', '$3,500.00', '-$875.00', '30.00%']);
    expect(rows[2]).toEqual(['240000', 'BOONESBORO QUARRY', '$0.00', '$0.00', '$0.00', '$0.00', '0.00%']);
    // B7: the job code opens TACCon's per-job detail.
    expect(within(grid).getByRole('link', { name: '226436' }).getAttribute('href')).toMatch(/^\/reports\/job-summary\?job=226436&view=detail/);
  });

  it('B5: foremen see the band in labor hours', () => {
    const rows = jobSummaryRows({ prod: data.v_production, progress: data.v_cost_code_progress, jobs: ['226436', '230001', '240000'], names: new Map([['240000', 'BOONESBORO QUARRY']]), money: false });
    expect(rows.find((r) => r.job_number === '226436')).toMatchObject({ budgeted: 100, expected: 30, actual: 40, variance: -10, complete: 30 });
    expect(rows.find((r) => r.job_number === '240000')).toMatchObject({ job_name: 'BOONESBORO QUARRY', budgeted: 0, actual: 0, complete: 0 });
  });

  it('B7: the drill-down shows the per-job detail with a way back', async () => {
    window.history.replaceState(null, '', '/reports/job-summary?job=226436&view=detail&from=2026-12-01&to=2026-12-07');
    open('/reports/job-summary?job=226436&view=detail&from=2026-12-01&to=2026-12-07');
    expect(screen.getByRole('link', { name: '‹ Back to Job Summary' }).getAttribute('href')).toBe('/reports/job-summary?from=2026-12-01&to=2026-12-07');
    expect(await screen.findByRole('heading', { name: 'Production by cost code' })).toBeTruthy();
  });

  it('B8: Job Summary filters are Date and Jobs', () => {
    const { container } = open('/reports/job-summary');
    expect([...container.querySelectorAll('.hj-filter-panel .hj-section-bar')].map((b) => b.textContent)).toEqual(['Date', 'Jobs']);
  });
});

describe('Section C: Cost Code Reports', () => {
  // The header row: the first thead row that is not the band row and has text.
  const heads = (grid) => {
    const row = [...grid.querySelectorAll('thead tr')].find((r) => !r.classList.contains('hj-band-row') && r.textContent.trim());
    return [...row.querySelectorAll('th')].map((t) => t.textContent.replace(/[↑↓]\d/g, ''));
  };
  const gridWithRows = (container) => waitFor(() => { const g = container.querySelector('.hj-report-grid'); if (!g?.querySelector('tbody td a')) throw new Error('rows'); return g; });

  it('C1/C2/C3: Cost Code Summary has HeavyJob\'s columns; the hour columns are in the chooser', async () => {
    const { container } = open('/reports/cost-code-summary');
    expect([...container.querySelectorAll('.hj-filter-panel .hj-section-bar')].map((b) => b.textContent)).toEqual(['Date', 'Jobs', 'Cost Codes']);
    expect(screen.getByLabelText('Include all active cost codes')).toBeTruthy();
    const grid = await gridWithRows(container);
    expect(heads(grid)).toEqual(['Job Code', 'Job Description', 'Cost Code', 'Description', 'Unit', 'Budgeted Quantity', 'Actual Quantity', 'Percent Complete',
      'Budgeted All Cost', 'Expected All Cost', 'Actual All Cost', 'All Cost Variance']);
    const first = [...grid.querySelector('tbody tr').querySelectorAll('td')].map((td) => td.textContent);
    expect(first).toEqual(['226436', 'US 60 Resurfacing', '572100', 'Asphalt surface', 'ton', '1,000.000', '300.000', '30.00%', '$8,750.00', '$2,625.00', '$3,500.00', '-$875.00']);
    fireEvent.click(within(grid).getByRole('button', { name: 'Export' }));
    fireEvent.click(within(grid).getByRole('menuitem', { name: /Show\/Hide Columns/ }));
    expect(screen.getByLabelText('Hrs To Date').checked).toBe(false);
    expect(screen.getByLabelText('Hrs / Unit')).toBeTruthy();
  });

  it('C1: foremen see Budgeted / Expected / Actual Hours', () => {
    const rows = costCodeSummaryRows({ rows: [{ job_number: '1', code: 'A', budget_qty: 1000, budget_hours: 100, period_qty: 300, period_hours: 40, hours_to_date: 40 }], money: false });
    expect(rows[0]).toMatchObject({ budgeted: 100, expected: 30, actual: 40, variance: -10 });
  });

  it('C4/C5/C6: Cost Code Detail rows with Foreman band, dollars and who charged it; warning outside the card', async () => {
    const { container } = open('/reports/cost-code-detail');
    const note = screen.getByRole('note');
    expect(note.closest('.hj-sheet, .hj-report-sheet')).toBeNull();
    const grid = await gridWithRows(container);
    expect(heads(grid)).toEqual(['', 'Date', 'Cost Code', 'Cost Code Description', 'Code', 'Name', 'Unit', 'Actual Quantity', 'Expected Labor Hours', 'Actual Labor Hours',
      'Expected Labor & Equipment Cost', 'Actual Labor & Equipment Cost', 'Expected All Cost', 'Actual All Cost', 'All Cost Variance']);
    expect([...grid.querySelectorAll('.hj-band-row th')].map((t) => t.textContent).filter(Boolean)).toEqual(['Foreman']);
    expect([...grid.querySelectorAll('thead th')].find((t) => t.textContent.startsWith('Date')).textContent).toBe('Date↓1');
  });

  it('C4: foremen see hours and Actual Equipment Hours, no dollars', async () => {
    session.isOffice = false;
    const { container } = open('/reports/cost-code-detail');
    const grid = await gridWithRows(container);
    const h = heads(grid);
    expect(h).toContain('Actual Equipment Hours');
    expect(h.filter((x) => /Cost$/.test(x))).toEqual([]);
  });

  it('C7/C9/C10: Costs By Tag has the cost columns and tag columns; ?tag= starts the Setup Tags filter', async () => {
    window.history.replaceState(null, '', '/reports/costs-by-tag?tag=T1');
    // Transaction tags come from card_cost_code_tag (the tag on that card's cost code line).
    data.card_cost_code_tag = [{ card_cost_code_id: data.v_production[0].id, tag_id: 'T1' }];
    const { container } = open('/reports/costs-by-tag?tag=T1');
    expect(screen.getByRole('heading', { name: 'Costs By Tag Report' })).toBeTruthy();
    expect([...container.querySelectorAll('.hj-filter-panel .hj-section-bar')].map((b) => b.textContent)).toEqual(['Date', 'Jobs', 'Foremen', 'Cost Codes']);
    const grid = await gridWithRows(container);
    expect(heads(grid)).toEqual(['Date', 'Job Code', 'Cost Code', 'Actual Quantity', 'Unit', 'Foreman Code', 'Labor Actual Hours', 'Labor Actual Cost',
      'Equipment Actual Hours', 'Equipment Actual Cost', 'All Actual Cost', 'Setup Tags', 'Transaction Tags', 'Internal Notes', 'Public Notes']);
    expect(grid.querySelector('input[aria-label="Filter Setup Tags"]').value).toBe('Paving');
    expect(grid.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(grid.querySelector('tbody tr').textContent).toContain('$3,500.00');
    expect(grid.querySelector('th[title="Transaction tags are not stored yet"]')).toBeNull();
    const cells = [...grid.querySelectorAll('tbody tr td')].map((td) => td.textContent);
    expect(cells.filter((t) => t === 'Paving')).toHaveLength(2);
    expect(container.textContent).not.toMatch(/Tags are set up in Setup/);
    delete data.card_cost_code_tag;
  });
});

describe('Section F: Time Card Reports', () => {
  const cards = [
    { id: 'C1', job_number: '226436', job_name: 'US 60', work_date: '2026-12-07', foreman_name: 'Tom Reed', status: 'sent_to_payroll', sent_to_payroll_at: '2026-12-08T08:00:00Z', updated_at: '2026-12-08T09:00:00Z', created_at: '2026-12-07T07:00:00Z', submitted_by: 'tom@x' },
    { id: 'C2', job_number: '230001', job_name: 'KY 9', work_date: '2026-12-08', foreman_name: 'Ana Lopez', status: 'draft', updated_at: '2026-12-08T10:00:00Z', created_at: '2026-12-08T07:00:00Z', submitted_by: null },
  ];
  const log = [
    { id: 1, card_id: 'C1', at: '2026-12-07T15:00:00Z', actor: 'tom@x', table_name: 'time_card', action: 'update', before: { status: 'draft' }, after: { status: 'submitted' } },
    { id: 2, card_id: 'C1', at: '2026-12-08T09:00:00Z', actor: 'pat.lee@x', table_name: 'time_card', action: 'update', before: { status: 'sent_to_payroll' }, after: { status: 'draft' } },
    { id: 3, card_id: 'C1', at: '2026-12-08T09:05:00Z', actor: 'pat.lee@x', table_name: 'card_hours', row_id: 'h1', action: 'update', before: { hours: 8 }, after: { hours: 10 } },
    { id: 4, card_id: 'C2', at: '2026-12-08T10:00:00Z', actor: 'ana@x', table_name: 'card_cost_code', action: 'insert', after: { code: '1001' } },
  ];

  it('F2: revision and last change per card, falling back to updated_at', () => {
    const [a, b] = statusRows(cards, log);
    expect(a).toMatchObject({ revision: 1, last_at: '2026-12-08T09:05:00Z', last_by: 'pat.lee@x', revised_after_payroll: true });
    expect(b).toMatchObject({ revision: 0, last_by: 'ana@x' });
    expect(statusRows([cards[1]], [])[0]).toMatchObject({ revision: 0, last_at: '2026-12-08T10:00:00Z', last_by: null });
    expect(mdy('2026-12-07')).toBe('12/7/2026');
  });

  it('F4/F6: one row per change with the revision number; the two options narrow the cards', () => {
    const all = historyRows(cards, log, { h1: 'for Cole, Cal on 572100' });
    expect(all.map((r) => [r.card_id, r.revision, r.change])).toEqual([
      ['C1', 0, 'Status: draft → submitted'],
      ['C1', 1, 'Status: sent_to_payroll → draft'],
      ['C1', 1, 'Hours 8 → 10 for Cole, Cal on 572100'],
      ['C2', 0, 'Added cost code: 1001'],
    ]);
    expect(new Set(historyRows(cards, log, {}, { revisions: true }).map((r) => r.card_id))).toEqual(new Set(['C1']));
    expect(new Set(historyRows(cards, log, {}, { payroll: true }).map((r) => r.card_id))).toEqual(new Set(['C1']));
    expect(HISTORY_OPTIONS.map(([, l]) => l)).toEqual([
      'Only show time card history for time cards with revisions',
      'Only show time cards that have a revision after the time card was sent to payroll',
    ]);
  });

  it('F5: the History form card: Filters title, Last Pay Week ✓ by default, floating dates, CREATE REPORT in the footer', () => {
    open('/reports/time-card-history');
    const form = screen.getByRole('form', { name: 'Time Card History of Changes' });
    expect(form.className).toContain('hj-card');
    expect(within(form).getByRole('heading', { name: 'Filters' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Time Card History of Changes', level: 1 })).toBeTruthy();
    const last = within(form).getByRole('button', { name: 'Last Pay Week' });
    expect(last.getAttribute('aria-pressed')).toBe('true');
    expect(last.querySelector('svg')).toBeTruthy();
    expect(within(form).getByLabelText('FROM').closest('label').className).toContain('hj-float');
    expect([...form.querySelectorAll('.hj-check-group label')].map((l) => l.textContent)).toEqual(HISTORY_OPTIONS.map(([, l]) => l));
    expect(within(form).queryByLabelText('Include rejected time cards')).toBeNull();
    expect(form.querySelector('.hj-card-foot').contains(within(form).getByRole('button', { name: 'CREATE REPORT' }))).toBe(true);
    // Select individual jobs opens the Select Job list (several at once).
    fireEvent.click(within(form).getByLabelText('Select individual jobs'));
    expect(screen.getByRole('dialog', { name: 'Select Job' })).toBeTruthy();
  });

  it('F5: the pick list takes several rows at once', () => {
    const onOk = vi.fn();
    render(<PickTableModal title="Select Job" multi columns={[{ key: 'job_number', label: 'Code' }]} rows={[{ job_number: '1' }, { job_number: '2' }, { job_number: '3' }]}
      rowKey={(r) => r.job_number} onOk={onOk} onCancel={() => {}} />);
    fireEvent.click(screen.getByLabelText('Pick 1'));
    fireEvent.click(screen.getByText('3'));
    expect(screen.getByText(/2 picked/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /OK/ }));
    expect(onOk).toHaveBeenCalledWith([{ job_number: '1' }, { job_number: '3' }]);
  });
});


// ---------------------------------------------------------------------------
// Reports Pass 3 — Sections D, E and G
// ---------------------------------------------------------------------------
const labelRow = (grid) => [...grid.querySelectorAll('thead tr')].find((r) => !r.classList.contains('hj-band-row') && r.textContent.trim());
const headsOf = (grid) => [...labelRow(grid).querySelectorAll('th')].map((t) => t.textContent.replace(/[↑↓]\d/g, '').trim());
const bandsOf = (grid) => [...(grid.querySelector('thead .hj-band-row')?.querySelectorAll('th') || [])].map((t) => t.textContent.trim()).filter(Boolean);
const gridOf = async (container) => {
  await waitFor(() => expect(container.querySelectorAll('.hj-report-grid tbody tr td').length).toBeGreaterThan(1));
  return container.querySelector('.hj-report-grid');
};
const at = (path) => { window.history.replaceState(null, '', path); return open(path); };

describe('Section D: Daily Report', () => {
  const full = (id, foreman, extra = {}) => ({
    card: { id, work_date: '2026-12-10', job_number: '125428', job_name: 'John Preece Rec Center', foreman_name: foreman, shift: 1, status: 'approved', diary: extra.diary || '' },
    cols: [{ id: `K-${id}`, code: '572100', cost_code_id: 'CC1', description: 'Asphalt surface', quantity: 300, unit: 'ton', internal_note: extra.note || '' }],
    emps: [{ id: `CE-${id}`, employee: { employee_no: '07345', first_name: 'Richard', last_name: 'Correll' } }],
    eqs: [{ id: `EQ-${id}`, equipment: { equipment_no: 'CH-1274', description: 'Excavator' } }],
    hours: [{ card_cost_code_id: `K-${id}`, card_employee_id: `CE-${id}`, hours: 8 }, { card_cost_code_id: `K-${id}`, card_equipment_id: `EQ-${id}`, hours: 6 }],
    mats: extra.mats || [], subs: [], signs: [],
  });
  const data = {
    payClasses: [], questions: [], photos: {}, urls: {}, accounting: { CC1: '01-572' }, materials: { M1: { code: 'ASPH-1', description: 'Surface mix' } },
    foremanCodes: new Map([['A', '10625']]),
    schedule: [{ work_date: '2026-12-10', foreman_key: 'RICHARD CURTIS', foreman_name: 'Richard Curtis', crew_job_text: 'REC CENTER' }],
    meetings: [{ id: 'SM1', job_number: '125428', meeting_date: '2026-12-10', topic: 'Toolbox' }],
    forms: [{ id: 'SF1', job_number: '125428', work_date: '2026-12-10', template_id: 'T' }],
    jtd: { progress: [{ job_number: '125428', code: '572100', budget_qty: 1000, budget_hours: 100, hours_to_date: 40 }], jtd: new Map() },
    costByCard: {},
  };
  const block = () => dailyJobBlocks([
    full('A', 'Richard Curtis', { diary: 'Paved lane 1.', note: 'Lane 1 done', mats: [
      { id: 'm1', material_id: 'M1', item: 'Asphalt', unit: 'ton', quantity: 20, received_installed: 'received' },
      { id: 'm2', material_id: 'M1', item: 'Asphalt', unit: 'ton', quantity: 18, received_installed: 'installed', card_cost_code_id: 'K-A' },
    ] }),
    full('B', 'Ana Lopez'),
  ])[0];
  const show = (opts) => render(<MemoryRouter><DailyJob block={block()} opts={opts} data={data} /></MemoryRouter>);

  it('D4/D6: one block per job with HeavyJob\'s heading; sections in order with the foreman on the right', () => {
    const { container } = show(['diary', 'pictures', 'notes', 'timecard', 'matl', 'equipment', 'signatures']);
    expect(container.querySelector('.hj-daily-title h2').textContent).toBe('Daily Report - JOHN PREECE REC CENTER (125428)');
    expect(container.querySelector('.hj-daily-date').textContent).toBe('Date: 12/10/2026');
    // The status and In PDF strip is not printed.
    expect(container.querySelector('.hj-daily-strip').className).toContain('no-print');
    expect(within(container.querySelector('.hj-daily-strip')).getAllByRole('checkbox', { name: 'In PDF' })).toHaveLength(2);
    const heads = [...container.querySelectorAll('.hj-daily-sec-head')].map((h) => [h.querySelector('.hj-daily-sec-title').textContent, h.querySelector('.hj-daily-foreman').textContent]);
    expect(heads).toEqual([
      ['Diary', 'Richard Curtis (10625)'], ['Diary', 'Ana Lopez'],
      ['Notes', 'Richard Curtis (10625)'], ['Notes', 'Ana Lopez'],
      ['Time Card', 'Richard Curtis (10625)'], ['Time Card', 'Ana Lopez'],
      ['Materials, Subcontract Items, Expenses', 'Richard Curtis (10625)'], ['Materials, Subcontract Items, Expenses', 'Ana Lopez'],
      ['Signatures', 'Richard Curtis (10625)'], ['Signatures', 'Ana Lopez'],
    ]);
    // Ana's card has no notes: the header stays with "No data available".
    const notes = [...container.querySelectorAll('.hj-daily-sec')].filter((x) => x.textContent.startsWith('Notes'));
    expect(notes[1].textContent).toContain('No data available');
  });

  it('D7: the diary carries the safety meeting and inspection PDF links', () => {
    show(['diary']);
    expect(screen.getByRole('button', { name: MEETING_LINK }).textContent).toBe('Meeting Report PDF - Auto-generated by Safety');
    expect(screen.getByRole('button', { name: INSPECTION_LINK }).textContent).toBe('Inspection Report PDF - Auto-generated by Safety Inspections');
    expect(screen.getByText('Paved lane 1.')).toBeTruthy();
  });

  it('D8: Materials, Subcontract Items, Expenses as the received and installed tables', () => {
    const { container } = show(['matl']);
    const [rec, inst] = within(container.querySelector('.hj-daily-sec')).getAllByRole('table');
    expect([...rec.querySelectorAll('th')].map((t) => t.textContent)).toEqual(['MSE Code', 'Description', 'Unit', 'Received Quantity']);
    expect([...inst.querySelectorAll('th')].map((t) => t.textContent)).toEqual(['Cost Code', 'Description', 'MSE Code', 'MSE Description', 'Unit', 'Installed Quantity']);
    expect([...rec.querySelectorAll('tbody td')].map((t) => t.textContent)).toEqual(['ASPH-1', 'Surface mix', 'ton', '20.00']);
    expect([...inst.querySelectorAll('tbody td')].map((t) => t.textContent)).toEqual(['572100', 'Asphalt surface', 'ASPH-1', 'Surface mix', 'ton', '18.00']);
    // Ana's card: both tables say No data available.
    const ana = [...container.querySelectorAll('.hj-daily-sec')][1];
    expect(within(ana).getAllByText('No data available')).toHaveLength(2);
  });

  it('D2/D3/D9: schedule line, labor and equipment totals, expected hours, accounting codes', () => {
    const { container } = show(['timecard', 'equipment', 'schedules', 'expected', 'accounting']);
    const first = container.querySelector('.hj-daily-sec');
    expect(first.querySelector('.hj-daily-sched').textContent).toBe('Scheduled: REC CENTER · Foreman Richard Curtis');
    const foot = [...first.querySelectorAll('tfoot tr')].map((tr) => [...tr.querySelectorAll('td')].map((t) => t.textContent));
    expect(foot).toEqual([['Labor Hours', '8', '8'], ['Equipment Hours', '6', '6'], ['Quantity', '300 TON', ''], ['Expected hrs', '30', '30']]);
    expect(first.querySelector('thead th.num').textContent).toContain('01-572');
    // Include Equipment off: no equipment rows or totals.
    const { container: c2 } = render(<MemoryRouter><DailyJob block={block()} opts={['timecard']} data={data} /></MemoryRouter>);
    expect(c2.querySelectorAll('.tc-eq-row')).toHaveLength(0);
    expect(c2.querySelector('.hj-daily-sched')).toBeNull();
  });

  it('D5: the Print tab opens Print Options with Print to PDF and Print; the sheet has no Print button', async () => {
    const { container } = open('/reports/daily-report');
    expect(container.querySelector('.hj-sheet-head .print')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Print report' }));
    const panel = screen.getByRole('dialog', { name: 'Print Options' });
    expect(within(panel).getByRole('radiogroup', { name: 'Orientation' }).textContent).toBe('LandscapePortrait');
    expect(within(panel).getByRole('checkbox', { name: 'Page break per job' }).checked).toBe(true);
    expect(within(panel).getByRole('button', { name: 'Print to PDF' })).toBeTruthy();
    expect(within(panel).getByRole('button', { name: 'Print' })).toBeTruthy();
    expect(container.textContent).not.toMatch(/purple/i);
  });

  it('D5: Weekly\'s Print tab prints (no PDF of its own)', () => {
    open('/reports/weekly');
    fireEvent.click(screen.getByRole('button', { name: 'Print report' }));
    const panel = screen.getByRole('dialog', { name: 'Print Options' });
    expect(within(panel).queryByRole('button', { name: 'Print to PDF' })).toBeNull();
    expect(within(panel).getByRole('button', { name: 'Print' })).toBeTruthy();
  });
});

describe('Section E: Weekly Reports', () => {
  it('E1/E2/E4: the printable Weekly Time Card Report with day headers, Week\'s Sum, Combined and Total rows', async () => {
    const { container } = at('/reports/weekly?from=2026-12-06&to=2026-12-12');
    expect(container.querySelector('.hj-week-title').textContent).toBe('Weekly Time Card Report');
    expect(container.querySelector('.hj-week-range').textContent).toBe('12/6/2026 - 12/12/2026');
    // No grid chrome, no Template row.
    expect(container.querySelector('.hj-report-grid')).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Template' })).toBeNull();
    await waitFor(() => expect(screen.getByRole('table', { name: 'Employees' }).querySelectorAll('tbody tr td').length).toBeGreaterThan(1));
    const emp = screen.getByRole('table', { name: 'Employees' });
    expect([...emp.querySelectorAll('thead th')].map((t) => t.textContent)).toEqual([
      'Employee', 'Sun(12/6)', 'Mon(12/7)', 'Tue(12/8)', 'Wed(12/9)', 'Thu(12/10)', 'Fri(12/11)', 'Sat(12/12)', "Week's Sum", 'Combined',
    ]);
    const row = [...emp.querySelectorAll('tbody tr')[0].querySelectorAll('td')].map((t) => t.textContent);
    expect(row).toEqual(['CORRELL, RICHARD (07345)', '', '8 2 E0', '', '', '', '', '', '8.00', '10.00']);
    expect([...emp.querySelectorAll('tfoot td')].map((t) => t.textContent)[0]).toBe('Total');
    const eq = screen.getByRole('table', { name: 'Equipment' });
    expect(eq.querySelector('tbody td').textContent).toBe('CH-1274 - Komatsu PC290LCi-11 Excavator');
    expect([...eq.querySelectorAll('tfoot td')].map((t) => t.textContent).slice(-2)).toEqual(['6.00', '6.00']);
    expect(weekCell({ hours: 10, codes: { E0: 2.5 } })).toBe('10 2.50 E0');
  });

  it('E5/E6: Weekly Employee Hours is HeavyJob\'s detailed grid', async () => {
    const { container } = at('/reports/employee-hours?from=2026-12-06&to=2026-12-12');
    const grid = await gridOf(container);
    expect(bandsOf(grid)).toEqual(['Employee', 'Foreman', 'Job', 'Cost Code', 'Pay Class', 'Accounting', 'Days Of Week', 'Weekly Hours']);
    expect(headsOf(grid).filter(Boolean)).toEqual([
      'Employee Code & Name', 'Foreman Code', 'Job Code', 'Cost Code', 'Pay Class Code', 'Accounting Code',
      'Sun (12/06)', 'Mon (12/07)', 'Tue (12/08)', 'Wed (12/09)', 'Thu (12/10)', 'Fri (12/11)', 'Sat (12/12)',
      'Entered', 'Non-Work', 'Paid', 'All',
    ]);
    const rows = [...grid.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((t) => t.textContent));
    const job = rows.find((r) => r.includes('572100'));
    expect(job.slice(0, 6)).toEqual(['07345: CORRELL RICHARD', 'Tom Reed', '226436', '572100', 'OP1', '7345']);
    expect(job.slice(-4)).toEqual(['8.00', '0.00', '8.00', '8.00']);
    const hc = rows.find((r) => r.includes('E0'));
    expect(hc.slice(-4)).toEqual(['0.00', '0.00', '2.00', '2.00']);
    // The Monday cell links to the card.
    expect(within(grid).getAllByRole('link', { name: '8.00' })[0].getAttribute('href')).toBe('/card/C1');
  });

  it('E7: Employee Hours filters are Date, Jobs, Foremen and Employees (All / Active / Custom)', () => {
    const { container } = open('/reports/employee-hours');
    expect([...container.querySelectorAll('.hj-filter-panel .hj-section-bar')].map((b) => b.textContent)).toEqual(['Date', 'Jobs', 'Foremen', 'Employees']);
    expect(screen.getByRole('radiogroup', { name: 'Employees', hidden: true }).textContent).toBe('AllActiveCustom');
  });

  it('E8: Weekly Equipment Hours has Entered and Total Costed (office only)', async () => {
    const { container, unmount } = at('/reports/equipment-hours?from=2026-12-06&to=2026-12-12');
    const grid = await gridOf(container);
    expect(bandsOf(grid)).toEqual(['Equipment', 'Foreman', 'Job', 'Cost Code', 'Accounting', 'Days Of Week', 'Weekly Hours']);
    const heads = headsOf(grid).filter(Boolean);
    expect(heads[0]).toBe('Equipment Code & Description');
    expect(heads.slice(-2)).toEqual(['Entered', 'Total Costed']);
    const row = [...grid.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((t) => t.textContent)).find((r) => r.some((x) => x.startsWith('CH-1274')));
    expect(row.find((x) => x.startsWith('CH-1274'))).toBe('CH-1274: Komatsu PC290LCi-11 Excavator');
    expect(row).toContain('1274');
    unmount();
    session.isOffice = false;
    const r2 = at('/reports/equipment-hours?from=2026-12-06&to=2026-12-12');
    const g2 = await gridOf(r2.container);
    expect(headsOf(g2)).not.toContain('Total Costed');
  });
});

describe('Section G: Detail, Signatures, Materials and Subs', () => {
  it('G1/G3: Employee Detail has HeavyJob\'s columns, the Hours band and All / Custom employees', async () => {
    const { container } = at('/reports/employee-detail?from=2026-12-06&to=2026-12-12');
    expect(screen.getByRole('radiogroup', { name: 'Employees', hidden: true }).textContent).toBe('AllCustom');
    const grid = await gridOf(container);
    expect(headsOf(grid).filter(Boolean)).toEqual(['Employee Code', 'Employee Name', 'Date', 'Job Code', 'Foreman Name', 'Pay Class Code', 'Cost Code', 'Regular', 'OT', '2nd OT', 'Start/Stop Times']);
    expect(bandsOf(grid)).toContain('Hours');
    const sorted = [...labelRow(grid).querySelectorAll('th')].map((t) => t.textContent).filter((t) => /[↑↓]\d/.test(t));
    expect(sorted).toEqual(['Employee Code↑1', 'Date↓2', 'Job Code↑3']);
    expect(grid.querySelector('th[title="Not recorded in TACCon"]')).toBeTruthy();
  });

  it('G4/G5: Equipment Detail has Hours by Rate and no Status section', async () => {
    const { container } = at('/reports/equipment-detail?from=2026-12-06&to=2026-12-12');
    expect([...container.querySelectorAll('.hj-filter-panel .hj-section-bar')].map((b) => b.textContent)).toEqual(['Date', 'Jobs', 'Foremen', 'Equipment', 'Cost Codes']);
    const grid = await gridOf(container);
    expect(bandsOf(grid)).toEqual(['Equipment', 'Job', 'Foreman', 'Cost Code', 'Hours by Rate']);
    expect(headsOf(grid).filter(Boolean)).toEqual(['Code', 'Description', 'Date', 'Code', 'Name', 'Code', 'Total (Rate 1)', 'Ownership (Rate 2)', 'Operating (Rate 3)']);
  });

  it('G6/G7/G8/G10: Signatures is one row per employee per day with hours at sign-off and the question boxes below', async () => {
    const { container } = at('/reports/signatures?from=2026-12-06&to=2026-12-12');
    const grid = await gridOf(container);
    expect(bandsOf(grid)).toEqual(['Employee', 'Foreman', 'Hours']);
    expect(headsOf(grid).filter(Boolean)).toEqual(['Start Date', 'Code', 'Name', 'Code', 'Name', 'Jobs', 'Signature', 'Time Card', 'Match', 'Question 1', 'Signature', 'Schedule']);
    const row = [...grid.querySelector('tbody tr').querySelectorAll('td')].map((t) => t.textContent);
    // Signed with 6 + 2 hours; the card was changed to 8 + 2 afterwards, so the hours do not match.
    expect(row).toEqual(expect.arrayContaining(['07345', 'Correll, Richard', 'Tom Reed', '226436: US 60 RESURFACING', '8.00', '10.00', 'YES', '✔ Signed']));
    expect(grid.querySelector('[aria-label="Hours do not match"]')).toBeTruthy();
    // G8: three QUESTION boxes under the grid card.
    const boxes = [...container.querySelectorAll('.hj-question-box')].map((b) => b.textContent);
    expect(boxes[0]).toBe('QUESTION 1 VersionsCurrent: Did any of the employees on your crew report an injury today?');
    expect(boxes).toHaveLength(3);
    expect(grid.compareDocumentPosition(container.querySelector('.hj-question-legend')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('G11/G12: Materials and Subs has HeavyJob\'s columns, received / installed and the extras hidden', async () => {
    const { container } = at('/reports/materials-and-subs?from=2026-12-06&to=2026-12-12');
    const grid = await gridOf(container);
    expect(bandsOf(grid)).toEqual(['Job', 'Foreman', 'Cost Code', 'Matl-Sub-Expense Resource', 'Quantity']);
    expect(headsOf(grid).filter(Boolean)).toEqual(['Code', 'Date', 'Code & Name', 'Code', 'Description', 'Code', 'Description', 'Cost Type', 'Received', 'Installed']);
    const rows = [...grid.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((t) => t.textContent));
    const mat = rows.find((r) => r.includes('ASPH-1'));
    expect(mat.slice(-3)).toEqual(['Supplies', '', '20.000']);
    const sub = rows.find((r) => r.includes('Stripe Co'));
    expect(sub.slice(-3)).toEqual(['Subcontract', '500.000', '']);
    // G12: no Group by select; the unit warning sits outside the grid card.
    expect(screen.queryByRole('combobox', { name: /group by/i })).toBeNull();
    expect(container.querySelector('.hj-report-banner [role="note"]')).toBeTruthy();
  });
});
