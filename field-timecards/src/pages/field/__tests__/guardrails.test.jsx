// F2 and F3: no assistant features or wording anywhere in the Field App, Allen colors only in
// field.css, and touch / accessibility basics on every field page.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor, fireEvent, cleanup } from '@testing-library/react';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';

const state = vi.hoisted(() => ({ tables: {}, session: null }));
vi.mock('../../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../../test/fakeDb.js');
  return { db: makeFakeDb(state.tables), must: ({ data, error }) => { if (error) throw error; return data; }, friendly: (e) => String(e?.message || e), rpc: async () => null, configured: true };
});
vi.mock('../../../lib/session.jsx', () => ({ useSession: () => state.session, SessionProvider: ({ children }) => children }));
vi.mock('../../card/DiaryTab.jsx', () => ({ photoCall: async () => ({ photos: [] }), shrinkImage: async () => '', default: () => null }));

const kit = await import('./kit.jsx');
const { default: FieldApp } = await import('../FieldApp.jsx');

export const FIELD_ROUTES = [
  '/field', '/field/job-analysis', '/field/time-card-review', '/field/daily-digest', '/field/project-controls', '/field/project-controls/issues',
  '/field/diary', '/field/photos', '/field/time-card', '/field/meetings', '/field/meetings/m1', '/field/forms', '/field/forms/new', '/field/forms/f1',
  '/field/materials', '/field/materials/add', '/field/inspections', '/field/near-miss', '/field/incidents', '/field/incidents/new', '/field/incidents/i1',
  '/field/observations', '/field/job-notes',
  // Repair Requests and Truck Orders: lists, new and existing
  '/field/repair-requests', '/field/repair-requests/new', '/field/repair-requests/r1', '/field/truck-orders', '/field/truck-orders/new', '/field/truck-orders/t1',
  // Pass C (Section D) screens and their sheets' starting points
  '/field/meetings/new', '/field/forms/new?inspect=1', '/field/forms/new?template=t1', '/field/incidents/new?tab=forms',
  // Read-only Allen data: Crew Schedule, QC Tests, Fleet
  '/field/schedule', '/field/qc', '/field/fleet',
  // KYTC bid items and proposal pages, reference links
  '/field/bid-items', '/field/references',
];
export const ALLEN_DATA_ROUTES = ['/field/schedule', '/field/qc', '/field/fleet'];
export const REQUEST_ROUTES = ['/field/repair-requests', '/field/repair-requests/new', '/field/repair-requests/r1', '/field/truck-orders', '/field/truck-orders/new', '/field/truck-orders/t1'];
export const PASS_C_ROUTES = ['/field/meetings', '/field/meetings/new', '/field/forms', '/field/forms/new', '/field/inspections', '/field/near-miss',
  '/field/incidents', '/field/incidents/new', '/field/observations'];
const BANNED = [/\bAI\b/, /ask anything/i, /assistant/i, /HCSS AI/i, /✦/];

const ALLOWED_HEX = new Set(['#166534', '#14532d', '#0f3f22', '#15803d', '#e7f2ea', '#ff9900', '#e08600', '#f59e0b',
  '#f2f2f2', '#f2f2f7', '#d1d1d6', '#e9e9e9', '#e5e5e5', '#c8c8c8', '#c7c7cc', '#fff', '#ffffff', '#000']);

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  kit.resetTables(state, [kit.card()]);
  Object.assign(state.tables, {
    equipment_repair_request: [{ id: 'r1', equipment_no: '412', job_number: '100800', problem: 'Hydraulic leak', priority: 'down', status: 'open', reported_by: 'jason@allen.test', reported_at: '2026-12-10T12:00:00Z' }],
    truck_order: [{ id: 't1', job_number: '100800', order_date: '2026-12-11', needed_at: '2026-12-11T12:00:00Z', tons: 400, truck_count: 12, status: 'requested', requested_by: 'jason@allen.test' }],
  });
  kit.pickJob();
});

const settle = async () => { await waitFor(() => expect(document.querySelector('.fa-page')).toBeTruthy()); await new Promise((r) => setTimeout(r, 0)); };

