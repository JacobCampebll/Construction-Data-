// List sync: bring the field reference lists in line with an outside source.
//
// A source plugs in through a *source adapter*:
//
//   {
//     source: 'viewpoint',                       // written to each row's source column
//     fetchList: async (list) => MappedRow[],     // list is one of LIST_ORDER
//   }
//
// A MappedRow is already in field terms:
//   { external_id, <natural key>, ...owned columns, pay_class_code?, department_code? }
// Lookups are given as codes; the engine turns them into ids.
//
// The engine writes through a *store* (see store.js for the database one):
//   list(table, columns) -> rows
//   insert(table, rows)
//   update(table, id, patch)
//   touch(table, ids, patch)                     // same patch on many rows
//   startRun(run) -> id, finishRun(id, patch)
//
// Rules
//  - A row is matched by (source, external_id) first, then by its natural key. Matching by
//    natural key takes over a row entered by hand or by CSV: its source becomes the sync source.
//  - Only the list's owned columns are written. App-only columns are left alone.
//  - A source row missing from a full list deactivates the matching synced row (active = false).
//    Nothing is ever deleted.
//  - Rows from other sources (manual, csv, test) are never deactivated.
//  - Problems are collected per row; one bad row does not stop the rest.

import { LISTS, LIST_ORDER } from './lists.js';

const normKey = (v) => String(v ?? '').trim().toLowerCase();
const blank = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
const same = (a, b) => (blank(a) && blank(b)) || (typeof a === 'string' || typeof b === 'string'
  ? String(a ?? '').trim() === String(b ?? '').trim()
  : a === b);

/**
 * Work out what a sync of one list would change. Pure: no database access.
 *
 * @param {string} list        one of LIST_ORDER
 * @param {object[]} existing  current rows of the field table
 * @param {object[]} incoming  mapped rows from the adapter
 * @param {object} opt         { source, refIds: { [list]: { [normalized code]: id } }, fullList: true }
 * @returns {{ inserts: object[], updates: {id, patch}[], unchanged: string[], deactivate: string[], issues: object[] }}
 */
export function planSync(list, existing, incoming, opt) {
  const cfg = LISTS[list];
  if (!cfg) throw new Error(`Unknown list: ${list}`);
  const { source, refIds = {}, fullList = true } = opt;
  const key = cfg.key;

  const byExt = new Map();
  const byKey = new Map();
  for (const r of existing) {
    if (r.external_id) byExt.set(`${r.source}|${r.external_id}`, r);
    byKey.set(normKey(r[key]), r);
  }

  const plan = { inserts: [], updates: [], unchanged: [], deactivate: [], issues: [] };
  const issue = (row, problem, skipped = true) => plan.issues.push({ list, external_id: row?.external_id ?? null, key: row?.[key] ?? null, problem, skipped });
  const seenExt = new Set();
  const seenKey = new Set();
  const matched = new Set();

  for (const raw of incoming) {
    if (blank(raw.external_id)) { issue(raw, 'No source id'); continue; }
    if (blank(raw[key])) { issue(raw, `No ${key}`); continue; }
    const ext = String(raw.external_id).trim();
    const k = normKey(raw[key]);
    if (seenExt.has(ext)) { issue(raw, 'Source id appears twice; later row skipped'); continue; }
    if (seenKey.has(k)) { issue(raw, `${key} ${raw[key]} appears twice (for example in two companies); later row skipped`); continue; }

    // Build the row in table columns: owned columns plus resolved lookups.
    const row = {};
    const unresolved = new Set();
    for (const c of cfg.owned) if (c in raw) row[c] = typeof raw[c] === 'string' ? raw[c].trim() : raw[c];
    for (const ref of cfg.refs) {
      if (!(ref.from in raw)) continue;
      const code = raw[ref.from];
      if (blank(code)) { row[ref.column] = null; continue; }
      const id = refIds[ref.list]?.[normKey(code)];
      if (id) row[ref.column] = id;
      else { unresolved.add(ref.column); issue(raw, `${ref.list} "${code}" not found; left as is`, false); }
    }

    let cur = byExt.get(`${source}|${ext}`);
    if (!cur) {
      const other = byKey.get(k);
      if (other && other.source === source && other.external_id && other.external_id !== ext) {
        issue(raw, `${key} ${raw[key]} already belongs to source id ${other.external_id}; skipped`);
        continue;
      }
      cur = other;
    }
    seenExt.add(ext); seenKey.add(k);

    if (!cur) {
      const ins = { ...row, source, external_id: ext };
      for (const c of unresolved) ins[c] = null;
      plan.inserts.push(ins);
      continue;
    }

    matched.add(cur.id);
    const patch = {};
    for (const [c, v] of Object.entries(row)) if (!same(cur[c], v)) patch[c] = v;
    if (cur.source !== source) patch.source = source;
    if (cur.external_id !== ext) patch.external_id = ext;
    if (Object.keys(patch).length) plan.updates.push({ id: cur.id, patch });
    else plan.unchanged.push(cur.id);
  }

  if (fullList) {
    for (const r of existing) {
      if (r.source === source && !matched.has(r.id) && r.active !== false) plan.deactivate.push(r.id);
    }
  }
  return plan;
}

