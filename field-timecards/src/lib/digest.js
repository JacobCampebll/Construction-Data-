import { addDays, parse } from './dates.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// Days in the feed, newest first: start, start-1, … (count days).
export const feedDays = (start, count) => Array.from({ length: count }, (_, i) => addDays(start, -i));

// Orange date badge text, e.g. "December 8, TODAY".
export function dayBadge(d, today) {
  const x = parse(d);
  const base = `${MONTHS[x.getUTCMonth()]} ${x.getUTCDate()}`;
  if (d === today) return `${base}, TODAY`;
  if (d === addDays(today, -1)) return `${base}, YESTERDAY`;
  const w = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'][x.getUTCDay()];
  return `${base}, ${w}`;
}

/*
 * Previous / next job from an ordered list of job numbers. With no job picked,
 * Next goes to the first job and Previous to the last. Returns null at either end.
 */
export function stepJob(list = [], current, dir) {
  if (!list.length) return null;
  if (!current) return dir > 0 ? list[0] : list[list.length - 1];
  const i = list.indexOf(current);
  if (i < 0) return dir > 0 ? list[0] : list[list.length - 1];
  const j = i + dir;
  return j < 0 || j >= list.length ? null : list[j];
}

// Group feed rows by work_date: { [date]: { cards, prod, mats, subs } }.
export function feedByDay({ cards = [], prod = [], mats = [], subs = [] } = {}) {
  const out = {};
  const day = (d) => (out[d] ||= { cards: [], prod: [], mats: [], subs: [] });
  for (const c of cards) day(c.work_date).cards.push(c);
  for (const p of prod) day(p.work_date).prod.push(p);
  for (const m of mats) day(m.work_date).mats.push(m);
  for (const s of subs) day(s.work_date).subs.push(s);
  return out;
}

// Add a diary entry to a card's diary text (kept as plain text, newest at the end).
export function appendDiary(existing, entry, stamp) {
  const text = String(entry || '').trim();
  if (!text) return existing ?? null;
  const line = stamp ? `${stamp}: ${text}` : text;
  return existing && String(existing).trim() ? `${String(existing).trimEnd()}\n\n${line}` : line;
}
