import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { makeFakeDb } from '../../test/fakeDb.js';
import {
  contractIdCandidates, filterBidItems, filterPages, sortPages, pagePreview, markParts, pageName, addendumName, loadKytcContract,
} from '../kytcContract.js';
import { REFERENCE_SECTIONS, referenceSections } from '../references.js';
import { NOTE_TEMPLATES, templateText, insertTemplate, insertIntoDiary, filledNote } from '../noteTemplates.js';
import { parseDiary, formatDiary } from '../digest.js';
import { buildOwnerReport, scrubMoney, weatherSummary, ownerFileName } from '../ownerReport.js';
import { ownerReportPdf } from '../ownerPdf.js';
import { loadTimecardCrew, crewToAdd, crewRows, crewMessage, NO_CREW } from '../meetingCrew.js';

const COMPETITORS = /heavy ?job|heavy ?bid|hcss/i;

describe('KYTC bid items and proposal pages', () => {
  const items = [
    { id: 1, section: '0001 - PAVING', line: '0010', bid_code: '00388', description: 'CL3 ASPH SURF 0.38B PG64-22', quantity: 1200, unit: 'TON' },
    { id: 2, section: '0002 - DRAINAGE', line: '0020', bid_code: '01987', description: 'STORM SEWER PIPE-18 IN', quantity: 300, unit: 'LF', revision_note: 'REVISED 8-15-25' },
  ];
  const pages = [
    { id: 11, contract_id: '221327', addendum_no: 1, pdf_page: 3, page_no: 3, page_label: 'Special Note', is_current: true, body: 'Night work is required. '.repeat(20) + 'Lane closures end at 6 AM.' },
    { id: 12, contract_id: '221327', addendum_no: 0, pdf_page: 9, page_no: 9, page_label: 'Special Note', is_current: false, body: 'Lane closures end at 5 AM.' },
  ];

  it('looks the contract up by CID: as stored, and as six digits', () => {
    expect(contractIdCandidates('221327')).toEqual(['221327']);
    expect(contractIdCandidates(' 0221327 ')).toEqual(['0221327', '221327']);
    expect(contractIdCandidates('26-1109')).toEqual(['26-1109', '261109']);
    expect(contractIdCandidates('CID 251026 / 251027')).toEqual(['CID 251026 / 251027', '251026', '251027']);
    for (const v of [null, undefined, '', '  ']) expect(contractIdCandidates(v)).toEqual([]);
  });
  it('searches bid items by code, words in any order, and revision note', () => {
    expect(filterBidItems(items, '')).toHaveLength(2);
    expect(filterBidItems(items, 'surf ASPH').map((r) => r.id)).toEqual([1]);
    expect(filterBidItems(items, '01987').map((r) => r.id)).toEqual([2]);
    expect(filterBidItems(items, 'revised').map((r) => r.id)).toEqual([2]);
    expect(filterBidItems(items, 'guardrail')).toEqual([]);
  });
  it('searches current pages by default and every page on request', () => {
    expect(filterPages(pages, { q: 'lane closures' }).map((p) => p.id)).toEqual([11]);
    expect(filterPages(pages, { q: 'lane closures', all: true }).map((p) => p.id)).toEqual([11, 12]);
    expect(filterPages(pages, { q: 'special note 5', all: true }).map((p) => p.id)).toEqual([12]);
    expect(sortPages(pages).map((p) => p.id)).toEqual([12, 11]);
  });
  it('previews around the match and marks it, with odd characters typed safely', () => {
    const p = pagePreview(pages[0].body, 'closures');
    expect(p).toContain('Lane closures end');
    expect(p.startsWith('… ')).toBe(true);
    expect(markParts('Lane closures', 'CLOSURES').filter((x) => x.hit).map((x) => x.text)).toEqual(['closures']);
    expect(markParts('5 (a) $', '(a) $').filter((x) => x.hit)).toHaveLength(2);
    expect(pageName(pages[0])).toBe('Page 3 · Special Note');
    expect(addendumName(0)).toBe('Original proposal');
    expect(addendumName(2)).toBe('Addendum 2');
  });
  it('loads by CID only, reads only, and tells empty from refused', async () => {
    const t = { v_jobs: [{ job_number: '122107', cid: '221327' }], 'public.contract_bid_items': items, 'public.proposal_pages': pages, 'public.proposal_addenda': [] };
    const db = makeFakeDb(t);
    const r = await loadKytcContract(db, '122107');
    expect(r).toMatchObject({ state: 'ok', items: [{ id: 1 }, { id: 2 }] });
    const ids = db.calls.flatMap((c) => c.ops).filter((o) => o[0] === 'in' && o[1] === 'contract_id').map((o) => o[2]);
    expect(ids).toEqual([['221327'], ['221327'], ['221327']]);
    expect(db.calls.flatMap((c) => c.ops).some((o) => ['insert', 'update', 'upsert', 'delete'].includes(o[0]))).toBe(false);
    // No CID: nothing is looked up by job number.
    const none = makeFakeDb({ ...t, v_jobs: [{ job_number: '122107', cid: null }] });
    expect((await loadKytcContract(none, '122107')).state).toBe('empty');
    expect(none.calls.map((c) => c.table)).toEqual(['v_jobs']);
    const refused = makeFakeDb({ v_jobs: t.v_jobs, 'public.contract_bid_items': new Error('permission denied') });
    expect((await loadKytcContract(refused, '122107')).state).toBe('blocked');
  });
});

