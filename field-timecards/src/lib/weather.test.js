import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  weatherKind, weatherUrl, weatherRequests, parseHourly, loadWeather, fillSlots, stripDays, resetWeatherCache, FORECAST_URL, ARCHIVE_URL,
} from './weather.js';
import { weatherSlots } from './digest.js';

// An Open-Meteo hourly answer for the given days (every hour, local time).
function answer(days, { code = 2, temp = (d, h) => 30 + h } = {}) {
  const time = []; const t = []; const c = []; const p = []; const w = []; const isDay = [];
  for (const d of days) {
    for (let h = 0; h < 24; h += 1) {
      time.push(`${d}T${String(h).padStart(2, '0')}:00`);
      t.push(temp(d, h)); c.push(code); p.push(h === 14 ? 0.05 : 0); w.push(1.2); isDay.push(h >= 7 && h < 18 ? 1 : 0);
    }
  }
  return { latitude: 38.04, longitude: -84.5, hourly: { time, temperature_2m: t, weather_code: c, precipitation: p, wind_speed_10m: w, is_day: isDay } };
}
const daysIn = (url) => {
  const q = new URL(url).searchParams;
  const out = [];
  for (let d = q.get('start_date'); d <= q.get('end_date');) {
    out.push(d);
    const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + 1); d = x.toISOString().slice(0, 10);
  }
  return out;
};
const okFetch = () => vi.fn(async (url) => ({ ok: true, status: 200, json: async () => answer(daysIn(url)) }));
const TODAY = '2026-12-10';

beforeEach(() => resetWeatherCache());

describe('weatherKind', () => {
  it('maps WMO codes to icons, day and night', () => {
    expect(weatherKind(0, 1).icon).toBe('sun');
    expect(weatherKind(0, 0).icon).toBe('moon');
    expect(weatherKind(2, 1)).toEqual({ icon: 'partsun', text: 'Partly cloudy' });
    expect(weatherKind(3).icon).toBe('overcast');
    expect(weatherKind(45).icon).toBe('fog');
    expect(weatherKind(53).icon).toBe('rain');
    expect(weatherKind(81).icon).toBe('rain');
    expect(weatherKind(73).icon).toBe('snow');
    expect(weatherKind(95).icon).toBe('thunder');
    expect(weatherKind(null).icon).toBe('cloudq');
  });
});

describe('requests', () => {
  it('asks Fahrenheit / mph / inches in Eastern time with no key', () => {
    const u = new URL(weatherUrl('forecast', 38.0406, -84.5037, '2026-12-09', '2026-12-11'));
    expect(`${u.origin}${u.pathname}`).toBe(FORECAST_URL);
    expect(Object.fromEntries(u.searchParams)).toEqual({
      latitude: '38.0406', longitude: '-84.5037', hourly: 'temperature_2m,weather_code,precipitation,wind_speed_10m,is_day',
      temperature_unit: 'fahrenheit', wind_speed_unit: 'mph', precipitation_unit: 'inch', timezone: 'America/New_York',
      start_date: '2026-12-09', end_date: '2026-12-11',
    });
    expect(weatherUrl('archive', 1, 2, 'a', 'b').startsWith(ARCHIVE_URL)).toBe(true);
    expect(weatherUrl('forecast', 1, 2, 'a', 'b')).not.toMatch(/key|apikey/i);
  });
  it('splits old days to the archive and recent days to the forecast', () => {
    expect(weatherRequests(['2026-12-09', '2026-12-10', '2026-12-11'], TODAY)).toEqual([{ kind: 'forecast', from: '2026-12-09', to: '2026-12-11' }]);
    expect(weatherRequests(['2026-09-11', '2026-09-12', '2026-09-13'], TODAY)).toEqual([
      { kind: 'archive', from: '2026-09-11', to: '2026-09-11' }, { kind: 'forecast', from: '2026-09-12', to: '2026-09-13' },
    ]);
  });
  it('the strip needs the day before and after', () => {
    expect(stripDays('2026-12-10')).toEqual(['2026-12-09', '2026-12-10', '2026-12-11']);
  });
});

