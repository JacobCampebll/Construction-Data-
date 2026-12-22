import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const state = vi.hoisted(() => ({ tables: {}, session: null, photos: [], pdfs: [] }));
vi.mock('../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../test/fakeDb.js');
  state.db = makeFakeDb(state.tables);
  return { db: state.db, must: ({ data, error }) => { if (error) throw error; return data; }, friendly: (e) => String(e?.message || e), rpc: async () => null, configured: true };
});
vi.mock('../../lib/session.jsx', () => ({ useSession: () => state.session, SessionProvider: ({ children }) => children }));
vi.mock('../../lib/files.js', async (orig) => ({ ...(await orig()), callFn: async (name) => (name === 'photos' ? { photos: state.photos } : { docs: [] }) }));
vi.mock('../../lib/pdf.js', async (orig) => ({ ...(await orig()), showPdf: (doc, filename) => { state.pdfs.push({ doc, filename }); return { url: 'blob:x', filename, opened: true }; } }));
vi.mock('../../lib/dates.js', async (orig) => ({ ...(await orig()), today: () => '2026-12-10' }));

const { default: Safety } = await import('../Safety.jsx');
const { FieldLinks } = await import('../Integrations.jsx');
const { default: KytcContract } = await import('../kytc/KytcContract.jsx');
const { default: OwnerExportButton, OWNER_EXPORT_LABEL } = await import('../../components/OwnerExportButton.jsx');
const { default: ProductionTab } = await import('../card/ProductionTab.jsx');
const { default: DiaryTab } = await import('../card/DiaryTab.jsx');
const { default: DiaryModal } = await import('../digest/DiaryModal.jsx');
const { default: FieldApp } = await import('../field/FieldApp.jsx');
const { default: Digest } = await import('../Digest.jsx');
const { default: Reports } = await import('../Reports.jsx');
const { templateText } = await import('../../lib/noteTemplates.js');
const kit = await import('../field/__tests__/kit.jsx');

const PULL = "Pull Crew from Today's Timecard";
const EMPS = [{ id: 'e1', employee_no: '1', first_name: 'Bill', last_name: 'Hardin' }, { id: 'e2', employee_no: '2', first_name: 'Ana', last_name: 'Lopez' }];
const at = (path, route, el) => render(<MemoryRouter initialEntries={[path]}><Routes><Route path={route} element={el} /></Routes></MemoryRouter>);
const ops = (table, kind) => state.db.calls.filter((c) => c.table === table).flatMap((c) => c.ops.filter((o) => o[0] === kind).map((o) => o[1]));
const clean = () => {
  const labels = [...document.querySelectorAll('[aria-label],[placeholder],[title]')].map((e) => ['aria-label', 'placeholder', 'title'].map((a) => e.getAttribute(a) || '').join(' ')).join(' ');
  expect(`${document.body.textContent} ${labels}`).not.toMatch(/heavy ?job|heavy ?bid|hcss|\bAI\b|assistant/i);
};
const LINKS = ['https://transportation.ky.gov/Highway-Design/Pages/Standard-Drawings.aspx', 'https://mutcd.fhwa.dot.gov/', 'https://www.osha.gov/laws-regs/regulations/standardnumber/1926', 'https://www.msha.gov/regulations/standards-regulations', 'https://www.expensetrack.com/'];
const checkLinks = () => {
  for (const url of LINKS) {
    const a = [...document.querySelectorAll('a')].find((x) => x.getAttribute('href') === url);
    expect(a, url).toBeTruthy();
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')).toBe('noopener noreferrer');
  }
};
// Attendees as a small store.
const attendeeStore = (list) => (o) => {
  const ins = o.find((x) => x[0] === 'insert');
  if (ins) { for (const r of [ins[1]].flat()) list.push({ id: `n${list.length}`, ...r }); return []; }
  return list;
};
const KYTC = {
  'public.contract_bid_items': [
    { id: 1, contract_id: '221327', section: '0001 - PAVING', line: '0010', bid_code: '00388', description: 'CL3 ASPH SURF', quantity: 1200, unit: 'TON', revision_note: null },
    { id: 2, contract_id: '221327', section: '0002 - DRAINAGE', line: '0020', bid_code: '01987', description: 'STORM SEWER', quantity: 300.5, unit: 'LF', revision_note: 'REVISED 8-15-25' },
  ],
  'public.proposal_addenda': [{ contract_id: '221327', addendum_no: 1, issued_date: '2025-08-15', summary: 'Revised drainage quantities' }],
  'public.proposal_pages': [
    { id: 11, contract_id: '221327', addendum_no: 0, pdf_page: 9, page_no: 9, page_label: 'Special Note', is_current: true, body: 'Lane closures end at 6 AM.' },
    { id: 12, contract_id: '221327', addendum_no: 0, pdf_page: 10, page_no: 10, page_label: 'Old Page', is_current: false, body: 'Lane closures end at 5 AM.' },
  ],
};

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  kit.resetTables(state, [kit.card()]);
  state.session = kit.session(kit.ME);
  state.photos = []; state.pdfs = []; state.db.calls.length = 0;
  kit.pickJob();
});

