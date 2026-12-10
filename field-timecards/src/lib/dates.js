// Dates are plain YYYY-MM-DD strings in Eastern time. No time zone math on work dates.
const TZ = 'America/New_York';

export function today() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export function parse(d) {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day));
}

export function fmt(dt) {
  return dt.toISOString().slice(0, 10);
}

export function addDays(d, n) {
  const x = parse(d);
  x.setUTCDate(x.getUTCDate() + n);
  return fmt(x);
}

export function dow(d) {
  return parse(d).getUTCDay();
}

// Start of the pay week containing d. weekStart: 0 = Sunday ... 6 = Saturday.
export function weekStartOf(d, weekStart = 1) {
  const diff = (dow(d) - weekStart + 7) % 7;
  return addDays(d, -diff);
}

export function weekDays(start) {
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export function dayLabel(d) {
  const [, m, day] = d.split('-');
  return `${DAY[dow(d)]} ${Number(m)}/${Number(day)}`;
}

export function niceDate(d) {
  if (!d) return '';
  const [y, m, day] = d.split('-');
  return `${DAY[dow(d)]} ${Number(m)}/${Number(day)}/${y}`;
}

export function niceTime(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleString('en-US', { timeZone: TZ, month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

// Midnight Eastern at the start of day d (YYYY-MM-DD), as an ISO timestamp with the right offset.
export function easternMidnight(d) {
  const guess = new Date(`${d}T05:00:00Z`);
  const local = new Date(guess.toLocaleString('en-US', { timeZone: 'America/New_York' }));
  const utc = new Date(guess.toLocaleString('en-US', { timeZone: 'UTC' }));
  const offsetMin = Math.round((utc - local) / 60000);
  return new Date(Date.parse(`${d}T00:00:00Z`) + offsetMin * 60000).toISOString();
}

const DAY_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// "Monday, December 7, 2026 at 6:35 AM" in Eastern time.
export function longDateTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: TZ, weekday: 'long', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
  }).formatToParts(d).map((p) => [p.type, p.value]));
  const wd = DAY_FULL.find((x) => x === parts.weekday) || parts.weekday;
  return `${wd}, ${MONTH_FULL[Number(parts.month) - 1]} ${Number(parts.day)}, ${parts.year} at ${parts.hour}:${parts.minute} ${String(parts.dayPeriod).toUpperCase()}`;
}

// "Wed 12/9 11:46 PM" in Eastern time.
export function shortStamp(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: TZ, weekday: 'short', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
  }).formatToParts(d).map((p) => [p.type, p.value]));
  return `${parts.weekday} ${parts.month}/${parts.day} ${parts.hour}:${parts.minute} ${String(parts.dayPeriod).toUpperCase()}`;
}