describe('Field references', () => {
  const urls = (s) => s.flatMap((x) => x.links.map((l) => l.url));
  it('holds exactly the five curated https addresses', () => {
    expect(urls(REFERENCE_SECTIONS)).toEqual([
      'https://transportation.ky.gov/Highway-Design/Pages/Standard-Drawings.aspx', 'https://mutcd.fhwa.dot.gov/',
      'https://www.osha.gov/laws-regs/regulations/standardnumber/1926', 'https://www.msha.gov/regulations/standards-regulations',
      'https://www.expensetrack.com/',
    ]);
  });
  it("adds Allen's fueling portal only when an admin saved a web address", () => {
    expect(urls(referenceSections({}))).toHaveLength(5);
    expect(urls(referenceSections({ comdata: 'javascript:alert(1)' }))).toHaveLength(5);
    expect(urls(referenceSections({ comdata: 'https://fuel.example/' })).pop()).toBe('https://fuel.example/');
  });
});

describe('Field note templates', () => {
  it('has the four trades, each with its own headings', () => {
    expect(NOTE_TEMPLATES.map((t) => t.label)).toEqual(['Grading', 'Pipeline', 'Paving / Milling', 'Utility / Delay']);
    for (const t of NOTE_TEMPLATES) {
      expect(t.fields[t.fields.length - 1]).toBe('Next Day Plan');
      expect(t.fields.some((f) => /Station/.test(f))).toBe(true);
      expect(t.fields.some((f) => /Crew/.test(f))).toBe(true);
      expect(t.fields.some((f) => /Weather/.test(f))).toBe(true);
    }
  });
  for (const { key, title } of NOTE_TEMPLATES) {
    it(`${title}: fills an empty note, goes below typed text, survives the diary format`, () => {
      expect(insertTemplate('', key)).toBe(templateText(key));
      expect(insertTemplate('  Typed by hand \n', key)).toBe(`  Typed by hand\n\n${templateText(key)}`);
      const d = parseDiary(formatDiary({ conditions: 'Dry', notes: insertTemplate('Mine', key), tags: ['Paving'] }));
      expect(d.conditions).toBe('Dry');
      expect(d.tags).toEqual(['Paving']);
      expect(d.notes).toBe(insertTemplate('Mine', key).trim());
    });
  }
  it('never cuts typed text to make room', () => {
    expect(insertTemplate('x'.repeat(100), 'grading', 120)).toBeNull();
    expect(insertIntoDiary('x\n\nTags: A', 'grading', 20)).toBeNull();
  });
  it('keeps the Tags line last in a whole diary', () => {
    const next = insertIntoDiary('Working conditions: Wet\n\nHauled rock\n\nTags: Rain out', 'pipeline');
    const d = parseDiary(next);
    expect(d).toMatchObject({ conditions: 'Wet', tags: ['Rain out'] });
    expect(d.notes.startsWith('Hauled rock\n\nPIPELINE')).toBe(true);
    expect(parseDiary(insertIntoDiary('Tags: Rain out', 'pipeline')).tags).toEqual(['Rain out']);
  });
  it('filledNote drops headings left blank, and only those', () => {
    expect(filledNote(templateText('grading'))).toBe('');
    expect(filledNote(templateText('grading').replace('Work Completed: ', 'Work Completed: Sta 10 to 12'))).toBe('GRADING\nWork Completed: Sta 10 to 12');
    expect(filledNote('Visitors:\nJoe from the state')).toBe('Visitors:\nJoe from the state');
  });
});