async function checkKytc() {
  const table = await screen.findByRole('table', { name: 'Bid items' });
  for (const h of ['Section', 'Line', 'Bid Code', 'Description', 'Qty', 'Unit', 'Revision Note']) expect(within(table).getByRole('columnheader', { name: h })).toBeTruthy();
  expect(within(table).getByText('REVISED 8-15-25')).toBeTruthy();
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search bid items' }), { target: { value: 'sewer' } });
  expect(within(table).getAllByRole('row')).toHaveLength(2);
  fireEvent.click(screen.getByRole('tab', { name: 'Addenda (1)' }));
  expect(screen.getByText('Revised drainage quantities')).toBeTruthy();
  fireEvent.click(screen.getByRole('tab', { name: 'Proposal Pages (1)' }));
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search proposal pages' }), { target: { value: 'closures' } });
  const list = screen.getByRole('list', { name: 'Proposal pages' });
  expect(within(list).getAllByRole('listitem')).toHaveLength(1);
  expect(list.querySelector('mark').textContent).toBe('closures');
  fireEvent.click(screen.getByRole('checkbox', { name: /Show all pages/ }));
  expect(within(list).getAllByRole('listitem')).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: 'Read Page 9 · Special Note' }));
  expect(list.querySelector('.kx-full').textContent).toBe('Lane closures end at 6 AM.');
  clean();
}

describe('KYTC Bid Items & Proposal Specs', () => {
  const jobs = [{ ...kit.JOB, cid: '221327' }];
  it('desktop: items, addenda and pages with search', async () => {
    Object.assign(state.tables, KYTC, { v_jobs: jobs });
    render(<KytcContract job="100800" />);
    await checkKytc();
  });
  it('iPad: the same on /field/bid-items', async () => {
    Object.assign(state.tables, KYTC, { v_jobs: jobs });
    await kit.renderField('/field/bid-items', FieldApp);
    expect(screen.getByRole('heading', { name: 'Bid Items & Specs' })).toBeTruthy();
    await checkKytc();
  });
  it('empty and refused read differently', async () => {
    const { unmount } = render(<KytcContract job="100800" />);
    expect(await screen.findByText('No KYTC bid items or proposal pages found for this job.')).toBeTruthy();
    unmount();
    Object.assign(state.tables, { v_jobs: jobs, 'public.contract_bid_items': new Error('no') });
    render(<KytcContract job="100800" />);
    await waitFor(() => expect(document.querySelector('.kx-note')).toBeTruthy());
    expect(screen.queryByText(/No KYTC bid items/)).toBeNull();
  });
});

describe('Field references', () => {
  it('Safety page', async () => { at('/safety/references', '/safety/*', <Safety />); await screen.findByRole('heading', { name: 'Field References' }); checkLinks(); clean(); });
  it('Field Links page', async () => { at('/field-links', '/field-links', <FieldLinks />); await screen.findByRole('heading', { name: 'Field References' }); checkLinks(); clean(); });
  it('iPad page, with the saved fueling address', async () => {
    state.session = kit.session(kit.ME, { settings: { field_links: { comdata: 'https://fuel.example/' } } });
    await kit.renderField('/field/references', FieldApp);
    checkLinks(); clean();
    expect(screen.getByRole('link', { name: /Comdata Fueling/ }).getAttribute('href')).toBe('https://fuel.example/');
  });
});

