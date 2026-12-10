// Safety › Schedule: week and month grids, repeating events and done checks. Pure helpers.
import { addDays, parse } from './dates.js';

const pad = (n) => String(n).padStart(2, '0');
const fmt = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const DAY_NAMES = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
export const DAY_SHORT = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

export const dow = (day) => parse(day).getUTCDay();
// This page's week starts on Sunday.
export const sundayOf = (day) => addDays(day, -dow(day));
export const weekDays = (day) => Array.from({ length: 7 }, (_, i) => addDays(sundayOf(day), i));

const long = (day) => { const d = parse(day); return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`; };
export const weekLabel = (day) => { const w = weekDays(day); return `${long(w[0])} - ${long(w[6])}`; };
export const monthLabel = (day) => { const d = parse(day); return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
export const md = (day) => { const d = parse(day); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };

export function addMonths(day, n) {
  const d = parse(`${day.slice(0, 8)}01`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return fmt(d);
}
// Weeks (Sunday first) covering the month of day: 4 to 6 rows of 7 days.
export function monthGrid(day) {
  const first = `${day.slice(0, 8)}01`;
  const next = addMonths(first, 1);
  const weeks = [];
  for (let s = sundayOf(first); s < next; s = addDays(s, 7)) weeks.push(Array.from({ length: 7 }, (_, i) => addDays(s, i)));
  return weeks;
}

/*
 * Dates of a scheduled event from its start date and repeat rule.
 *   repeat: { freq: 'never'|'daily'|'weekly'|'monthly', every, days: [0..6], ends: 'never'|'on'|'after', until, count }
 * Endless rules stop at `limit` (the visible range end) and at 500 dates.
 */
export function repeatDates(start, repeat = {}, limit = addDays(start, 366)) {
  const freq = repeat.freq || 'never';
  if (freq === 'never') return [start];
  const every = Math.max(1, Number(repeat.every) || 1);
  const ends = repeat.ends || 'never';
  const count = ends === 'after' ? Math.max(1, Number(repeat.count) || 1) : Infinity;
  const until = ends === 'on' && repeat.until ? repeat.until : limit;
  const stop = until < limit ? until : limit;
  const out = [];
  const push = (d) => { if (d >= start && d <= stop && out.length < count) out.push(d); };
  if (freq === 'daily') {
    for (let d = start; d <= stop && out.length < count && out.length < 500; d = addDays(d, every)) push(d);
  } else if (freq === 'weekly') {
    const days = repeat.days?.length ? [...repeat.days].sort() : [dow(start)];
    for (let w = sundayOf(start); w <= stop && out.length < count && out.length < 500; w = addDays(w, 7 * every)) {
      for (const k of days) push(addDays(w, k));
    }
  } else if (freq === 'monthly') {
    const dom = Number(start.slice(8, 10));
    for (let i = 0; out.length < count && out.length < 500; i += every) {
      const m = addMonths(start, i);
      const d = `${m.slice(0, 8)}${pad(dom)}`;
      if (d > stop) break;
      if (fmt(parse(d)) === d) push(d); // skip months without that day (Feb 31)
    }
  }
  return out;
}

// Occurrences of saved events between from and to: [{ ...event, date }].
export function occurrences(events = [], from, to) {
  const out = [];
  for (const e of events || []) {
    for (const d of repeatDates(e.date, e.repeat, to)) if (d >= from && d <= to) out.push({ ...e, on: d });
  }
  return out;
}

// A scheduled meeting is done when a real meeting is on that date for one of its jobs
// (or any meeting for a company-wide one) and, when it names a type, of that type.
export function scheduledDone(ev, day, meetings = [], parse2 = (t) => ({ type: '', subject: t })) {
  if (ev.event === 'inspection') return false;
  return meetings.some((m) => {
    if (m.meeting_date !== day) return false;
    if (ev.event === 'meeting' && ev.schedule_for === 'jobs' && (ev.targets || []).length && !(ev.targets || []).includes(m.job_number)) return false;
    if (ev.meeting_type && parse2(m.topic).type !== ev.meeting_type) return false;
    return true;
  });
}

export const MAX_ATTACHMENT = 20 * 1024 * 1024;
export const SCHEDULE_KEY = 'safety_schedule_events';
