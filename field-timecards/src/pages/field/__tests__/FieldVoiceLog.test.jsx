import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, fireEvent, waitFor, within, act } from '@testing-library/react';

const state = vi.hoisted(() => ({ tables: {}, session: null, photos: [], photoCall: null }));
vi.mock('../../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../../test/fakeDb.js');
  const db = makeFakeDb(state.tables);
  state.db = db;
  return { db, must: ({ data, error }) => { if (error) throw error; return data; }, friendly: (e) => String(e?.message || e), rpc: async () => null, configured: true };
});
vi.mock('../../../lib/session.jsx', () => ({ useSession: () => state.session, SessionProvider: ({ children }) => children }));
vi.mock('../../card/DiaryTab.jsx', () => ({ photoCall: (...a) => state.photoCall(...a), shrinkImage: async () => 'AAAA', default: () => null }));

const kit = await import('./kit.jsx');
const { default: FieldApp } = await import('../FieldApp.jsx');
const queue = await import('../../../lib/fieldQueue.js');
const { resetWeatherCache } = await import('../../../lib/weather.js');
const { DIARY_MODE_KEY, PHOTO_LABEL_KEY } = await import('../../../lib/voiceLog.js');

const updates = () => state.db.calls.filter((c) => c.table === 'time_card').flatMap((c) => c.ops.filter((o) => o[0] === 'update').map((o) => o[1]));
const notes = () => screen.getByPlaceholderText('What else happened on the job today?');
const open = async () => { await kit.renderField('/field/diary', FieldApp); await waitFor(() => expect(screen.getByPlaceholderText('How was the job site today?')).toBeTruthy()); };
const tab = (name) => screen.getByRole('tab', { name });

// A stand-in for the browser's speech recognition.
function fakeRecognition() {
  const made = [];
  class Rec {
    constructor() { made.push(this); }
    start() { this.started = true; }
    stop() { this.started = false; this.onend?.(); }
    say(parts) { this.onresult?.({ resultIndex: 0, results: parts.map(([t, isFinal]) => Object.assign([{ transcript: t }], { isFinal })) }); }
  }
  return { Rec, made };
}

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); queue.clear(); resetWeatherCache();
  kit.resetTables(state, [kit.card()]);
  state.session = kit.session(kit.ME);
  state.photos = [];
  state.photoCall = vi.fn(async () => ({ photos: state.photos }));
  kit.pickJob();
});
afterEach(() => {
  delete window.SpeechRecognition; delete window.webkitSpeechRecognition;
  vi.unstubAllGlobals();
});

