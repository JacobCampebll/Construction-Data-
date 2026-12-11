/*
 * Field Diary "Voice Log" mode: the saved Standard / Voice Log choice, photo labels kept on
 * this iPad, and the 4-slot day weather (12AM / 6AM / 12PM / 6PM).
 */
import { weatherKind } from './weather.js';

export const DIARY_MODE_KEY = 'taccon_field_diary_mode';
export const DIARY_MODES = [['standard', 'Standard'], ['voice', 'Voice Log']];
const store = () => (typeof localStorage === 'undefined' ? null : localStorage);

// The saved mode; Standard when unset or unknown.
export function readDiaryMode() {
  try { return store()?.getItem(DIARY_MODE_KEY) === 'voice' ? 'voice' : 'standard'; } catch { return 'standard'; }
}
export function writeDiaryMode(mode) {
  try { store()?.setItem(DIARY_MODE_KEY, mode === 'voice' ? 'voice' : 'standard'); } catch { /* private mode */ }
}

/*
 * Photo labels. The photo service sets a caption only when a photo is added, so a label
 * changed here is kept on this iPad, keyed by photo id, and shown over the saved caption.
 */
export const PHOTO_LABEL_KEY = 'taccon_field_photo_labels';
export const PHOTO_LABEL_PRESETS = ['Tack Coat', 'Mat Temp', 'Staging', 'Pour Progress', 'Milling', 'Base', 'Surface', 'Cores'];

function readLabels() {
  try { const v = JSON.parse(store()?.getItem(PHOTO_LABEL_KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
export function photoLabel(photo) {
  if (!photo) return '';
  const local = readLabels()[photo.id];
  return local != null ? local : (photo.caption || '');
}
export function savePhotoLabel(id, label) {
  const all = readLabels();
  all[id] = String(label || '').trim().slice(0, 40);
  try { store()?.setItem(PHOTO_LABEL_KEY, JSON.stringify(all)); } catch { /* storage full */ }
  return all[id];
}

// The four day slots.
export const DAY_SLOTS = [[0, '12AM'], [6, '6AM'], [12, '12PM'], [18, '6PM']];
export const WINDY_MPH = 20;

/*
 * One reading -> { condition, tone }. tone: 'fine' (green), 'wet' (status), 'wind' (amber),
 * 'unknown' ('?').
 */
export function slotCondition(reading, hour) {
  if (!reading || (reading.temp == null && reading.code == null)) return { condition: '?', tone: 'unknown' };
  const k = weatherKind(reading.code, reading.isDay ?? (hour >= 7 && hour < 19 ? 1 : 0));
  if (/rain|drizzle|thunder|snow/i.test(k.text)) {
    const c = Number(reading.code);
    let condition = 'Rain';
    if (k.text === 'Thunderstorm') condition = 'Storm';
    else if (k.text === 'Snow') condition = 'Snow';
    else if (k.text === 'Drizzle' || (c >= 80 && c <= 82)) condition = 'Showers';
    return { condition, tone: 'wet' };
  }
  if (k.text === 'Fog') return { condition: 'Fog', tone: 'wind' };
  if (Number(reading.wind) >= WINDY_MPH) return { condition: 'Windy', tone: 'wind' };
  if (k.text === 'Clear' || k.text === 'Mostly clear') return { condition: 'Clear', tone: 'fine' };
  if (k.text === 'Partly cloudy') return { condition: 'Partly Cloudy', tone: 'fine' };
  if (k.text === 'No weather data') return { condition: '?', tone: 'unknown' };
  return { condition: 'Fine', tone: 'fine' };
}

// The four slots for one date from loadWeather's { [date]: { [hour]: reading } }.
export function dayWeatherSlots(date, days = {}) {
  return DAY_SLOTS.map(([hour, label]) => {
    const r = days?.[date]?.[hour];
    const { condition, tone } = slotCondition(r, hour);
    const temp = r && r.temp != null && Number.isFinite(Number(r.temp)) ? Math.round(Number(r.temp)) : null;
    return { hour, label, temp, condition, tone };
  });
}
