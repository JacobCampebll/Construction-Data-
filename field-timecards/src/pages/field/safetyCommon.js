// Shared data calls for the Field App safety pages. Every reader is soft: a refused table
// (no grant, no schema) reads as empty so the page still opens.
import { db } from '../../lib/supabase.js';
import { SCHEDULE_KEY } from '../../lib/safetySchedule.js';

export const PHOTO_BUCKET = import.meta.env.VITE_FIELD_PHOTO_BUCKET || 'field-photos';
export const soft = (q) => Promise.resolve(q).then((r) => (r?.error ? [] : r?.data || []), () => []);

// The saved safety schedule (setting safety_schedule_events).
export async function loadSchedule() {
  const { data, error } = await db.from('setting').select('key,value').eq('key', SCHEDULE_KEY).maybeSingle();
  if (error) return [];
  return Array.isArray(data?.value) ? data.value : [];
}

// The crew on the job's time cards for a day: employee rows, once each.
export async function loadCrew(job, date) {
  if (!job || !date) return [];
  const cards = await soft(db.from('time_card').select('id').eq('job_number', job).eq('work_date', date));
  const ids = cards.map((c) => c.id);
  if (!ids.length) return [];
  const rows = await soft(db.from('card_employee').select('employee_id').in('card_id', ids));
  const empIds = [...new Set(rows.map((r) => r.employee_id).filter(Boolean))];
  if (!empIds.length) return [];
  const emps = await soft(db.from('employee').select('id,employee_no,first_name,last_name').in('id', empIds));
  return emps.sort((a, b) => `${a.last_name} ${a.first_name}`.localeCompare(`${b.last_name} ${b.first_name}`));
}

// A file into the field photo bucket under folder/; returns its path. Throws when storage refuses.
export async function uploadFieldFile(folder, file) {
  const ext = (String(file?.name || '').split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
  const id = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const path = `${folder}/${id}.${ext}`;
  const res = await db.storage.from(PHOTO_BUCKET).upload(path, file, { contentType: file?.type || 'application/octet-stream', upsert: false });
  if (res?.error) throw res.error;
  return path;
}

// "2026-12-10T14:05" in local time, for datetime-local inputs.
export const toLocalInput = (ts) => {
  const d = ts ? new Date(ts) : new Date();
  d.setSeconds(0, 0);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
export const newId = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
