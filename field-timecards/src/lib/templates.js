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
  try { if (storage?.getItem(`hj:tpl-default:${report}`) === name) storage.removeItem?.(`hj:tpl-default:${report}`); } catch { /* private mode */ }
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
  try { if (storage?.getItem(`hj:tpl-default:${report}`) === from) storage.setItem(`hj:tpl-default:${report}`, n); } catch { /* private mode */ }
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

// The user's default template for a report (A5): picked and applied when the report opens.
// Stored beside the templates in this browser, under hj:tpl-default:<report>.
const defKey = (report) => `hj:tpl-default:${report}`;

export function defaultTemplate(report, storage = local()) {
  if (!report || !storage) return '';
  try {
    const name = storage.getItem(defKey(report)) || '';
    return name && name in loadTemplates(report, storage) ? name : '';
  } catch { return ''; }
}

// name '' clears the default.
export function setDefaultTemplate(report, name, storage = local()) {
  if (!report || !storage) return;
  try {
    if (name) storage.setItem(defKey(report), name);
    else storage.removeItem?.(defKey(report));
  } catch { /* private mode */ }
}