describe('no assistant wording on any Field page (F2)', () => {
  for (const who of ['foreman', 'office']) {
    it(`every /field route for ${who}`, async () => {
      state.session = kit.session(who === 'office' ? kit.OFFICE : kit.ME);
      for (const path of FIELD_ROUTES) {
        await kit.renderField(path, FieldApp);
        await settle();
        const text = document.body.textContent;
        const labels = [...document.querySelectorAll('[aria-label],[placeholder],[title]')].map((e) => `${e.getAttribute('aria-label') || ''} ${e.getAttribute('placeholder') || ''} ${e.getAttribute('title') || ''}`).join(' ');
        for (const re of BANNED) {
          expect(re.test(text), `${path} text matches ${re}`).toBe(false);
          expect(re.test(labels), `${path} labels match ${re}`).toBe(false);
        }
        cleanup();
      }
    });
  }

  it('no assistant wording in the Field App source either', () => {
    const dirs = ['src/components/field', 'src/pages/field'];
    const files = dirs.flatMap((d) => readdirSync(resolve(process.cwd(), d)).filter((f) => /\.(jsx?|css)$/.test(f)).map((f) => join(d, f)));
    files.push('src/lib/allenLinks.js', 'src/lib/allenData.js', 'src/pages/LiveData.jsx', 'src/lib/fieldApp.js', 'src/lib/fieldOps.js', 'src/lib/deviceMode.js', 'src/lib/fieldQueue.js', 'src/lib/projectControls.js', 'src/lib/fieldSafety.js', 'src/lib/qr.js',
      'src/lib/voiceLog.js', 'src/lib/voiceLogKeywords.js', 'src/lib/voiceDictation.js');
    for (const f of files) {
      const src = readFileSync(resolve(process.cwd(), f), 'utf8');
      for (const re of [/\bAI\b/, /ask anything/i, /HCSS AI/i, /✦/]) expect(re.test(src), `${f} matches ${re}`).toBe(false);
    }
  });
});

describe('Diary in Voice Log mode carries no assistant wording (F2)', () => {
  const VOICE_BANNED = [...BANNED, /smart/i, /\bA\.I\.?\b/, /artificial intelligence/i, /robot/i, /sparkle/i, /🤖|✨/];
  const check = (where) => {
    const text = document.body.textContent;
    const labels = [...document.querySelectorAll('[aria-label],[placeholder],[title],[alt]')].map((e) => ['aria-label', 'placeholder', 'title', 'alt'].map((a) => e.getAttribute(a) || '').join(' ')).join(' ');
    const classes = [...document.querySelectorAll('[class]')].map((e) => e.getAttribute('class')).join(' ');
    for (const re of VOICE_BANNED) {
      expect(re.test(text), `${where} text matches ${re}`).toBe(false);
      expect(re.test(labels), `${where} labels match ${re}`).toBe(false);
    }
    expect(/\bai\b|sparkle|robot/i.test(classes), `${where} class names`).toBe(false);
  };

  for (const who of ['foreman', 'office']) {
    for (const speech of [false, true]) {
      it(`/field/diary in Voice Log for ${who}, dictation ${speech ? 'available' : 'not available'}`, async () => {
        state.session = kit.session(who === 'office' ? kit.OFFICE : kit.ME);
        kit.resetTables(state, [kit.card({ diary: 'Working conditions: Dry\n\nCrew arrived, paving and tack. Major issue: roller down, rain delay at the plant.\n\nTags: QAQC' })]);
        localStorage.setItem('taccon_field_diary_mode', 'voice');
        if (speech) window.webkitSpeechRecognition = class { start() {} stop() { this.onend?.(); } };
        try {
          await kit.renderField('/field/diary', FieldApp);
          await settle();
          expect(document.querySelector('.fa-voicelog')).toBeTruthy();
          expect(screen.getByRole('tab', { name: 'Voice Log' }).getAttribute('aria-selected')).toBe('true');
          expect(document.querySelector('.fa-vl-preview mark')).toBeTruthy();
          expect(screen.getAllByRole('button', { name: /^Add tag / }).length).toBeGreaterThan(0);
          check('Voice Log');
          if (speech) {
            fireEvent.click(screen.getByRole('button', { name: 'Start Dictation' }));
            check('Voice Log while listening');
          } else {
            expect(screen.getByText("Voice dictation isn't available in this browser — type below")).toBeTruthy();
          }
          fireEvent.click(screen.getByRole('button', { name: 'Add tags' }));
          check('Voice Log tag picker');
          for (const el of document.querySelectorAll('.fa-app button, .fa-app a')) {
            expect((el.getAttribute('aria-label') || el.textContent || '').trim(), el.outerHTML.slice(0, 120)).not.toBe('');
          }
        } finally {
          delete window.webkitSpeechRecognition;
          cleanup();
        }
      });
    }
  }

  it('the Voice Log sources use the Allen palette only and name no assistant features', () => {
    for (const f of ['src/pages/field/FieldVoiceLog.jsx', 'src/pages/field/FieldDiary.jsx', 'src/lib/voiceLog.js', 'src/lib/voiceLogKeywords.js', 'src/lib/voiceDictation.js']) {
      const src = readFileSync(resolve(process.cwd(), f), 'utf8');
      expect(/#[0-9a-fA-F]{3,8}\b/.test(src), `${f} has a hard-coded color`).toBe(false);
      expect(/\b(blue|navy|teal|purple)\b/i.test(src), `${f} names an off-brand color`).toBe(false);
      for (const re of [/\bAI\b/, /smart/i, /artificial intelligence/i, /robot/i, /sparkle/i, /🤖|✨|✦/]) expect(re.test(src), `${f} matches ${re}`).toBe(false);
    }
  });

  it('the Voice Log styles keep the Allen orange accent and 44 px taps', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/components/field/field.css'), 'utf8');
    const vl = css.slice(css.indexOf('Field Diary: Standard | Voice Log'));
    expect(vl).toMatch(/\.fa-vl-hit \{[^}]*background: var\(--accent\)/);
    expect(vl).toMatch(/\.fa-vl-label \{[^}]*background: var\(--accent\)/);
    expect(vl).toMatch(/\.fa-vl-alert \{[^}]*underline[^}]*var\(--bad\)/);
    expect(vl).toMatch(/\.fa-vl-wx-pill\.fine \{[^}]*var\(--primary/);
    expect(vl).toMatch(/\.fa-vl-mic \{[^}]*min-height: var\(--tap\)/);
    expect(vl).toMatch(/\.fa-seg\.fa-diary-mode button \{[^}]*min-height: var\(--tap\)/);
  });
});

