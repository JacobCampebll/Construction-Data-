// General Diary Notes: the diary on each time card, as rows that can be listed,
// filtered and exported. Pure functions; the page loads v_card_summary / time_card.

const norm = (s) => String(s || '').toLowerCase();

// Split a card diary into entries. Entries added with + Add Diary are separated by a blank line.
export function diaryEntries(text) {
  return String(text || '')
    .split(/\n\s*\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/*
 * One row per card with a diary, newest first.
 * filters: { search, job, foreman, from, to, jobs (Set of job numbers or null) }
 */
export function diaryRows(cards = [], { search = '', job = '', foreman = '', from = '', to = '', jobs = null } = {}) {
  const s = norm(search.trim());
  return cards
    .filter((c) => c.diary && String(c.diary).trim())
    .filter((c) => !job || c.job_number === job)
    .filter((c) => !jobs || jobs.has(c.job_number))
    .filter((c) => !foreman || norm(c.foreman_name).includes(norm(foreman)))
    .filter((c) => (!from || c.work_date >= from) && (!to || c.work_date <= to))
    .filter((c) => !s || [c.diary, c.job_number, c.job_name, c.foreman_name].some((x) => norm(x).includes(s)))
    .map((c) => ({
      id: c.id,
      card_id: c.id,
      work_date: c.work_date,
      job_number: c.job_number,
      job_name: c.job_name || '',
      foreman_name: c.foreman_name || '',
      status: c.status,
      diary: String(c.diary).trim(),
      entries: diaryEntries(c.diary).length,
    }))
    .sort((a, b) => b.work_date.localeCompare(a.work_date) || String(a.job_number).localeCompare(String(b.job_number), undefined, { numeric: true }));
}

// Columns for the CSV / grid export.
export const DIARY_EXPORT = [
  { label: 'Date', key: 'work_date' },
  { label: 'Job', key: 'job_number' },
  { label: 'Job name', key: 'job_name' },
  { label: 'Foreman', key: 'foreman_name' },
  { label: 'Status', key: 'status' },
  { label: 'Diary', key: 'diary' },
];

// Short preview for the dashboard list.
export function preview(text, max = 220) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}
