/*
 * Voice Log keyword helper for the Field Diary. A fixed word list and plain regular
 * expressions: the same notes always give the same highlights and tag suggestions.
 *   - activity phrases: shown as orange pills in the preview strip
 *   - alert terms: shown with a red underline / alert pill
 *   - tag rules: which one-tap Diary tag each word suggests
 */

export const ACTIVITY_PHRASES = ['crew arrived', 'paving', 'milling', 'tack', 'concrete pour', 'base', 'surface', 'plant',
  'inspection', 'density', 'core', 'rain', 'weather', 'delivery'];
export const ALERT_TERMS = ['major issue', 'issue', 'delay', 'incident', 'injury', 'near miss', 'breakdown', 'down', 'rejected', 'stop work'];

// Diary tag -> the words in the notes that suggest it.
export const TAG_RULES = [
  { tag: 'DELAY', words: ['delay', 'stop work', 'major issue', 'rain', 'weather'] },
  { tag: 'QAQC', words: ['inspection', 'density', 'core', 'rejected', 'inspector', 'testing'] },
  { tag: 'EQP', words: ['breakdown', 'down', 'equipment', 'paver', 'roller', 'mill machine'] },
  { tag: 'BTPLANT', words: ['plant'] },
  { tag: 'QUARRY', words: ['quarry', 'stone', 'aggregate', 'base'] },
  { tag: 'SUB', words: ['sub', 'subcontractor', 'subs'] },
  { tag: 'TRUCK', words: ['truck', 'trucking', 'delivery', 'hauling'] },
  { tag: 'UTILITY', words: ['utility', 'utilities', 'gas line', 'water line', 'power line'] },
];
export const SUGGESTED_TAGS = TAG_RULES.map((r) => r.tag);

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Whole words only, any case; a plain plural ("cores", "delays") still counts.
const phraseSource = (p) => esc(p).replace(/ /g, '\\s+');
const wordRe = (list) => new RegExp(`\\b(?:${[...list].sort((a, b) => b.length - a.length).map(phraseSource).join('|')})(?:s|es)?\\b`, 'gi');
const ALL = [...ACTIVITY_PHRASES.map((p) => [p, 'activity']), ...ALERT_TERMS.map((p) => [p, 'alert'])];
const KIND = new Map(ALL.map(([p, k]) => [p, k]));
const ANY_RE = wordRe(ALL.map(([p]) => p));

// The dictionary phrase a match stands for ("Delays" -> "delay", "Concrete  Pour" -> "concrete pour").
function canonical(match) {
  const m = match.toLowerCase().replace(/\s+/g, ' ');
  if (KIND.has(m)) return m;
  for (const cut of [2, 1]) if (KIND.has(m.slice(0, -cut))) return m.slice(0, -cut);
  return m;
}

/*
 * Split text into pieces for the preview strip: [{ text, kind }] where kind is
 * 'activity', 'alert' or null. Longer phrases win ("major issue" over "issue").
 */
export function highlightSegments(text) {
  const s = String(text || '');
  const out = [];
  let at = 0;
  for (const m of s.matchAll(ANY_RE)) {
    if (m.index > at) out.push({ text: s.slice(at, m.index), kind: null });
    const phrase = canonical(m[0]);
    out.push({ text: m[0], kind: KIND.get(phrase) || null, phrase });
    at = m.index + m[0].length;
  }
  if (at < s.length) out.push({ text: s.slice(at), kind: null });
  return out;
}

// The distinct phrases found, in dictionary order: { activity: [...], alerts: [...] }.
export function detectKeywords(text) {
  const found = new Set(highlightSegments(text).filter((p) => p.kind).map((p) => p.phrase));
  return { activity: ACTIVITY_PHRASES.filter((p) => found.has(p)), alerts: ALERT_TERMS.filter((p) => found.has(p)) };
}

/*
 * One-tap tag suggestions for these notes: the tags whose words appear, minus the tags
 * already on the diary (compared without case). Order follows TAG_RULES.
 */
export function suggestTags(text, selected = []) {
  const s = String(text || '');
  const have = new Set(selected.map((t) => String(t).toLowerCase()));
  return TAG_RULES.filter((r) => !have.has(r.tag.toLowerCase()) && wordRe(r.words).test(s)).map((r) => r.tag);
}
