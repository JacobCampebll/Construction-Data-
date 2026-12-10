import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

const session = { weekStart: 1, isOffice: true, isAdmin: true, reload() {} };
const data = {
  v_production: [
    { id: 'p1', card_id: 'C1', job_number: '226436', job_name: 'US 60 Resurfacing', work_date: '2026-12-07', foreman_name: 'Tom Reed', status: 'approved', code: '572100', description: 'Asphalt surface', unit: 'ton', quantity: 300, labor_hours: 40, equipment_hours: 20 },
    { id: 'p2', card_id: 'C2', job_number: '230001', job_name: 'KY 9 Milling', work_date: '2026-12-08', foreman_name: 'Ana Lopez', status: 'submitted', code: '1001', description: 'Milling', unit: 'sy', quantity: 1000, labor_hours: 20, equipment_hours: 10 },
  ],
  v_cost_code_progress: [
    { job_number: '226436', code: '572100', budget_qty: 1000, budget_hours: 100 },
    { job_number: '230001', code: '1001', budget_qty: 4000, budget_hours: 100 },
  ],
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
const { noCardsText } = await import('../daily.jsx');
const { historyFilter } = await import('../history.jsx');
const { approvedStatuses } = await import('../pages.jsx');
const { tmReportRows } = await import('../tm.jsx');
const { loadTemplates, saveTemplate, deleteTemplate, templateValue } = await import('../../../lib/templates.js');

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

  it('Quantities By Tag starts on All tags, grouped by tag then cost code', async () => {
    const { container } = open('/reports/quantities-by-tag');
    expect(screen.getByRole('combobox', { name: 'Tag', hidden: true }).value).toBe('');
    expect(screen.getByText('All tags', { selector: 'option' })).toBeTruthy();
    await waitFor(() => expect(container.textContent).toContain('Paving · 572100 Asphalt surface (ton)'));
    expect(container.textContent).not.toMatch(/Choose a tag/);
  });
});

