import { describe, it, expect, beforeEach, vi } from 'vitest';
import { highlightSegments, detectKeywords, suggestTags, ACTIVITY_PHRASES, ALERT_TERMS, SUGGESTED_TAGS } from '../voiceLogKeywords.js';
import { speechRecognitionClass, dictationSupported, tidySentence, appendDictation, createDictation } from '../voiceDictation.js';
import { DIARY_MODE_KEY, readDiaryMode, writeDiaryMode, photoLabel, savePhotoLabel, PHOTO_LABEL_KEY, dayWeatherSlots, slotCondition, DAY_SLOTS } from '../voiceLog.js';

// A stand-in for the browser's speech recognition.
function fakeRecognition() {
  const made = [];
  class Rec {
    constructor() { made.push(this); this.started = false; }
    start() { this.started = true; }
    stop() { this.started = false; this.onend?.(); }
    say(parts, resultIndex = 0) {
      const results = parts.map(([text, isFinal]) => Object.assign([{ transcript: text }], { isFinal }));
      this.onresult?.({ resultIndex, results });
    }
  }
  return { Rec, made };
}

describe('Voice Log keywords (deterministic word list)', () => {
  it('has the activity phrases and alert terms from the brief', () => {
    expect(ACTIVITY_PHRASES).toEqual(['crew arrived', 'paving', 'milling', 'tack', 'concrete pour', 'base', 'surface', 'plant', 'inspection', 'density', 'core', 'rain', 'weather', 'delivery']);
    expect(ALERT_TERMS).toEqual(['major issue', 'issue', 'delay', 'incident', 'injury', 'near miss', 'breakdown', 'down', 'rejected', 'stop work']);
    expect(SUGGESTED_TAGS).toEqual(['DELAY', 'QAQC', 'EQP', 'BTPLANT', 'QUARRY', 'SUB', 'TRUCK', 'UTILITY']);
  });

  it('splits text into plain, activity and alert pieces; longer phrases win', () => {
    const parts = highlightSegments('Crew arrived 6:30. Major issue at the plant, paver down.');
    expect(parts.filter((p) => p.kind).map((p) => [p.text, p.kind])).toEqual([
      ['Crew arrived', 'activity'], ['Major issue', 'alert'], ['plant', 'activity'], ['down', 'alert'],
    ]);
    expect(parts.map((p) => p.text).join('')).toBe('Crew arrived 6:30. Major issue at the plant, paver down.');
  });

  it('whole words only, any case, plain plurals count', () => {
    expect(detectKeywords('Breakdown on the roller; took 3 CORES; two delays; basement; surfaced')).toEqual({ activity: ['core'], alerts: ['delay', 'breakdown'] });
    expect(detectKeywords('')).toEqual({ activity: [], alerts: [] });
    expect(detectKeywords('Concrete   pour at noon, near miss with a truck')).toEqual({ activity: ['concrete pour'], alerts: ['near miss'] });
  });

  it('suggests tags from the words, skipping tags already on the diary', () => {
    const notes = 'Rain delay at 10. Inspector pulled density cores. Plant ran slow, trucks waiting on stone. Sub hit a gas line. Paver down.';
    expect(suggestTags(notes)).toEqual(['DELAY', 'QAQC', 'EQP', 'BTPLANT', 'QUARRY', 'SUB', 'TRUCK', 'UTILITY']);
    expect(suggestTags(notes, ['delay', 'QAQC'])).toEqual(['EQP', 'BTPLANT', 'QUARRY', 'SUB', 'TRUCK', 'UTILITY']);
    expect(suggestTags('Paved 400 tons')).toEqual([]);
  });

  it('is the same answer every time', () => {
    const t = 'Milling done, tack down, surface paving, delivery late';
    expect(highlightSegments(t)).toEqual(highlightSegments(t));
    expect(suggestTags(t)).toEqual(suggestTags(t));
  });
});