describe('Allen palette only (F2)', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/components/field/field.css'), 'utf8');
  it('field.css uses only the allowed hex colors', () => {
    const hexes = (css.match(/#[0-9a-fA-F]{3,8}\b/g) || []).map((h) => h.toLowerCase());
    expect(hexes.length).toBeGreaterThan(0);
    for (const h of hexes) expect(ALLOWED_HEX.has(h), `${h} is not an Allen color`).toBe(true);
  });
  it('no off-brand color names', () => {
    expect(/blue|navy|teal|purple/i.test(css)).toBe(false);
  });
  it('the field tokens keep Allen green and the orange badge', () => {
    const tokens = readFileSync(resolve(process.cwd(), 'src/tokens.css'), 'utf8');
    expect(tokens).toContain('--primary: #166534;');
    expect(tokens).toContain('--accent: #ff9900;');
    expect(tokens).toContain('--fa-badge-top: var(--accent)');
    expect(tokens).toContain('--fa-seg-on: #0f3f22');
  });
  it('the Allen logo is on the Work Plan bar', async () => {
    state.session = kit.session(kit.ME);
    await kit.renderField('/field', FieldApp);
    expect(document.querySelector('.fa-footer svg.allen-logo.fa-logo')).toBeTruthy();
    expect(document.querySelector('.fa-footer').textContent).toContain('Construction');
  });
});

describe('touch and accessibility (F3)', () => {
  it('focus ring, 44 px taps and reduced motion in field.css', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/components/field/field.css'), 'utf8');
    expect(css).toContain('outline: 2px solid var(--accent)');
    expect(css).toContain('prefers-reduced-motion');
    const tokens = readFileSync(resolve(process.cwd(), 'src/tokens.css'), 'utf8');
    expect(tokens).toMatch(/\.fa-app \{[^}]*--tap: 44px/);
  });

  it('every button and link on the field pages has an accessible name', async () => {
    state.session = kit.session(kit.OFFICE);
    for (const path of ['/field', '/field/diary', '/field/photos', '/field/time-card', '/field/materials', '/field/materials/add',
      '/field/job-analysis', '/field/time-card-review', '/field/daily-digest', '/field/project-controls', '/field/project-controls/pcos', ...PASS_C_ROUTES, ...REQUEST_ROUTES, ...ALLEN_DATA_ROUTES]) {
      await kit.renderField(path, FieldApp);
      await settle();
      for (const el of document.querySelectorAll('.fa-app button, .fa-app a, .fa-app label.fa-fab')) {
        const name = (el.getAttribute('aria-label') || el.textContent || '').trim();
        expect(name, `${path}: ${el.outerHTML.slice(0, 120)}`).not.toBe('');
      }
      cleanup();
    }
  });

  it('Work Plan tiles and header buttons are named', async () => {
    state.session = kit.session(kit.OFFICE);
    await kit.renderField('/field', FieldApp);
    for (const name of ['Sync', 'List view', 'Settings', 'Change Job', 'Send All Transactions(0)']) expect(screen.getByRole('button', { name })).toBeTruthy();
    for (const name of ['Job Analysis', 'Time Card Review', 'Daily Digest', 'Project Controls', 'Diary', 'Photos', 'Time Card', 'Meetings', 'Forms', 'Materials & Subs', 'Inspections', 'Near Miss', 'Incidents', 'Observations', 'Repair Requests', 'Truck Orders', 'Job Notes', 'Crew Schedule', 'QC Tests', 'Fleet', 'Bid Items & Specs', 'Field References']) {
      expect(screen.getByRole('link', { name })).toBeTruthy();
    }
  });

  it('segmented controls are tablists with aria-selected tabs; sheets are modal dialogs', async () => {
    state.session = kit.session(kit.ME);
    await kit.renderField('/field', FieldApp);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const dialog = screen.getByRole('dialog', { name: 'Settings' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false']);
    expect(dialog.contains(document.activeElement)).toBe(true);
  });
});

describe('Pass C safety screens (Section D guards)', () => {
  it('every safety tool opens its own Field App screen, not the full-page bridge', async () => {
    state.session = kit.session(kit.ME);
    for (const path of PASS_C_ROUTES) {
      await kit.renderField(path, FieldApp);
      await settle();
      expect(document.body.textContent, path).not.toMatch(/Opens the full .* page/);
      expect(document.querySelector('.fa-pagehead'), path).toBeTruthy();
      cleanup();
    }
  });

  it('the open sheets and pop-ups of the safety screens carry no assistant wording', async () => {
    state.session = kit.session(kit.OFFICE);
    const banned = (where) => {
      const text = document.body.textContent;
      for (const re of BANNED) expect(re.test(text), `${where} matches ${re}`).toBe(false);
    };
    await kit.renderField('/field/incidents/new', FieldApp);
    await settle();
    fireEvent.click(screen.getByRole('tab', { name: 'Forms' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add Form' }));
    banned('Add Form pop-up');
    cleanup();
    await kit.renderField('/field/near-miss', FieldApp);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: /^Type: / }));
    banned('Near Miss type sheet');
    cleanup();
    await kit.renderField('/field/meetings/new', FieldApp);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Add Attendees' }));
    banned('Add Attendees pop-up');
    cleanup();
  });

  it('the Pass C sources use the Allen palette only (no hard-coded colors outside field.css)', () => {
    const files = ['FieldMeetings', 'FieldMeetingDetail', 'FieldForms', 'FieldAddForm', 'FieldInspections', 'FieldNearMiss', 'FieldIncidents', 'FieldIncidentForm', 'FieldObservations']
      .map((n) => `src/pages/field/${n}.jsx`).concat(['src/components/field/EmployeePickerModal.jsx', 'src/components/field/QrScanner.jsx', 'src/components/field/PickSheet.jsx']);
    for (const f of files) {
      const src = readFileSync(resolve(process.cwd(), f), 'utf8');
      expect(/#[0-9a-fA-F]{3,8}\b/.test(src), `${f} has a hard-coded color`).toBe(false);
      expect(/\b(blue|navy|teal|purple)\b/i.test(src), `${f} names an off-brand color`).toBe(false);
    }
  });
});

describe('Repair Requests and Truck Orders screens (Section F guards)', () => {
  it('both open their own Field App screen with < Home, no desktop links and no assistant wording', async () => {
    for (const who of [kit.ME, kit.OFFICE]) {
      state.session = kit.session(who);
      for (const path of REQUEST_ROUTES) {
        await kit.renderField(path, FieldApp);
        await settle();
        expect(document.querySelector('.fa-pagehead'), path).toBeTruthy();
        expect(screen.getByTestId('where').textContent, path).toMatch(/^\/field\//);
        for (const a of document.querySelectorAll('.fa-app a[href]')) expect(a.getAttribute('href'), path).toMatch(/^\/field(\/|$)/);
        const text = document.body.textContent;
        for (const re of BANNED) expect(re.test(text), `${path} matches ${re}`).toBe(false);
        cleanup();
      }
    }
    state.session = kit.session(kit.ME);
    for (const path of ['/field/repair-requests', '/field/truck-orders']) {
      await kit.renderField(path, FieldApp);
      await settle();
      expect(screen.getByRole('link', { name: /Home/ }).getAttribute('href'), path).toBe('/field');
      cleanup();
    }
  });

  it('the unit picker sheet carries no assistant wording', async () => {
    state.session = kit.session(kit.ME);
    await kit.renderField('/field/repair-requests/new', FieldApp);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: /^Unit: / }));
    const text = document.body.textContent;
    for (const re of BANNED) expect(re.test(text), `unit sheet matches ${re}`).toBe(false);
  });

  it('the sources use the Allen palette only and name no assistant features', () => {
    for (const f of ['src/pages/field/FieldRepairRequests.jsx', 'src/pages/field/FieldTruckOrders.jsx', 'src/pages/field/FieldRequestsCommon.jsx', 'src/lib/fieldOps.js']) {
      const src = readFileSync(resolve(process.cwd(), f), 'utf8');
      expect(/#[0-9a-fA-F]{3,8}\b/.test(src), `${f} has a hard-coded color`).toBe(false);
      expect(/\b(blue|navy|teal|purple)\b/i.test(src), `${f} names an off-brand color`).toBe(false);
      for (const re of [/\bAI\b/, /ask anything/i, /assistant/i, /HCSS AI/i, /smart/i, /artificial intelligence/i, /✦|✨|🤖/]) expect(re.test(src), `${f} matches ${re}`).toBe(false);
    }
  });

  it('the request styles keep Allen green, the orange accent for units down, and 44 px taps', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/components/field/field.css'), 'utf8');
    const rq = css.slice(css.indexOf('Repair Requests and Truck Orders (Field App)'));
    expect(rq).toMatch(/\.fa-seg\.fa-req-seg button \{[^}]*min-height: var\(--tap\)/);
    expect(rq).toMatch(/\.fa-req-row \{[^}]*var\(--primary\)/);
    expect(rq).toMatch(/\.fa-req-row\.rq-down \{[^}]*var\(--accent\)/);
    expect(rq).toMatch(/\.fa-req-chip\.p-down \{[^}]*background: var\(--accent\)/);
  });
});

describe('Crew Schedule, QC Tests and Fleet screens (Section F guards)', () => {
  it('each opens its own Field App screen with < Home back to /field', async () => {
    state.session = kit.session(kit.ME);
    for (const path of ALLEN_DATA_ROUTES) {
      await kit.renderField(path, FieldApp);
      await settle();
      expect(document.querySelector('.fa-pagehead'), path).toBeTruthy();
      expect(screen.getByTestId('where').textContent, path).toBe(path);
      expect(screen.getByRole('link', { name: /Home/ }).getAttribute('href'), path).toBe('/field');
      cleanup();
    }
  });

  it('the sources use the Allen palette only and name no assistant features', () => {
    for (const f of ['src/pages/field/FieldSchedule.jsx', 'src/pages/field/FieldQc.jsx', 'src/pages/field/FieldFleet.jsx', 'src/pages/field/FieldAllenCommon.jsx', 'src/lib/allenLinks.js']) {
      const src = readFileSync(resolve(process.cwd(), f), 'utf8');
      expect(/#[0-9a-fA-F]{3,8}\b/.test(src), `${f} has a hard-coded color`).toBe(false);
      expect(/\b(blue|navy|teal|purple)\b/i.test(src), `${f} names an off-brand color`).toBe(false);
      for (const re of [/\bAI\b/, /ask anything/i, /assistant/i, /HCSS AI/i, /smart/i, /artificial intelligence/i, /✦|✨|🤖/]) expect(re.test(src), `${f} matches ${re}`).toBe(false);
    }
  });

  it('the styles keep Allen green rows, the orange accent and 44 px taps', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/components/field/field.css'), 'utf8');
    const al = css.slice(css.indexOf('Allen data (Field App): Crew Schedule, QC Tests, Fleet'));
    expect(al).toMatch(/\.fa-allen-list \.fa-allen-row \{[^}]*var\(--primary\)/);
    expect(al).toMatch(/\.fa-allen-list \.fa-allen-row \{[^}]*min-height: var\(--tap\)/);
    expect(al).toMatch(/\.fa-allen-row\.mine \{[^}]*var\(--accent\)/);
    expect(al).toMatch(/\.fa-allen-note \{[^}]*var\(--accent\)/);
    expect(al).toMatch(/a\.fa-qchub \{[^}]*min-height: var\(--tap\)/);
  });
});
