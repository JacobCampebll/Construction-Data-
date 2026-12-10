/*
 * Hourly job-site weather for the Daily Digest strip, from Open-Meteo (free, no API key,
 * CORS-enabled, called from the browser). Data © Open-Meteo.com, CC BY 4.0.
 *   - recent days and the forecast: api.open-meteo.com/v1/forecast
 *   - older days: archive-api.open-meteo.com/v1/archive
 * Times are asked in America/New_York so hours line up with the strip's labels.
 * Every day is cached per (lat, lon, date) in memory and sessionStorage, so paging and
 * re-renders do not call the service again. Any failure returns no readings: the strip
 * then shows the gray "?" placeholders and the digest carries on.
 */
import { addDays } from './dates.js';

export const WEATHER_TZ = 'America/New_York';
export const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
export const ARCHIVE_URL = 'https://archive-api.open-meteo.com/v1/archive';
// The forecast service keeps about three months of past hours; older days use the archive.
export const FORECAST_PAST_DAYS = 89;
const HOURLY = 'temperature_2m,weather_code,precipitation,wind_speed_10m,is_day';
const KEY = 'hj:wx:';
const FRESH_MS = 60 * 60 * 1000; // today / tomorrow / yesterday change as the forecast updates
const FAIL_MS = 5 * 60 * 1000; // after a failure, wait before asking again

const mem = new Map();
const failed = new Map();
const ss = () => (typeof sessionStorage === 'undefined' ? null : sessionStorage);

const r3 = (n) => Number(n).toFixed(3);
export const placeKey = (lat, lon) => `${r3(lat)},${r3(lon)}`;
const dayKey = (lat, lon, date) => `${KEY}${placeKey(lat, lon)}:${date}`;
const validCoord = (lat, lon) => lat != null && lon != null && lat !== '' && lon !== ''
  && Number.isFinite(Number(lat)) && Number.isFinite(Number(lon))
  && Math.abs(Number(lat)) <= 90 && Math.abs(Number(lon)) <= 180;

// WMO weather code -> icon and words.
export function weatherKind(code, isDay = 1) {
  const c = Number(code);
  const day = Number(isDay) !== 0;
  if (code == null || Number.isNaN(c)) return { icon: 'cloudq', text: 'No weather data' };
  if (c === 0) return { icon: day ? 'sun' : 'moon', text: 'Clear' };
  if (c === 1 || c === 2) return { icon: day ? 'partsun' : 'partmoon', text: c === 1 ? 'Mostly clear' : 'Partly cloudy' };
  if (c === 3) return { icon: 'overcast', text: 'Overcast' };
  if (c === 45 || c === 48) return { icon: 'fog', text: 'Fog' };
  if (c >= 51 && c <= 57) return { icon: 'rain', text: 'Drizzle' };
  if ((c >= 61 && c <= 67) || (c >= 80 && c <= 82)) return { icon: 'rain', text: 'Rain' };
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return { icon: 'snow', text: 'Snow' };
  if (c >= 95) return { icon: 'thunder', text: 'Thunderstorm' };
  return { icon: 'overcast', text: 'Cloudy' };
}

// One request URL. kind 'forecast' | 'archive'.
export function weatherUrl(kind, lat, lon, from, to) {
  const q = new URLSearchParams({
    latitude: Number(lat).toFixed(4), longitude: Number(lon).toFixed(4), hourly: HOURLY,
    temperature_unit: 'fahrenheit', wind_speed_unit: 'mph', precipitation_unit: 'inch',
    timezone: WEATHER_TZ, start_date: from, end_date: to,
  });
  return `${kind === 'archive' ? ARCHIVE_URL : FORECAST_URL}?${q.toString()}`;
}

/*
 * Requests needed for a run of dates: days older than the forecast service keeps go to the
 * archive, the rest to the forecast. Returns [{ kind, from, to }].
 */
export function weatherRequests(dates, today) {
  const sorted = [...new Set(dates)].sort();
  if (!sorted.length) return [];
  const floor = addDays(today, -FORECAST_PAST_DAYS);
  const old = sorted.filter((d) => d < floor);
  const recent = sorted.filter((d) => d >= floor);
  const out = [];
  if (old.length) out.push({ kind: 'archive', from: old[0], to: old[old.length - 1] });
  if (recent.length) out.push({ kind: 'forecast', from: recent[0], to: recent[recent.length - 1] });
  return out;
}

/*
 * Open-Meteo answer -> { [date]: { [hour]: { temp, code, precip, wind, isDay } } }.
 * Accepts current (weather_code, wind_speed_10m) and older (weathercode, windspeed_10m) names.
 */
