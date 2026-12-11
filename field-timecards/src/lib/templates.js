// Saved report filter templates, per user and per report, in field.report_template
// (owner_email, report, name, filters, is_default, is_shared; RLS = own rows, shared ones readable).
// This browser keeps a copy (hj:tpl:<report>, hj:tpl-default:<report>) so the screens stay
// synchronous and work offline or signed out; every change is also written to the table, and
// syncTemplates() reads the table back (templates saved only in this browser before are uploaded).
import { presetRange } from '../components/hj/FilterPanel.jsx';
import { db } from './supabase.js';
import { prefEmail } from './userPrefs.js';

export const TEMPLATE_TABLE = 'report_template';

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
  if (storage === local()) remote((c, email) => upsertRows(c, email, report, { [n]: value }));
  return all;
}

export function deleteTemplate(report, name, storage = local()) {
  const all = { ...loadTemplates(report, storage) };
  delete all[name];
  write(report, all, storage);
  try { if (storage?.getItem(`hj:tpl-default:${report}`) === name) storage.removeItem?.(`hj:tpl-default:${report}`); } catch { /* private mode */ }
  if (storage === local()) remote((c, email) => c.from(TEMPLATE_TABLE).delete().eq('owner_email', email).eq('report', report).eq('name', name));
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
  if (storage === local()) remote((c, email) => c.from(TEMPLATE_TABLE).update({ name: n }).eq('owner_email', email).eq('report', report).eq('name', from));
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
  if (storage === local()) remote((c, email) => markDefault(c, email, report, name));
}

// ---------------------------------------------------------------------------------------------
// The database side. Every call is best effort: signed out, offline or refused leaves this
// browser's copy as the record.
// ---------------------------------------------------------------------------------------------
let pending = Promise.resolve();
// Runs fn(client, email) after earlier writes, when someone is signed in. Resolves true when it ran
// without an error.
export function remote(fn, client = db) {
  pending = pending.then(async () => {
    if (!client) return false;
    const email = await prefEmail(client);
    if (!email) return false;
    try { const r = await fn(client, email); return !r?.error; } catch { return false; }
  });
  return pending;
}

// Rows for report_template from { name: filters }.
export const templateRows = (email, report, all = {}, def = '') => Object.entries(all).map(([name, filters]) => (
  { owner_email: email, report, name, filters: filters && typeof filters === 'object' ? filters : {}, ...(def ? { is_default: name === def } : {}) }
));
const upsertRows = (c, email, report, all, def) => c.from(TEMPLATE_TABLE).upsert(templateRows(email, report, all, def), { onConflict: 'owner_email,report,name' });

async function markDefault(c, email, report, name) {
  const off = await c.from(TEMPLATE_TABLE).update({ is_default: false }).eq('owner_email', email).eq('report', report).eq('is_default', true);
  if (off?.error || !name) return off;
  return c.from(TEMPLATE_TABLE).update({ is_default: true }).eq('owner_email', email).eq('report', report).eq('name', name);
}

/*
 * Merge report_template rows into this browser's copy: the user's own rows (and shared rows from
 * others, by name, when the user has none by that name). Returns { all, def }.
 */
export function mergeTemplateRows(rows = [], email = '', localAll = {}, localDef = '') {
  const own = rows.filter((r) => String(r.owner_email || '').toLowerCase() === email);
  const shared = rows.filter((r) => r.is_shared && String(r.owner_email || '').toLowerCase() !== email);
  const all = { ...localAll };
  for (const r of shared) if (!(r.name in all)) all[r.name] = r.filters || {};
  for (const r of own) all[r.name] = r.filters || {};
  const d = own.find((r) => r.is_default);
  return { all, def: d ? d.name : localDef };
}

/*
 * Read the report's templates from the database into this browser and upload templates that so
 * far live only here. Resolves { all, def } (this browser's copy when nothing could be read).
 */
export async function syncTemplates(report, { client = db, storage = local() } = {}) {
  const here = () => ({ all: loadTemplates(report, storage), def: defaultTemplate(report, storage) });
  if (!report || !client) return here();
  const email = await prefEmail(client);
  if (!email) return here();
  try {
    const { data, error } = await client.from(TEMPLATE_TABLE).select('owner_email,report,name,filters,is_default,is_shared').eq('report', report);
    if (error) return here();
    const { all: localAll, def: localDef } = here();
    const rows = data || [];
    const mine = new Set(rows.filter((r) => String(r.owner_email || '').toLowerCase() === email).map((r) => r.name));
    // Shared templates from other people were copied here by an earlier sync; never upload them as the user's own.
    const sharedNames = new Set(rows.filter((r) => r.is_shared && String(r.owner_email || '').toLowerCase() !== email).map((r) => r.name));
    const onlyHere = Object.fromEntries(Object.entries(localAll).filter(([n]) => !mine.has(n) && !sharedNames.has(n)));
    if (Object.keys(onlyHere).length) await upsertRows(client, email, report, onlyHere, localDef && localDef in onlyHere ? localDef : '');
    const { all, def } = mergeTemplateRows(rows, email, localAll, localDef);
    write(report, all, storage);
    try { if (def) storage?.setItem(defKey(report), def); } catch { /* private mode */ }
    return { all, def: def in all ? def : '' };
  } catch { return here(); }
}
