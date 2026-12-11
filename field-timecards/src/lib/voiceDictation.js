/*
 * Voice Dictation for the Field Diary: a thin wrapper around the browser's own speech
 * recognition (window.SpeechRecognition or window.webkitSpeechRecognition). Nothing is sent
 * to any paid service by this app; when the browser has no recognition, dictation is off and
 * the foreman types instead.
 */

// The browser's recognition class, or null when it has none.
export function speechRecognitionClass(win = (typeof window === 'undefined' ? undefined : window)) {
  if (!win) return null;
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export const dictationSupported = (win) => Boolean(speechRecognitionClass(win));

// "paved 400 tons" -> "Paved 400 tons." (trimmed, first letter capital, ends with a stop).
export function tidySentence(segment) {
  const s = String(segment || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  const cap = s[0].toUpperCase() + s.slice(1);
  return /[.!?]$/.test(cap) ? cap : `${cap}.`;
}

/*
 * Add a finished dictated segment to the notes, keeping what is already typed. A space goes
 * between sentences (none after a line break); an unfinished last sentence gets a full stop.
 */
export function appendDictation(existing, segment) {
  const add = tidySentence(segment);
  const base = String(existing || '');
  if (!add) return base;
  if (!base.trim()) return add;
  if (/\n\s*$/.test(base)) return `${base}${add}`;
  const trimmed = base.replace(/\s+$/, '');
  const ended = /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
  return `${ended} ${add}`;
}

/*
 * Start / stop one recognition session.
 *   createDictation({ win, lang, onInterim(text), onFinal(text), onState(listening), onError(code) })
 * returns { supported, start(), stop(), listening() }. Interim text is the words heard so far
 * that are not final yet; every final result is handed to onFinal once.
 */
export function createDictation({ win, lang = 'en-US', onInterim = () => {}, onFinal = () => {}, onState = () => {}, onError = () => {} } = {}) {
  const Rec = speechRecognitionClass(win);
  let rec = null;
  let on = false;
  const set = (v) => { on = v; onState(v); };
  if (!Rec) return { supported: false, start() { return false; }, stop() {}, listening: () => false };

  function start() {
    if (on) return true;
    try {
      rec = new Rec();
      rec.lang = lang;
      rec.continuous = true;
      rec.interimResults = true;
      rec.onresult = (e) => {
        let interim = '';
        for (let i = e.resultIndex ?? 0; i < e.results.length; i += 1) {
          const r = e.results[i];
          const said = r[0]?.transcript || '';
          if (r.isFinal) onFinal(said); else interim += said;
        }
        onInterim(interim.trim());
      };
      rec.onerror = (e) => { onError(e?.error || 'error'); };
      rec.onend = () => { onInterim(''); set(false); rec = null; };
      rec.start();
      set(true);
      return true;
    } catch (e) {
      onError(e?.name || 'error');
      set(false);
      return false;
    }
  }

  function stop() {
    if (!rec) { if (on) set(false); return; }
    try { rec.stop(); } catch { /* already stopped */ }
  }

  return { supported: true, start, stop, listening: () => on };
}