describe('Diary mode toggle (Standard | Voice Log)', () => {
  it('Standard by default: the HeavyJob split, no Voice Log panel, no photo calls', async () => {
    await open();
    const list = screen.getByRole('tablist', { name: 'Diary mode' });
    expect(within(list).getAllByRole('tab').map((t) => [t.textContent, t.getAttribute('aria-selected')])).toEqual([['Standard', 'true'], ['Voice Log', 'false']]);
    expect(document.querySelector('.fa-diary-split')).toBeTruthy();
    expect(document.querySelector('.fa-voicelog')).toBeNull();
    expect(screen.queryByRole('button', { name: /Dictation/ })).toBeNull();
    expect(state.photoCall).not.toHaveBeenCalled();
    expect(localStorage.getItem(DIARY_MODE_KEY)).toBeNull();
  });

  it('switching keeps notes, tags and conditions, saves the choice, and both modes send the same diary', async () => {
    kit.resetTables(state, [kit.card({ diary: 'Tags: Paving' })]);
    await open();
    await screen.findByText('Paving');
    fireEvent.change(screen.getByPlaceholderText('How was the job site today?'), { target: { value: 'Dry' } });
    fireEvent.change(notes(), { target: { value: 'Typed first' } });
    fireEvent.click(tab('Voice Log'));
    expect(localStorage.getItem(DIARY_MODE_KEY)).toBe('voice');
    expect(tab('Voice Log').getAttribute('aria-selected')).toBe('true');
    expect(document.querySelector('.fa-diary-split')).toBeNull();
    expect(document.querySelector('.fa-voicelog')).toBeTruthy();
    expect(notes().value).toBe('Typed first');
    expect(screen.getByText('Paving')).toBeTruthy();
    expect(screen.getByPlaceholderText('How was the job site today?').value).toBe('Dry');
    fireEvent.change(notes(), { target: { value: 'Typed first. Then more' } });
    fireEvent.click(tab('Standard'));
    expect(localStorage.getItem(DIARY_MODE_KEY)).toBe('standard');
    expect(notes().value).toBe('Typed first. Then more');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(updates()).toContainEqual({ diary: 'Working conditions: Dry\n\nTyped first. Then more\n\nTags: Paving' }));
  });

  it('opens in the saved mode', async () => {
    localStorage.setItem(DIARY_MODE_KEY, 'voice');
    await open();
    expect(tab('Voice Log').getAttribute('aria-selected')).toBe('true');
    expect(document.querySelector('.fa-voicelog')).toBeTruthy();
  });

  it('Voice Log offline: the diary waits in the same unsent queue', async () => {
    const store = kit.resetTables(state, [kit.card()]);
    store.fail = new TypeError('Failed to fetch');
    localStorage.setItem(DIARY_MODE_KEY, 'voice');
    await open();
    fireEvent.change(notes(), { target: { value: 'Paved' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Saved on this iPad — will send when online')).toBeTruthy();
    expect(queue.list()[0].payload).toEqual({ card_id: 'c1', diary: 'Paved' });
  });

  it('a submitted card stays read-only in Voice Log', async () => {
    kit.resetTables(state, [kit.card({ status: 'submitted', diary: 'Rained out, delay' })]);
    localStorage.setItem(DIARY_MODE_KEY, 'voice');
    window.webkitSpeechRecognition = fakeRecognition().Rec;
    await open();
    expect(notes().readOnly).toBe(true);
    expect(screen.queryByRole('button', { name: 'Start Dictation' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Add tag / })).toBeNull();
  });
});

describe('Voice Dictation', () => {
  beforeEach(() => localStorage.setItem(DIARY_MODE_KEY, 'voice'));

  it('Start → listening with live words → final words join the notes → Stop', async () => {
    const { Rec, made } = fakeRecognition();
    window.webkitSpeechRecognition = Rec;
    await open();
    fireEvent.change(notes(), { target: { value: 'Mobilized' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start Dictation' }));
    expect(screen.getByText('Listening…')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Stop Dictation' })).toBeTruthy();
    act(() => made[0].say([['crew arrived at', false]]));
    expect(screen.getByTestId('dictation-interim').textContent).toBe('crew arrived at');
    act(() => made[0].say([['crew arrived at six', true]]));
    expect(notes().value).toBe('Mobilized. Crew arrived at six.');
    act(() => made[0].say([['paving started', true]]));
    expect(notes().value).toBe('Mobilized. Crew arrived at six. Paving started.');
    fireEvent.click(screen.getByRole('button', { name: 'Stop Dictation' }));
    expect(screen.getByRole('button', { name: 'Start Dictation' })).toBeTruthy();
    expect(screen.queryByText('Listening…')).toBeNull();
    expect(screen.queryByTestId('dictation-interim')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(updates()).toContainEqual({ diary: 'Mobilized. Crew arrived at six. Paving started.' }));
  });

  it('a blocked microphone shows a quiet note', async () => {
    const { Rec, made } = fakeRecognition();
    window.SpeechRecognition = Rec;
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Start Dictation' }));
    act(() => { made[0].onerror({ error: 'not-allowed' }); made[0].onend(); });
    expect(screen.getByText('Microphone is off for this browser')).toBeTruthy();
  });

  it('no recognition in the browser: quiet note, no Start, everything else still works', async () => {
    state.photos = [{ id: 'p1', url: 'https://x/1.jpg', caption: 'Staging', work_date: kit.today() }];
    await open();
    expect(screen.getByText("Voice dictation isn't available in this browser — type below")).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start Dictation' })).toBeNull();
    fireEvent.change(notes(), { target: { value: 'Paving with a delay' } });
    expect(notes().value).toBe('Paving with a delay');
    expect(screen.getByRole('region', { name: 'Keyword preview' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add tag DELAY' })).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Label for photo 1: Staging' })).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Day weather' })).getByText('Set job location for weather')).toBeTruthy();
  });
});

describe('Keyword highlights and one-tap tags', () => {
  beforeEach(() => localStorage.setItem(DIARY_MODE_KEY, 'voice'));

  it('orange activity pills, red alert marks and flagged issues', async () => {
    await open();
    expect(screen.queryByRole('region', { name: 'Keyword preview' })).toBeNull();
    fireEvent.change(notes(), { target: { value: 'Crew arrived 6:30, milling then tack. Major issue: roller down, inspection at 2.' } });
    const box = screen.getByRole('region', { name: 'Keyword preview' });
    const hits = [...box.querySelectorAll('mark.fa-vl-hit')].map((m) => m.textContent);
    const alerts = [...box.querySelectorAll('mark.fa-vl-alert')].map((m) => m.textContent);
    expect(hits).toEqual(['Crew arrived', 'milling', 'tack', 'inspection']);
    expect(alerts).toEqual(['Major issue', 'down']);
    expect(within(screen.getByRole('list', { name: 'Flagged issues' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['major issue', 'down']);
  });

  it('tapping a suggestion adds the tag to the diary and drops it from the suggestions', async () => {
    kit.resetTables(state, [kit.card({ diary: 'Tags: EQP' })]);
    await open();
    await screen.findByText('EQP');
    fireEvent.change(notes(), { target: { value: 'Rain delay, paver down, waiting on the plant' } });
    expect(screen.getAllByRole('button', { name: /^Add tag / }).map((b) => b.textContent)).toEqual(['+ DELAY', '+ BTPLANT']);
    fireEvent.click(screen.getByRole('button', { name: 'Add tag DELAY' }));
    expect(screen.queryByRole('button', { name: 'Add tag DELAY' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Remove DELAY' })).toBeTruthy();
    fireEvent.click(tab('Standard'));
    expect(screen.getByText('DELAY')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(updates()).toContainEqual({ diary: 'Rain delay, paver down, waiting on the plant\n\nTags: EQP, DELAY' }));
  });

  it('the + tag picker works in Voice Log too', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Add tags' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Tags' })).getByRole('checkbox', { name: 'Visitor' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Remove Visitor' })).toBeTruthy();
  });
});

describe('Inline labeled photo strip', () => {
  beforeEach(() => localStorage.setItem(DIARY_MODE_KEY, 'voice'));

  it("shows the day's photos with label pills; a label the database refuses is kept on this iPad by photo id", async () => {
    state.photos = [
      { id: 'p1', url: 'https://x/1.jpg', caption: 'Tack Coat', work_date: kit.today() },
      { id: 'p2', url: 'https://x/2.jpg', caption: null, work_date: kit.today() },
    ];
    await open();
    const strip = await screen.findByRole('region', { name: 'Photos' });
    await waitFor(() => expect(strip.querySelectorAll('img')).toHaveLength(2));
    expect(state.photoCall).toHaveBeenCalledWith('GET', `?job_number=100800&from=${kit.today()}&to=${kit.today()}`);
    expect(screen.getByRole('button', { name: 'Label for photo 1: Tack Coat' }).textContent).toBe('Tack Coat');
    fireEvent.click(screen.getByRole('button', { name: 'Label for photo 2: none' }));
    const form = screen.getByRole('form', { name: 'Photo label' });
    fireEvent.click(within(form).getByRole('button', { name: 'Mat Temp' }));
    expect(await screen.findByRole('button', { name: 'Label for photo 2: Mat Temp' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Label for photo 1: Tack Coat' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Photo label text' }), { target: { value: 'Pour Progress' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Label' }));
    expect(await screen.findByRole('button', { name: 'Label for photo 1: Pour Progress' })).toBeTruthy();
    // card_photo update came back with 0 rows (RLS), so both labels wait on this iPad.
    expect(JSON.parse(localStorage.getItem(PHOTO_LABEL_KEY))).toEqual({ p2: 'Mat Temp', p1: 'Pour Progress' });
    expect(screen.getByText('Label kept on this iPad until it can be saved')).toBeTruthy();
    expect(state.photoCall.mock.calls.every((c) => c[0] === 'GET')).toBe(true);
  });

  it('a label is saved to card_photo.caption and read back from the row (no local copy)', async () => {
    state.tables.card_photo = [{ id: 'p1' }];
    localStorage.setItem(PHOTO_LABEL_KEY, JSON.stringify({ p1: 'Old local' }));
    state.photos = [{ id: 'p1', url: 'https://x/1.jpg', caption: 'Tack Coat', work_date: kit.today() }];
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Label for photo 1: Old local' }));
    fireEvent.click(within(screen.getByRole('form', { name: 'Photo label' })).getByRole('button', { name: 'Cores' }));
    expect(await screen.findByRole('button', { name: 'Label for photo 1: Cores' })).toBeTruthy();
    const call = state.db.calls.filter((c) => c.table === 'card_photo').at(-1);
    expect(call.ops).toEqual([['update', { caption: 'Cores' }], ['eq', 'id', 'p1'], ['select', 'id']]);
    expect(localStorage.getItem(PHOTO_LABEL_KEY)).toBeNull();
    expect(screen.queryByText('Label kept on this iPad until it can be saved')).toBeNull();
  });

  it('+ Photo opens the Photos capture screen for the same job and day', async () => {
    await open();
    expect(await screen.findByText('No photos for this day yet')).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: '+ Photo' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/field/photos'));
    expect(await screen.findByTestId('photo-input')).toBeTruthy();
  });

  it('a photo service failure leaves an empty strip and the rest of the panel', async () => {
    state.photoCall = vi.fn(async () => { throw new Error('down'); });
    await open();
    expect(await screen.findByText('No photos for this day yet')).toBeTruthy();
    expect(screen.getByRole('link', { name: '+ Photo' })).toBeTruthy();
  });
});

describe('4-slot day weather', () => {
  beforeEach(() => localStorage.setItem(DIARY_MODE_KEY, 'voice'));
  const slots = () => within(screen.getByRole('region', { name: 'Day weather' })).getAllByRole('listitem');

  it('"Set job location for weather" instead of four "?" pills when the job has no saved location', async () => {
    await open();
    const region = screen.getByRole('region', { name: 'Day weather' });
    expect(await within(region).findByText('Set job location for weather')).toBeTruthy();
    expect(within(region).queryAllByRole('listitem')).toHaveLength(0);
    expect(document.querySelectorAll('.fa-vl-wx-pill.unknown')).toHaveLength(0);
  });

  it('Open-Meteo readings at 12AM / 6AM / 12PM / 6PM with colored condition pills', async () => {
    const d = kit.today();
    state.tables.job_location = [{ job_number: '100800', kind: 'job', latitude: 38.1, longitude: -84.5 }];
    const hours = [...Array(24).keys()];
    const at = (h, v, dflt) => (h in v ? v[h] : dflt);
    const fetchFn = vi.fn(async () => ({ ok: true, json: async () => ({ hourly: {
      time: hours.map((h) => `${d}T${String(h).padStart(2, '0')}:00`),
      temperature_2m: hours.map((h) => 50 + h),
      weather_code: hours.map((h) => at(h, { 6: 63, 12: 2, 18: 45 }, 0)),
      wind_speed_10m: hours.map(() => 4),
      precipitation: hours.map(() => 0), is_day: hours.map((h) => (h >= 7 && h < 19 ? 1 : 0)),
    } }) }));
    vi.stubGlobal('fetch', fetchFn);
    await open();
    await waitFor(() => expect(slots()[0].textContent).toBe('12AM50°FClear'));
    expect(slots().map((li) => li.textContent)).toEqual(['12AM50°FClear', '6AM56°FRain', '12PM62°FPartly Cloudy', '6PM68°FFog']);
    expect([...document.querySelectorAll('.fa-vl-wx-pill')].map((p) => p.className.replace('fa-vl-wx-pill ', ''))).toEqual(['fine', 'wet', 'fine', 'wind']);
    expect(String(fetchFn.mock.calls[0][0])).toContain('api.open-meteo.com');
    expect(screen.getByRole('link', { name: 'Weather data by Open-Meteo.com' })).toBeTruthy();
  });
});