describe('Customer / Owner export', () => {
  const job = { job_number: '226436', job_name: 'US 60 Resurfacing', customer: 'KYTC District 7', markup: 15 };
  const input = {
    job, from: '2026-12-07', to: '2026-12-07',
    cards: [
      { id: 'C1', job_number: '226436', work_date: '2026-12-07', status: 'approved', foreman_name: 'SECRETFOREMAN', labor_cost: 4321, diary: 'Working conditions: Dry and cold\n\nPaved the east lane. Crew overtime cost $1,250.00 today. Opened to traffic at 4 PM.\n\nTags: SECRETTAG' },
      { id: 'C9', job_number: '226436', work_date: '2026-12-07', status: 'rejected', diary: 'REJECTEDDIARY' },
      { id: 'C8', job_number: '999999', work_date: '2026-12-07', status: 'approved', diary: 'OTHERJOBDIARY' },
    ],
    prod: [
      { card_id: 'C1', code: '572100', description: 'Asphalt surface', unit: 'ton', quantity: 300, labor_hours: 987, internal_note: 'SECRETINTERNAL', inspector_note: 'Passed density. Unit price is 95.00 per ton.', unit_cost: 77.77 },
      { card_id: 'C1', code: '999000', description: 'Traffic allowance', unit: '$', quantity: 5555 },
      { card_id: 'C8', code: '1', description: 'OTHERJOBWORK', unit: 'ea', quantity: 1 },
    ],
    photos: [{ id: 'p1', card_id: 'C1', url: 'https://x/p1', caption: 'East lane tie-in' }, { id: 'p2', card_id: 'C9', caption: 'REJECTEDPHOTO' }],
    weather: { '2026-12-07': { 7: { temp: 31, code: 3, precip: 0 }, 12: { temp: 48, code: 3, precip: 0.1 } } },
  };
  const pdfText = (doc) => doc.output().replace(/\\([()])/g, '$1');

  it('keeps weather, diary, quantities, inspector notes and captions, and nothing else', () => {
    const r = buildOwnerReport(input);
    expect(r).toEqual({
      title: 'Daily Report', job_number: '226436', job_name: 'US 60 Resurfacing', customer: 'KYTC District 7', from: '2026-12-07', to: '2026-12-07', totals: [],
      days: [{
        date: '2026-12-07',
        weather: expect.stringMatching(/High 48°F \/ Low 31°F · Precipitation 0\.10 in$/),
        diary: [{ conditions: 'Dry and cold', notes: 'Paved the east lane. Opened to traffic at 4 PM.' }],
        production: [{ code: '572100', description: 'Asphalt surface', quantity: 300, unit: 'ton' }],
        notes: [{ code: '572100', description: 'Asphalt surface', text: 'Passed density.' }],
        photos: [{ id: 'p1', url: 'https://x/p1', caption: 'East lane tie-in' }],
      }],
    });
    expect(ownerFileName(r)).toBe('daily_report_226436_2026-12-07.pdf');
  });
  it('drops sentences about money and keeps field wording', () => {
    for (const s of ['Labor cost was high.', 'Wages went up.', 'Markup 15%.', 'Labor rate is 42.', 'Paid 35/hr.', 'About 900 dollars.', 'T&M work billed.', 'Pay was short.', 'USD 40']) expect(scrubMoney(s), s).toBe('');
    for (const s of ['Used cost code 1001.', 'Application rate 0.05 gal/sy.', 'Pay item 0010 finished.', 'Placed 200 tons per hour.', 'Priceville Road closed.']) expect(scrubMoney(s), s).toBe(s);
    expect(scrubMoney('Rolled lane 2; spent $1.50 a ton; swept up')).toBe('Rolled lane 2; swept up');
  });
  it('the PDF prints the public parts with no dollar sign, internal note, name or competitor', () => {
    const t = pdfText(ownerReportPdf(buildOwnerReport({ ...input, job: { ...job, job_name: 'US 60 $ Resurfacing' } })));
    for (const s of ['ALLEN', 'Daily Report', '226436', 'KYTC District 7', 'Dry and cold', 'Asphalt surface', '300', 'Passed density.', 'East lane tie-in', 'Open-Meteo.com', 'Page 1 of']) expect(t, s).toContain(s);
    const shown = [...t.matchAll(/\((.*?)\) Tj/g)].map((m) => m[1]).join('\n');
    expect(shown).toContain('Passed density.');
    expect(shown).not.toMatch(/\$|SECRET|REJECTED|OTHERJOB|1,250|5,?555|77\.77|4321|987|95\.00/);
    expect(shown).not.toMatch(/\b(cost|rate|wage|markup|dollar)/i);
    expect(shown).not.toMatch(COMPETITORS);
  });
  it('a week adds period totals and one block per day', () => {
    const r = buildOwnerReport({ ...input, kind: 'weekly', to: '2026-12-13', cards: [...input.cards, { id: 'C2', work_date: '2026-12-08', status: 'submitted' }], prod: [...input.prod, { card_id: 'C2', code: '572100', description: 'Asphalt surface', unit: 'ton', quantity: 0.1 }] });
    expect(r.title).toBe('Weekly Report');
    expect(r.days.map((d) => d.date)).toEqual(['2026-12-07', '2026-12-08']);
    expect(r.totals).toEqual([{ code: '572100', description: 'Asphalt surface', quantity: 300.1, unit: 'ton' }]);
    expect(weatherSummary({})).toBe('');
  });
  it('the loader never asks the database for internal notes, hours or costs', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/lib/ownerData.js'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    expect(src).not.toMatch(/internal_note|labor_hours|equipment_hours|_cost|rate|select\('\*'\)/);
  });
});