export function parseHourly(json) {
  const h = json?.hourly;
  if (!h || !Array.isArray(h.time)) return {};
  const code = h.weather_code || h.weathercode || [];
  const wind = h.wind_speed_10m || h.windspeed_10m || [];
  const out = {};
  h.time.forEach((t, i) => {
    const m = /^(\d{4}-\d{2}-\d{2})T(\d{2})/.exec(String(t));
    if (!m) return;
    const temp = h.temperature_2m?.[i];
    if (temp == null && code[i] == null) return;
    (out[m[1]] ||= {})[Number(m[2])] = { temp, code: code[i] ?? null, precip: h.precipitation?.[i] ?? null, wind: wind[i] ?? null, isDay: h.is_day?.[i] ?? null };
  });
  return out;
}

// Older days never change once recorded; today and the days around it are kept for an hour.
const isFresh = (entry, date, today) => {
  if (!entry) return false;
  if (date < addDays(today, -2)) return true;
  return Date.now() - (entry.at || 0) < FRESH_MS;
};

function readDay(lat, lon, date, today) {
  const k = dayKey(lat, lon, date);
  let e = mem.get(k);
  if (!e) {
    try { e = JSON.parse(ss()?.getItem(k) || 'null'); } catch { e = null; }
    if (e) mem.set(k, e);
  }
  return isFresh(e, date, today) ? e.hours : null;
}

function writeDay(lat, lon, date, hours) {
  const k = dayKey(lat, lon, date);
  const e = { at: Date.now(), hours };
  mem.set(k, e);
  try { ss()?.setItem(k, JSON.stringify(e)); } catch { /* storage full or private mode */ }
}

async function getJson(url, fetchFn, timeout) {
  const ctl = typeof AbortController === 'undefined' ? null : new AbortController();
  const stop = ctl ? setTimeout(() => ctl.abort(), timeout) : null;
  try {
    const res = await fetchFn(url, ctl ? { signal: ctl.signal } : undefined);
    const json = await res.json().catch(() => null);
    if (!res.ok || !json || json.error) throw new Error(json?.reason || `Weather service error ${res.status}`);
    return json;
  } finally { if (stop) clearTimeout(stop); }
}

/*
 * Hourly weather for these dates at one place: { [date]: { [hour]: reading } }.
 * Cached days are not asked again. Never throws: failures and missing coordinates give {}.
 */
export async function loadWeather(lat, lon, dates, { today, fetchFn = (typeof fetch === 'undefined' ? null : fetch), timeout = 8000 } = {}) {
  if (!validCoord(lat, lon) || !fetchFn || !dates?.length) return {};
  const out = {};
  const missing = [];
  for (const d of [...new Set(dates)]) {
    const hit = readDay(lat, lon, d, today);
    if (hit) out[d] = hit; else missing.push(d);
  }
  const place = placeKey(lat, lon);
  if (missing.length && Date.now() - (failed.get(place) || 0) > FAIL_MS) {
    // Do not ask for days far in the future (the forecast ends about 16 days out).
    const askable = missing.filter((d) => d <= addDays(today, 15));
    for (const r of weatherRequests(askable, today)) {
      try {
        const got = parseHourly(await getJson(weatherUrl(r.kind, lat, lon, r.from, r.to), fetchFn, timeout));
        for (const d of askable.filter((x) => x >= r.from && x <= r.to)) {
          if (got[d]) { writeDay(lat, lon, d, got[d]); out[d] = got[d]; }
        }
      } catch {
        failed.set(place, Date.now());
        break;
      }
    }
  }
  return out;
}

// The days a strip for `date` covers (prior evening and next morning included).
export const stripDays = (date) => [addDays(date, -1), date, addDays(date, 1)];

/*
 * Fill the strip's slots (weatherSlots) with readings. A slot with no reading keeps the
 * gray "?" (icon 'cloudq', temp null).
 */
export function fillSlots(slots, days = {}) {
  return slots.map((s) => {
    const r = days?.[s.date]?.[s.hour];
    if (!r || (r.temp == null && r.code == null)) return { ...s, icon: 'cloudq', temp: null, title: 'No weather data' };
    const k = weatherKind(r.code, r.isDay ?? (s.hour >= 7 && s.hour < 19 ? 1 : 0));
    const temp = r.temp == null ? null : Math.round(Number(r.temp));
    const bits = [k.text, temp == null ? '' : `${temp}°F`, r.wind == null ? '' : `${Math.round(Number(r.wind) * 10) / 10} MPH winds`,
      Number(r.precip) > 0 ? `${Number(r.precip).toFixed(2)} in precip` : ''].filter(Boolean);
    return { ...s, icon: k.icon, temp, title: `${s.label}: ${bits.join(', ')}` };
  });
}

// Test hook: forget every cached day and failure.
export function resetWeatherCache() {
  mem.clear();
  failed.clear();
  const s = ss();
  if (!s) return;
  try { for (let i = s.length - 1; i >= 0; i -= 1) { const k = s.key(i); if (k && k.startsWith(KEY)) s.removeItem(k); } } catch { /* ignore */ }
}