describe('Note template chips', () => {
  it('desktop diary: adds below typed text and saves on leaving the box', async () => {
    render(<DiaryTab full={{ card: { id: 'c1', diary: 'Typed\n\nTags: Paving' } }} editable setErr={() => {}} />);
    const box = screen.getByRole('textbox', { name: 'Daily diary' });
    fireEvent.click(screen.getByRole('button', { name: 'Grading' }));
    expect(box.value).toBe(`Typed\n\n${templateText('grading')}\n\nTags: Paving`);
    await waitFor(() => expect(document.activeElement).toBe(box));
    fireEvent.blur(box);
    await waitFor(() => expect(ops('time_card', 'update')).toEqual([{ diary: box.value }]));
  });
  it('phase notes: both boxes have chips and save to their own column', async () => {
    render(<ProductionTab full={{ card: { job_number: '100800' }, cols: [{ id: 'k1', code: '1001', description: 'Milling', internal_note: 'Keep me', inspector_note: null }] }} editable setErr={() => {}} />);
    fireEvent.click(within(screen.getByRole('group', { name: 'Internal note 1001 templates' })).getByRole('button', { name: 'Paving / Milling' }));
    fireEvent.blur(screen.getByRole('textbox', { name: 'Internal notes' }));
    await waitFor(() => expect(ops('card_cost_code', 'update')).toEqual([{ internal_note: `Keep me\n\n${templateText('paving')}`.trim() }]));
    fireEvent.click(within(screen.getByRole('group', { name: 'Inspector note 1001 templates' })).getByRole('button', { name: 'Utility / Delay' }));
    expect(screen.getByRole('textbox', { name: 'Inspector notes' }).value).toBe(templateText('utility'));
  });
  it('no chips on a locked card', () => {
    render(<ProductionTab full={{ card: { job_number: '1' }, cols: [{ id: 'k1', code: '1001' }] }} editable={false} setErr={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Grading' })).toBeNull();
  });
  it('Edit Diary window: adds, and refuses when there is no room', async () => {
    kit.resetTables(state, [kit.card({ diary: 'x'.repeat(7450) })]);
    render(<MemoryRouter><DiaryModal mode="edit" card={state.store[0]} onClose={() => {}} /></MemoryRouter>);
    const box = screen.getByRole('textbox', { name: 'Notes' });
    await waitFor(() => expect(box.value).toHaveLength(7450));
    fireEvent.click(screen.getByRole('button', { name: 'Pipeline' }));
    expect(box.value).toHaveLength(7450);
    expect(screen.getByText(/Nothing was changed/)).toBeTruthy();
    fireEvent.change(box, { target: { value: 'Short' } });
    fireEvent.click(screen.getByRole('button', { name: 'Pipeline' }));
    expect(box.value).toBe(`Short\n\n${templateText('pipeline')}`);
  });
  for (const mode of ['standard', 'voice']) {
    it(`iPad diary, ${mode}`, async () => {
      localStorage.setItem('taccon_field_diary_mode', mode);
      kit.resetTables(state, [kit.card({ diary: 'Typed' })]);
      await kit.renderField('/field/diary', FieldApp);
      await waitFor(() => expect(screen.getByRole('textbox', { name: 'Notes' }).value).toBe('Typed'));
      fireEvent.click(screen.getByRole('button', { name: 'Utility / Delay' }));
      expect(screen.getByRole('textbox', { name: 'Notes' }).value).toBe(`Typed\n\n${templateText('utility')}`);
      fireEvent.blur(screen.getByRole('textbox', { name: 'Notes' }));
      await waitFor(() => expect(ops('time_card', 'update')).toEqual([{ diary: `Typed\n\n${templateText('utility')}`.trim() }]));
      clean();
    });
  }
});

describe('Customer / Owner Export button', () => {
  it('makes one PDF for one job without internal notes or money', async () => {
    Object.assign(state.tables, {
      time_card: [{ id: 'c1', job_number: '100800', work_date: '2026-12-10', status: 'approved', diary: 'Good day' }],
      v_production: [{ card_id: 'c1', code: '1001', description: 'Milling', unit: 'sy', quantity: 10, internal_note: 'SECRET', inspector_note: 'Looks fine' }],
    });
    render(<OwnerExportButton from="2026-12-10" to="2026-12-10" getCards={async () => [{ id: 'c1', job_number: '100800', job_name: 'Allenco' }]} />);
    fireEvent.click(screen.getByRole('button', { name: OWNER_EXPORT_LABEL }));
    await waitFor(() => expect(state.pdfs).toHaveLength(1));
    const shown = [...state.pdfs[0].doc.output().matchAll(/\((.*?)\) Tj/g)].map((m) => m[1]).join('\n');
    expect(shown).toContain('Looks fine');
    expect(shown).toContain('Milling');
    expect(shown).not.toMatch(/SECRET|\$/);
    expect(state.pdfs[0].filename).toBe('daily_report_100800_2026-12-10.pdf');
    expect(ops('v_production', 'select').join()).not.toContain('internal_note');
  });
  it('asks which job when the report covers several', async () => {
    render(<OwnerExportButton from="2026-12-10" to="2026-12-10" getCards={async () => [{ id: 'c1', job_number: '100800' }, { id: 'c2', job_number: '226436' }]} />);
    fireEvent.click(screen.getByRole('button', { name: OWNER_EXPORT_LABEL }));
    expect((await screen.findByRole('combobox', { name: 'Job to export' })).options).toHaveLength(2);
    expect(state.pdfs).toHaveLength(0);
  });
  it('is on the Daily Digest, Daily Report and Weekly Report', async () => {
    state.session = kit.session(kit.OFFICE);
    Object.assign(state.tables, { v_card_summary: [], v_production: [], v_schedule_status: [], v_foremen: [], tag: [], v_mmr_jobs: [], time_card: [] });
    const pages = [['/digest?job=100800', '/digest', <Digest />], ['/reports/daily-report', '/reports/:slug', <Reports />], ['/reports/weekly', '/reports/:slug', <Reports />]];
    for (const [path, route, el] of pages) {
      const { unmount } = at(path, route, el);
      expect(await screen.findByRole('button', { name: OWNER_EXPORT_LABEL }), path).toBeTruthy();
      unmount();
    }
  });
});

describe("Pull Crew from Today's Timecard", () => {
  const meeting = { id: 'm1', meeting_date: '2026-12-10', topic: 'Trench safety', job_number: '100800', created_by: kit.ME.email, status: 'open' };
  for (const [where, open] of [
    ['desktop', () => at('/safety/meetings/m1', '/safety/*', <Safety />)],
    ['iPad', () => kit.renderField('/field/meetings/m1', FieldApp)],
  ]) {
    it(`${where}: adds only the missing crew, keeps sign-ins, then says everyone is listed`, async () => {
      const list = [{ id: 'a1', meeting_id: 'm1', employee_id: 'e1', name: 'Hardin, Bill', signed_at: '2026-12-10T12:00:00Z', signature_path: 's.png' }];
      Object.assign(state.tables, { safety_meeting: [meeting], safety_meeting_attendee: attendeeStore(list), card_employee: [{ employee_id: 'e1' }, { employee_id: 'e2' }, { employee_id: 'e2' }], employee: EMPS, time_card: [{ id: 'c1' }] });
      await open();
      fireEvent.click(await screen.findByRole('button', { name: PULL }));
      expect(await screen.findByText("Added 1 crew member from today's timecard.")).toBeTruthy();
      expect(list).toHaveLength(2);
      expect(list[0]).toMatchObject({ signed_at: '2026-12-10T12:00:00Z', signature_path: 's.png' });
      expect(list[1]).toMatchObject({ employee_id: 'e2', signed_at: null });
      expect(ops('safety_meeting_attendee', 'update')).toEqual([]);
      await waitFor(() => expect(screen.getByRole('button', { name: PULL }).disabled).toBe(false));
      fireEvent.click(screen.getByRole('button', { name: PULL }));
      expect(await screen.findByText(/already on the attendance list/)).toBeTruthy();
      expect(list).toHaveLength(2);
      clean();
    });
    it(`${where}: no crew, nothing written`, async () => {
      Object.assign(state.tables, { safety_meeting: [meeting], safety_meeting_attendee: [], time_card: [] });
      await open();
      fireEvent.click(await screen.findByRole('button', { name: PULL }));
      expect(await screen.findByText('No timecard crew found for this job and date.')).toBeTruthy();
      expect(ops('safety_meeting_attendee', 'insert')).toEqual([]);
    });
  }
});
