// Saved report filter templates, per user and per report, kept in this browser
// (localStorage). Nothing is stored in the database; a shared/global template
// would need a table and is not part of this.
import { presetRange } from '../components/hj/FilterPanel.jsx';

const key = (report) => `hj:tpl:${report}`;
const local = () => (typeof localStorage === 'undefined' ? null : localStorage);

export function loadTemplates(report, storage = local()) {
  if (!report || !storage) return {};
  try {
    const v = JSON.parse(storage.getItem(key(report)) || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}

function write(report, all, storage) {
  try { storage?.setItem(key(report), JSON.stringify(all)); } catch { /* private mode */ }
}

export function saveTemplate(report, name, value, storage = local()) {
  const n = String(name || '').trim();
  if (!report || !n) return loadTemplates(report, storage);
  const all = { ...loadTemplates(report, storage), [n]: value };
  write(report, all, storage);
  return all;
}

export function deleteTemplate(report, name, storage = local()) {
  const all = { ...loadTemplates(report, storage) };
  delete all[name];
  write(report, all, storage);
  return all;
}

// Rename a saved template. Refused (no change) when the new name is blank or already used.
export function renameTemplate(report, from, to, storage = local()) {
  const all = loadTemplates(report, storage);
  const n = String(to || '').trim();
  if (!(from in all) || !n || n === from || n in all) return all;
  const next = {};
  for (const [k, v] of Object.entries(all)) next[k === from ? n : k] = v;
  write(report, next, storage);
  return next;
}

// A saved "Last 7 Days" stays relative: its dates are worked out again when it is picked.
export function templateValue(saved, today, weekStart = 1) {
  if (!saved) return saved;
  const d = saved.date;
  if (d && d.preset && d.preset !== 'custom') {
    const r = presetRange(d.preset, today, weekStart);
    if (r) return { ...saved, date: { ...d, ...r } };
  }
  return saved;
}