describe('Pull crew from the timecard', () => {
  const crew = [
    { id: 'e2', employee_no: '2', first_name: 'Ana', last_name: 'Lopez' },
    { id: 'e1', employee_no: '1', first_name: 'Bill', last_name: 'Hardin' },
  ];
  it('reads the job and date, each person once, by name', async () => {
    const db = makeFakeDb({ time_card: [{ id: 'c1' }, { id: 'c2' }], card_employee: [{ employee_id: 'e1' }, { employee_id: 'e1' }, { employee_id: 'e2' }], employee: crew });
    expect((await loadTimecardCrew(db, '100', '2026-12-10')).map((e) => e.id)).toEqual(['e1', 'e2']);
    expect(db.calls[0].ops).toEqual([['select', 'id'], ['eq', 'job_number', '100'], ['eq', 'work_date', '2026-12-10']]);
    expect(db.calls[2].ops.find((o) => o[0] === 'in')[2]).toEqual(['e1', 'e2']);
  });
  it('is empty with no job or card, and throws when a read is refused', async () => {
    expect(await loadTimecardCrew(makeFakeDb({}), null, '2026-12-10')).toEqual([]);
    expect(await loadTimecardCrew(makeFakeDb({}), '100', '2026-12-10')).toEqual([]);
    await expect(loadTimecardCrew(makeFakeDb({ time_card: new Error('refused') }), '100', '2026-12-10')).rejects.toThrow('refused');
  });
  it('skips people already listed, by employee or typed name', () => {
    expect(crewToAdd([{ employee_id: 'e1' }], crew).map((e) => e.id)).toEqual(['e2']);
    expect(crewToAdd([{ employee_id: null, name: 'ana  lopez' }, { employee_id: null, name: 'Hardin, Bill' }], crew)).toEqual([]);
    expect(crewToAdd([], [...crew, crew[0]])).toHaveLength(2);
    expect(crewRows('m1', [crew[1]])).toEqual([{ meeting_id: 'm1', employee_id: 'e1', name: 'Hardin, Bill', signed_at: null }]);
  });
  it('says what happened', () => {
    expect(crewMessage({ found: 6, added: 6 })).toBe("Added 6 crew members from today's timecard.");
    expect(crewMessage({ found: 1, added: 1, isToday: false })).toBe("Added 1 crew member from that day's timecard.");
    expect(crewMessage({ found: 0 })).toBe(NO_CREW);
    expect(crewMessage({ found: 2, added: 0 })).toContain('already on the attendance list');
  });
});

describe('guard: the new files', () => {
  const FILES = ['src/lib/kytcContract.js', 'src/lib/references.js', 'src/lib/noteTemplates.js', 'src/lib/meetingCrew.js', 'src/lib/ownerReport.js', 'src/lib/ownerData.js', 'src/lib/ownerPdf.js',
    'src/components/OwnerExportButton.jsx', 'src/components/NoteTemplates.jsx', 'src/components/ReferenceLinks.jsx', 'src/pages/kytc/KytcContract.jsx', 'src/pages/kytc/kytc.css',
    'src/pages/safety/References.jsx', 'src/pages/field/FieldReferences.jsx', 'src/pages/field/FieldBidItems.jsx'];
  const src = (f) => readFileSync(resolve(process.cwd(), f), 'utf8');
  for (const f of FILES) {
    it(`${f}: Allen palette, no competitor names, no assistant wording`, () => {
      const s = src(f);
      expect(s).not.toMatch(COMPETITORS);
      expect(s).not.toMatch(/\bAI\b|ask anything|assistant|artificial intelligence|sparkle|robot|✦|✨|🤖/i);
      expect(s.match(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/gi) || []).toEqual([]);
      expect(s).not.toMatch(/\b(blue|navy|teal|purple)\b/i);
    });
  }
  it('the PDF uses only Allen green, its tint and Allen orange', () => {
    const colors = [...src('src/lib/ownerPdf.js').matchAll(/\[(\d+), (\d+), (\d+)\]/g)].map((m) => m.slice(1).join(','));
    expect(new Set(colors)).toEqual(new Set(['255,153,0', '231,242,234']));
  });
  it('labels on the setup screens name no competitor', () => {
    const tidy = (f) => src(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(tidy('src/pages/setup/JobDetail.jsx')).not.toMatch(/HeavyBid|HeavyJob|HCSS/);
    expect(tidy('src/pages/setup/RateSets.jsx')).not.toMatch(/HeavyBid|HeavyJob|HCSS/);
    expect(tidy('src/pages/setup/Setup.jsx')).not.toMatch(/HEAVYBID|['"]HeavyBid/);
  });
});
