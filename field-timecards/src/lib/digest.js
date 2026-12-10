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

// PM and Superintendent feeds. The names come from the job list (v_jobs.pm / .superintendent,
// from the Monday Morning Report), so no new role or table is needed.
export const PERSON_ROLES = { pm: 'PM', super: 'Superintendent' };
const roleCol = (role) => (role === 'super' ? 'superintendent' : 'pm');
const clean = (s) => String(s || '').trim().replace(/\s+/g, ' ');

// Distinct names for one role, sorted, with how many jobs each has.
export function peopleFor(jobs = [], role) {
  const col = roleCol(role);
  const m = new Map();
  for (const j of jobs) {
    const n = clean(j[col]);
    if (!n) continue;
    const k = n.toLowerCase();
    const g = m.get(k) || { name: n, jobs: 0 };
    g.jobs += 1;
    m.set(k, g);
  }
  return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// Job numbers where that person is the PM / superintendent (case and spacing ignored).
export function jobsForPerson(jobs = [], role, name) {
  const col = roleCol(role);
  const want = clean(name).toLowerCase();
  if (!want) return [];
  return jobs.filter((j) => clean(j[col]).toLowerCase() === want).map((j) => j.job_number);
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/*
 * The meta line under a digest entry, as separate parts the page joins with " · ":
 * "Crew 6 · 54 labor h · 22 equipment h · 18 sign-offs missing". Parts with a tone are
 * shown as badges. n2 formats hour numbers.
 */
export function entryMeta(c, n2 = (v) => String(Number(v || 0))) {
  const out = [
    { key: 'crew', text: `Crew ${c.crew_count ?? 0}` },
    { key: 'labor', text: `${n2(c.labor_hours || 0)} labor h` },
    { key: 'equip', text: `${n2(c.equipment_hours || 0)} equipment h` },
  ];
  if (c.photo_count > 0) out.push({ key: 'photos', text: plural(c.photo_count, 'photo'), photos: true });
  if (c.signoffs_no > 0) out.push({ key: 'no', text: `${c.signoffs_no} 'No' sign-off ${c.signoffs_no === 1 ? 'answer' : 'answers'}`, tone: 'bad' });
  if (c.signoffs_missing > 0) out.push({ key: 'missing', text: `${plural(c.signoffs_missing, 'sign-off')} missing`, tone: 'warn' });
  return out;
}
