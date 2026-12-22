// Safety Meetings: the crew on the job's time cards for the meeting date (read only).
import { empName } from './safety.js';

export const PULL_CREW_LABEL = "Pull Crew from Today's Timecard";
export const NO_CREW = 'No timecard crew found for this job and date.';

/*
 * Employees on every time card for the job and day, once each, by last name. Taken from the
 * card's crew rows, so a morning meeting works before any hours are entered. Throws when a read
 * fails, so a failed read is never reported as "no crew".
 */
export async function loadTimecardCrew(db, job, date) {
  if (!job || !date) return [];
  const read = async (q) => { const { data, error } = await q; if (error) throw error; return data || []; };
  const cards = await read(db.from('time_card').select('id').eq('job_number', job).eq('work_date', date));
  if (!cards.length) return [];
  const rows = await read(db.from('card_employee').select('employee_id').in('card_id', cards.map((c) => c.id)));
  const ids = [...new Set(rows.map((r) => r.employee_id).filter(Boolean))];
  if (!ids.length) return [];
  const emps = await read(db.from('employee').select('id,employee_no,first_name,last_name').in('id', ids));
  return [...emps].sort((a, b) => `${a.last_name} ${a.first_name}`.localeCompare(`${b.last_name} ${b.first_name}`));
}

const nameKey = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Crew not on the attendance list yet: by employee, and by name for people typed in by hand.
export function crewToAdd(existing = [], crew = []) {
  const ids = new Set(existing.map((a) => a.employee_id).filter(Boolean));
  const typed = new Set(existing.filter((a) => !a.employee_id).map((a) => nameKey(a.name)));
  const out = [];
  for (const e of crew) {
    if (!e?.id || ids.has(e.id)) continue;
    if (typed.has(nameKey(`${e.last_name} ${e.first_name}`)) || typed.has(nameKey(`${e.first_name} ${e.last_name}`))) continue;
    ids.add(e.id);
    out.push(e);
  }
  return out;
}

// New rows only, not signed: nobody is marked as attending until they sign in.
export const crewRows = (meetingId, crew = []) => crew.map((e) => ({ meeting_id: meetingId, employee_id: e.id, name: empName(e), signed_at: null }));

export function crewMessage({ found = 0, added = 0, isToday = true } = {}) {
  if (!found) return NO_CREW;
  const card = isToday ? "today's timecard" : "that day's timecard";
  if (!added) return `Everyone on ${card} is already on the attendance list.`;
  return `Added ${added} crew member${added === 1 ? '' : 's'} from ${card}.`;
}