describe('parseHourly', () => {
  it('groups readings by local date and hour, accepting older field names', () => {
    const p = parseHourly(answer(['2026-12-10']));
    expect(p['2026-12-10'][6]).toEqual({ temp: 36, code: 2, precip: 0, wind: 1.2, isDay: 0 });
    const old = parseHourly({ hourly: { time: ['2026-12-10T02:00'], temperature_2m: [31.4], weathercode: [61], windspeed_10m: [3] } });
    expect(old['2026-12-10'][2]).toMatchObject({ temp: 31.4, code: 61, wind: 3 });
    expect(parseHourly({ error: true, reason: 'limit' })).toEqual({});
  });
});

describe('loadWeather', () => {
  it('fetches once and serves later calls for the same place and dates from the cache', async () => {
    const f = okFetch();
    const a = await loadWeather(38.04, -84.5, stripDays('2026-12-09'), { today: TODAY, fetchFn: f });
    expect(f).toHaveBeenCalledTimes(1);
    expect(Object.keys(a).sort()).toEqual(['2026-12-08', '2026-12-09', '2026-12-10']);
    expect(sessionStorage.getItem('hj:wx:38.040,-84.500:2026-12-08')).toContain('"hours"');
    // Same days again (re-render) -> no call. Paging back one day -> only the new day.
    await loadWeather(38.04, -84.5, stripDays('2026-12-09'), { today: TODAY, fetchFn: f });
    expect(f).toHaveBeenCalledTimes(1);
    await loadWeather(38.04, -84.5, stripDays('2026-12-08'), { today: TODAY, fetchFn: f });
    expect(f).toHaveBeenCalledTimes(2);
    expect(daysIn(f.mock.calls[1][0])).toEqual(['2026-12-07']);
  });

  it('never throws: failures and service errors give {} and back off', async () => {
    const bad = vi.fn(async () => ({ ok: false, status: 429, json: async () => ({ error: true, reason: 'Daily API request limit exceeded.' }) }));
    expect(await loadWeather(38, -84, ['2026-12-10'], { today: TODAY, fetchFn: bad })).toEqual({});
    expect(await loadWeather(38, -84, ['2026-12-10'], { today: TODAY, fetchFn: bad })).toEqual({});
    expect(bad).toHaveBeenCalledTimes(1);
    const boom = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    expect(await loadWeather(37, -85, ['2026-12-10'], { today: TODAY, fetchFn: boom })).toEqual({});
  });

  it('does not call the service without valid coordinates', async () => {
    const f = okFetch();
    for (const [lat, lon] of [[null, null], ['', ''], [95, 0], [38, 'x']]) {
      expect(await loadWeather(lat, lon, ['2026-12-10'], { today: TODAY, fetchFn: f })).toEqual({});
    }
    expect(f).not.toHaveBeenCalled();
  });
});

describe('fillSlots', () => {
  it('fills slots with icon and rounded °F; missing hours keep the gray ?', () => {
    const days = parseHourly(answer(['2026-12-09', '2026-12-10'], { temp: (d, h) => 30.6 + h }));
    const s = fillSlots(weatherSlots('2026-12-10'), days);
    expect(s[0]).toMatchObject({ label: '6 PM', date: '2026-12-09', icon: 'partmoon', temp: 49 });
    expect(s[4]).toMatchObject({ label: '10 AM', icon: 'partsun', temp: 41 });
    expect(s[5].title).toBe('2 PM: Partly cloudy, 45°F, 1.2 MPH winds, 0.05 in precip');
    expect(s[8]).toMatchObject({ date: '2026-12-11', icon: 'cloudq', temp: null });
    expect(fillSlots(weatherSlots('2026-12-10')).every((x) => x.icon === 'cloudq' && x.temp === null)).toBe(true);
  });
});