describe('report filters', () => {
  it('starts from the preset and the URL', () => {
    const v = initialReportFilter('?job=226436&from=2026-12-05&to=2026-12-05', { preset: 'last7' }, 1, '2026-12-09');
    expect(v.date).toEqual({ preset: 'custom', from: '2026-12-05', to: '2026-12-05' });
    expect(v).toMatchObject({ jobs: 'custom', job: { job_number: '226436' }, foremen: 'all', codes: 'all', scope: 'active' });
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
    const f = historyFilter({ from: 'a', to: 'b', jobMode: 'pick', jobs: [{ job_number: '1' }], foremanMode: 'pick', foremen: ['F'], options: ['rejected'] });
    expect(f).toMatchObject({ from: 'a', to: 'b', jobs: ['1'], foremen: ['F'], statuses: ['submitted', 'approved', 'sent_to_payroll', 'rejected'] });
    expect(historyFilter({ from: 'a', to: 'b', jobMode: 'tag', jobs: [], foremanMode: 'all', foremen: [], options: ['drafts'] }, ['9']).jobs).toEqual(['9']);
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
    expect(screen.getByText('Variance (Expected − Actual hours)')).toBeTruthy();
    expect(screen.getByText('Jobs')).toBeTruthy();
    expect(container.querySelector('.hj-bar-label').getAttribute('transform')).toBeNull();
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
  it('Production Analysis: title, filter strip, chart above a banded grid', async () => {
    const { container } = open('/reports/production-analysis');
    expect(screen.getByRole('heading', { name: 'Production Analysis Report' })).toBeTruthy();
    const strip = container.querySelector('.hj-report-strip');
    expect([...strip.querySelectorAll('.hj-strip-label')].map((l) => l.textContent)).toEqual(['SEARCH', 'DATE RANGE', 'JOB(S)', 'MORE FILTERS']);
    // P1-10: title above the strip; Analyzing is a static label (only labor hours are computed).
    const titleRow = container.querySelector('.hj-page-title-row');
    expect(titleRow.compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(titleRow.querySelector('.hj-analyzing').textContent).toContain('Analyzing: Labor Hours');
    expect(screen.queryByRole('combobox', { name: 'Analyzing' })).toBeNull();
    await waitFor(() => expect(container.querySelectorAll('rect.hj-bar')).toHaveLength(2));
    const grid = container.querySelector('.hj-report-grid');
    expect([...grid.querySelectorAll('.hj-band-row th')].map((t) => t.textContent).filter(Boolean)).toEqual(['Job', 'Cost Code']);
    const heads = [...grid.querySelectorAll('thead tr:nth-child(2) th')].map((t) => t.textContent.replace(/[⇅▲▼]/g, ''));
    expect(heads).toEqual(['Code', 'Description', 'Code', 'Description', 'Unit', 'Budgeted Quantity', 'Actual Quantity', 'Completion', 'Performance Factor', 'Expected', 'Actual']);
    expect(within(grid).getByText('572100')).toBeTruthy();
    expect(within(grid).getByText('30%')).toBeTruthy();
    expect(screen.getByRole('button', { name: /DOWNLOAD/ })).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Show totals'));
    expect(grid.querySelector('.hj-totals').textContent).toBe('Totals5560');
    // Chart bars follow the search box.
    fireEvent.change(container.querySelector('.hj-strip-input'), { target: { value: 'KY 9' } });
    expect(container.querySelectorAll('rect.hj-bar')).toHaveLength(1);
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
    expect(screen.getByRole('link', { name: 'Time Card History of Changes' }).getAttribute('href')).toBe('/reports/time-card-history');
    expect(screen.getByRole('heading', { name: 'Cost' })).toBeTruthy();
  });

  it('keeps office reports from foremen', async () => {
    session.isOffice = false;
    open('/reports/costs-by-tag');
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/reports'));
    expect(screen.queryByRole('heading', { name: 'Cost' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Quantities By Tag' })).toBeTruthy();
  });

  it('End-Of-Job Review needs a job before Apply', () => {
    const { container } = open('/reports/end-of-job-review');
    const panel = container.querySelector('.hj-filter-panel');
    expect(panel.className).toContain('is-open');
    expect(within(panel).getByText('No Job Selected')).toBeTruthy();
    expect(within(panel).getByText('Job is required').tagName).toBe('EM');
    expect(within(panel).getByRole('button', { name: /Apply/ }).disabled).toBe(true);
    expect([...panel.querySelectorAll('.hj-section-bar')].map((b) => b.textContent)).toEqual(['Job', 'Cost Codes']);
  });

  it('Cost Code Detail and Materials and Subs carry the unit warning', () => {
    open('/reports/cost-code-detail');
    expect(screen.getByRole('note').textContent).toMatch(/units of measure/);
    expect(screen.getByRole('heading', { name: 'Cost Code Detail' })).toBeTruthy();
  });

  it('Materials and Subs has Materials and Subs sections', () => {
    const { container } = open('/reports/materials-and-subs');
    const bars = [...container.querySelectorAll('.hj-filter-panel .hj-section-bar')].map((b) => b.textContent);
    expect(bars).toEqual(['Date', 'Jobs', 'Foremen', 'Cost Codes', 'Materials', 'Subs']);
    expect(screen.getByRole('radiogroup', { name: 'Materials', hidden: true }).textContent).toBe('AllNoneCustom');
  });

  it('Daily Report offers the HeavyJob options and display order', () => {
    const { container } = open('/reports/daily-report');
    const panel = container.querySelector('.hj-filter-panel');
    const opts = [...panel.querySelectorAll('.hj-check-group label')].map((l) => l.textContent);
    expect(opts).toEqual(['Use Accounting Codes', 'Diary + Pictures', 'Time Card', 'Cost Code Notes', 'Matl-Sub-Exp', 'Signatures', 'Include Equipment', 'Show Costs']);
    expect(screen.getByRole('radiogroup', { name: 'Display Equipment', hidden: true }).textContent).toBe('As EnteredAfter Labor');
    expect(screen.getByRole('button', { name: /Print/ })).toBeTruthy();
  });

  it('Weekly has Employees with linked equipment, Equipment and Sort by', () => {
    const { container } = open('/reports/weekly');
    const bars = [...container.querySelectorAll('.hj-filter-panel .hj-section-bar')].map((b) => b.textContent);
    expect(bars).toEqual(['Date', 'Jobs', 'Foremen', 'Employees', 'Equipment', 'Sort by']);
    expect(screen.getByLabelText('Show linked equipment')).toBeTruthy();
    expect(screen.getByRole('radiogroup', { name: 'Equipment', hidden: true }).textContent).toBe('AllCustomNone');
  });

  it('Equipment Hours can include equipment without hours', () => {
    open('/reports/equipment-hours');
    expect(screen.getByLabelText('Include equipment without hours')).toBeTruthy();
  });

  it('Signatures and detail reports use the HeavyJob filters', () => {
    const { container, unmount } = open('/reports/signatures');
    expect(screen.getByRole('radiogroup', { name: 'Include', hidden: true }).textContent).toBe('SignedUnsignedBoth');
    expect(screen.getByRole('radiogroup', { name: 'Employees', hidden: true }).textContent).toBe('AllActiveCustom');
    unmount();
    const r = open('/reports/employee-detail');
    expect(screen.getByRole('radiogroup', { name: 'Approved', hidden: true }).textContent).toBe('ApprovedYesNoBoth');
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

  it('opens from Reports with the filter panel and a DOWNLOAD button', async () => {
    const { container } = open('/reports/tm-report');
    expect(container.querySelector('.hj-filter-panel').className).toContain('is-open');
    const grid = await waitFor(() => { const g = container.querySelector('.hj-report-grid'); if (!g?.querySelector('tbody tr')) throw new Error('no rows'); return g; });
    expect(grid.querySelector('tbody tr').textContent).toContain('$2,100.00');
    expect(within(grid).getByRole('button', { name: /DOWNLOAD/ })).toBeTruthy();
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
    open('/reports/weekly');
    fireEvent.click(screen.getByRole('button', { name: 'Save template' }));
    fireEvent.change(screen.getByLabelText('Template name'), { target: { value: 'Mine' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect([...screen.getByRole('combobox', { name: 'Template' }).options].map((o) => o.textContent)).toContain('Mine');
    expect(screen.getByRole('button', { name: 'Shared template' }).disabled).toBe(true);
    localStorage.clear();
  });
});
