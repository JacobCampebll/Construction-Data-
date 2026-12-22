// Standard field note templates: plain-text headings dropped into a diary or phase note.
// No heading starts with "Working conditions:" or "Tags:", which the diary format reserves.
export const NOTE_TEMPLATES = [
  {
    key: 'grading', label: 'Grading', title: 'GRADING',
    fields: ['Area / Station', 'Work Completed', 'Cut / Fill / Loads Hauled', 'Lift & Compaction', 'Crew / Equipment', 'Issues / Delays', 'Weather / Ground Conditions', 'Next Day Plan'],
  },
  {
    key: 'pipeline', label: 'Pipeline', title: 'PIPELINE',
    fields: ['Line / Station', 'Pipe Size & Type', 'Footage Installed', 'Structures / Fittings / Tie-ins', 'Trench Depth & Protection', 'Bedding / Backfill / Testing', 'Crew / Equipment', 'Issues / Delays', 'Weather / Ground Conditions', 'Next Day Plan'],
  },
  {
    key: 'paving', label: 'Paving / Milling', title: 'PAVING / MILLING',
    fields: ['Route / Lane / Station', 'Work Completed', 'Mix Type & Tons Placed', 'Lift Thickness / Milling Depth', 'Tack / Joints / Density', 'Traffic Control', 'Crew / Equipment', 'Issues / Delays', 'Weather / Surface Temperature', 'Next Day Plan'],
  },
  {
    key: 'utility', label: 'Utility / Delay', title: 'UTILITY / DELAY',
    fields: ['Location / Station', 'Utility & Owner', 'Locate Ticket Number', 'What Happened', 'Start / End Time', 'Crew / Equipment Affected', 'Who Was Notified', 'Work Moved To', 'Weather / Ground Conditions', 'Next Day Plan'],
  },
];

export const templateText = (key) => {
  const t = NOTE_TEMPLATES.find((x) => x.key === key);
  return t ? [t.title, ...t.fields.map((f) => `${f}: `)].join('\n') : '';
};

/*
 * The note with the template added below what is already there (a blank line between).
 * Returns null when it would not fit in `max` characters, so nothing typed is ever cut off.
 */
export function insertTemplate(existing, key, max = Infinity) {
  const add = templateText(key);
  const cur = String(existing ?? '');
  if (!add) return cur;
  const next = cur.trim() ? `${cur.replace(/\s+$/, '')}\n\n${add}` : add;
  return next.length > max ? null : next;
}

const TITLES = new Set(NOTE_TEMPLATES.map((t) => t.title));
const HEADINGS = new Set(NOTE_TEMPLATES.flatMap((t) => t.fields));

// What was really written: headings left blank are dropped, and a template title with nothing under it.
export function filledNote(value) {
  const lines = String(value ?? '').replace(/\r\n/g, '\n').split('\n')
    .filter((l) => !(/:\s*$/.test(l) && HEADINGS.has(l.trim().slice(0, -1).trim())));
  const out = lines.filter((l, i) => {
    if (!TITLES.has(l.trim())) return true;
    const next = lines[i + 1];
    return Boolean(next && next.trim() && !TITLES.has(next.trim()));
  });
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// The same for a whole diary text (the desktop card's one box): the "Tags: …" line has to stay last.
export function insertIntoDiary(existing, key, max = Infinity) {
  const m = /^([\s\S]*?)(?:^|\n)(Tags:[^\n]*)\s*$/.exec(String(existing ?? ''));
  if (!m) return insertTemplate(existing, key, max);
  const next = `${insertTemplate(m[1], key)}\n\n${m[2]}`;
  return next.length > max ? null : next;
}