describe('Voice Dictation helper', () => {
  it('finds the standard or webkit recognition, or none', () => {
    const A = class {}; const B = class {};
    expect(speechRecognitionClass({ SpeechRecognition: A, webkitSpeechRecognition: B })).toBe(A);
    expect(speechRecognitionClass({ webkitSpeechRecognition: B })).toBe(B);
    expect(speechRecognitionClass({})).toBeNull();
    expect(dictationSupported({})).toBe(false);
    expect(dictationSupported({ webkitSpeechRecognition: B })).toBe(true);
  });

  it('tidies sentences and appends them with spacing and capitals', () => {
    expect(tidySentence('  paved   400 tons ')).toBe('Paved 400 tons.');
    expect(tidySentence('done?')).toBe('Done?');
    expect(tidySentence('   ')).toBe('');
    expect(appendDictation('', 'crew arrived')).toBe('Crew arrived.');
    expect(appendDictation('Mobilized', 'crew arrived')).toBe('Mobilized. Crew arrived.');
    expect(appendDictation('Mobilized.  ', 'crew arrived')).toBe('Mobilized. Crew arrived.');
    expect(appendDictation('Line one\n', 'next')).toBe('Line one\nNext.');
    expect(appendDictation('Kept', '  ')).toBe('Kept');
  });

  it('start / interim / final / stop', () => {
    const { Rec, made } = fakeRecognition();
    const seen = { interim: [], final: [], state: [] };
    const d = createDictation({ win: { webkitSpeechRecognition: Rec }, onInterim: (t) => seen.interim.push(t), onFinal: (t) => seen.final.push(t), onState: (s) => seen.state.push(s) });
    expect(d.supported).toBe(true);
    expect(d.start()).toBe(true);
    expect(d.listening()).toBe(true);
    const rec = made[0];
    expect(rec.started && rec.continuous && rec.interimResults).toBe(true);
    expect(rec.lang).toBe('en-US');
    rec.say([['tack coat', false]]);
    rec.say([['tack coat down', true], ['on the', false]]);
    expect(seen.interim).toEqual(['tack coat', 'on the']);
    expect(seen.final).toEqual(['tack coat down']);
    d.stop();
    expect(d.listening()).toBe(false);
    expect(seen.state).toEqual([true, false]);
    expect(seen.interim.at(-1)).toBe('');
  });

  it('unsupported: start does nothing', () => {
    const d = createDictation({ win: {} });
    expect(d.supported).toBe(false);
    expect(d.start()).toBe(false);
    expect(d.listening()).toBe(false);
  });

  it('reports errors', () => {
    const onError = vi.fn();
    const { Rec, made } = fakeRecognition();
    createDictation({ win: { SpeechRecognition: Rec }, onError }).start();
    made[0].onerror({ error: 'not-allowed' });
    expect(onError).toHaveBeenCalledWith('not-allowed');
  });
});

describe('Diary mode and photo labels (this iPad)', () => {
  beforeEach(() => localStorage.clear());

  it('defaults to Standard and keeps the choice', () => {
    expect(readDiaryMode()).toBe('standard');
    writeDiaryMode('voice');
    expect(localStorage.getItem(DIARY_MODE_KEY)).toBe('voice');
    expect(readDiaryMode()).toBe('voice');
    localStorage.setItem(DIARY_MODE_KEY, 'junk');
    expect(readDiaryMode()).toBe('standard');
  });

  it('labels: the saved caption until one is set here, keyed by photo id', () => {
    const p = { id: 'p1', caption: 'From camera' };
    expect(photoLabel(p)).toBe('From camera');
    expect(photoLabel({ id: 'p2' })).toBe('');
    savePhotoLabel('p1', '  Tack Coat ');
    expect(photoLabel(p)).toBe('Tack Coat');
    expect(JSON.parse(localStorage.getItem(PHOTO_LABEL_KEY))).toEqual({ p1: 'Tack Coat' });
    localStorage.setItem(PHOTO_LABEL_KEY, 'not json');
    expect(photoLabel(p)).toBe('From camera');
  });
});

describe('4-slot day weather', () => {
  it('12AM / 6AM / 12PM / 6PM with "?" when there is no reading', () => {
    expect(DAY_SLOTS.map((s) => s[1])).toEqual(['12AM', '6AM', '12PM', '6PM']);
    expect(dayWeatherSlots('2026-06-01', {})).toEqual([
      { hour: 0, label: '12AM', temp: null, condition: '?', tone: 'unknown' },
      { hour: 6, label: '6AM', temp: null, condition: '?', tone: 'unknown' },
      { hour: 12, label: '12PM', temp: null, condition: '?', tone: 'unknown' },
      { hour: 18, label: '6PM', temp: null, condition: '?', tone: 'unknown' },
    ]);
  });

  it('conditions and pill tones', () => {
    const days = { '2026-06-01': {
      0: { temp: 61.4, code: 0, wind: 3 }, 6: { temp: 64, code: 63, wind: 5 }, 12: { temp: 80.6, code: 2, wind: 25 }, 18: { temp: 70, code: 95, wind: 8 },
    } };
    expect(dayWeatherSlots('2026-06-01', days).map((s) => [s.label, s.temp, s.condition, s.tone])).toEqual([
      ['12AM', 61, 'Clear', 'fine'], ['6AM', 64, 'Rain', 'wet'], ['12PM', 81, 'Windy', 'wind'], ['6PM', 70, 'Storm', 'wet'],
    ]);
    expect(slotCondition({ temp: 50, code: 45 }, 6)).toEqual({ condition: 'Fog', tone: 'wind' });
    expect(slotCondition({ temp: 50, code: 81 }, 6)).toEqual({ condition: 'Showers', tone: 'wet' });
    expect(slotCondition({ temp: 50, code: 2 }, 12)).toEqual({ condition: 'Partly Cloudy', tone: 'fine' });
    expect(slotCondition({ temp: 50, code: 3 }, 12)).toEqual({ condition: 'Fine', tone: 'fine' });
    expect(slotCondition(null, 12)).toEqual({ condition: '?', tone: 'unknown' });
  });
});