const countsOf = (p) => ({
  added: p.inserts.length,
  changed: p.updates.length,
  unchanged: p.unchanged.length,
  deactivated: p.deactivate.length,
  skipped: p.issues.filter((i) => i.skipped).length,
});

/**
 * Run a sync for some or all lists.
 *
 * @param {object} p
 * @param {object} p.adapter   source adapter (see top of file)
 * @param {object} p.store     database store
 * @param {string[]} [p.lists] defaults to every list, always run in LIST_ORDER
 * @param {boolean} [p.dryRun] plan only; nothing is written except the run log row
 * @param {() => Date} [p.now]
 * @returns {Promise<{ id, status, counts, issues, error? }>}
 */
export async function runSync({ adapter, store, lists = LIST_ORDER, dryRun = false, now = () => new Date() }) {
  if (!adapter?.source || typeof adapter.fetchList !== 'function') throw new Error('Source adapter is missing fetchList');
  const todo = LIST_ORDER.filter((l) => lists.includes(l));
  const runId = await store.startRun({ source: adapter.source, entities: todo, dry_run: dryRun });
  const counts = {};
  const issues = [];
  let error = null;

  try {
    for (const list of todo) {
      const cfg = LISTS[list];
      const incoming = await adapter.fetchList(list);
      const cols = ['id', 'source', 'external_id', 'active', ...cfg.owned];
      const existing = await store.list(cfg.table, [...new Set(cols)]);

      const refIds = {};
      for (const ref of cfg.refs) {
        const rk = LISTS[ref.list].key;
        const rows = await store.list(LISTS[ref.list].table, ['id', rk]);
        refIds[ref.list] = Object.fromEntries(rows.map((r) => [normKey(r[rk]), r.id]));
      }

      const plan = planSync(list, existing, incoming, { source: adapter.source, refIds, fullList: adapter.fullList !== false });
      counts[list] = countsOf(plan);
      issues.push(...plan.issues);
      if (dryRun) continue;

      const stamp = now().toISOString();
      if (plan.inserts.length) await store.insert(cfg.table, plan.inserts.map((r) => ({ ...r, synced_at: stamp })));
      for (const u of plan.updates) await store.update(cfg.table, u.id, { ...u.patch, synced_at: stamp });
      if (plan.unchanged.length) await store.touch(cfg.table, plan.unchanged, { synced_at: stamp });
      if (plan.deactivate.length) await store.touch(cfg.table, plan.deactivate, { active: false, synced_at: stamp });
    }
  } catch (e) {
    error = e?.message || String(e);
  }

  const status = error ? (Object.keys(counts).length ? 'partial' : 'failed') : 'ok';
  await store.finishRun(runId, { status, counts, issues: issues.slice(0, 500), error, finished_at: now().toISOString() });
  return { id: runId, status, counts, issues, ...(error ? { error } : {}) };
}
