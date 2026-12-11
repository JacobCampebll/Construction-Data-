/*
 * Field Diary "Voice Log" mode: the saved Standard / Voice Log choice, photo labels (the
 * card_photo caption), and the 4-slot day weather (12AM / 6AM / 12PM / 6PM).
 */
import { weatherKind } from './weather.js';
import { db } from './supabase.js';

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
 * Photo labels. The label is the photo's caption in field.card_photo: saving writes
 * card_photo.caption and the strip reads photo.caption from the row. Only when that write
 * fails (offline, no permission) or the photo has no database id yet is the label kept on
 * this iPad, keyed by photo id, until a later save reaches the database.
 */
export const PHOTO_LABEL_KEY = 'taccon_field_photo_labels';
export const PHOTO_LABEL_PRESETS = ['Tack Coat', 'Mat Temp', 'Staging', 'Pour Progress', 'Milling', 'Base', 'Surface', 'Cores'];
export const cleanLabel = (label) => String(label || '').trim().slice(0, 40);

function readLabels() {
  try { const v = JSON.parse(store()?.getItem(PHOTO_LABEL_KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
function writeLabels(all) {
  try {
    if (Object.keys(all).length) store()?.setItem(PHOTO_LABEL_KEY, JSON.stringify(all));
    else store()?.removeItem(PHOTO_LABEL_KEY);
  } catch { /* storage full */ }
}
// The caption from the database row, unless a label waiting to reach the database is held here.
export function photoLabel(photo) {
  if (!photo) return '';
  const local = readLabels()[photo.id];
  return local != null ? local : (photo.caption || '');
}
export const pendingPhotoLabels = () => readLabels();

/*
 * Save a label: card_photo.caption first. Returns { label, stored: 'db' | 'local' }.
 * A refused or 0-row update (RLS) keeps the label on this iPad instead.
 */
export async function savePhotoLabel(id, label, client = db) {
  const caption = cleanLabel(label);
  const all = readLabels();
  if (id && client) {
    try {
      const { data, error } = await client.from('card_photo').update({ caption: caption || null }).eq('id', id).select('id');
      if (!error && Array.isArray(data) && data.length) {
        if (id in all) { delete all[id]; writeLabels(all); }
        return { label: caption, stored: 'db' };
      }
    } catch { /* offline: kept below */ }
  }
  if (id != null) { all[id] = caption; writeLabels(all); }
  return { label: caption, stored: 'local' };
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
