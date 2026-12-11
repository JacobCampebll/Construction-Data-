/*
 * Unsent transactions for the Field App (FB-QUEUE). Field pages try the direct write first;
 * when the iPad is offline the write is kept here and sent later (Send All, or when the
 * browser comes back online). Rows live in localStorage; photo bytes live in IndexedDB
 * (database taccon-field, store photos) so a few pictures don't fill localStorage.
 * No server change: each kind is sent by an ordinary insert / update, as the page would.
 */
export const QUEUE_KEY = 'taccon.field.queue';
export const KINDS = ['diary', 'photo', 'material', 'sub', 'meeting', 'attendee', 'form', 'near_miss', 'incident', 'observation', 'pc_item'];

const listeners = new Set();
let memory = [];

function storage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

function read() {
  const s = storage();
  if (!s) return memory;
  try { return JSON.parse(s.getItem(QUEUE_KEY) || '[]') || []; } catch { return []; }
}

function write(items) {
  memory = items;
  const s = storage();
  try { s?.setItem(QUEUE_KEY, JSON.stringify(items)); } catch { /* full or private mode: memory only */ }
  for (const fn of listeners) { try { fn(items); } catch { /* listener error */ } }
}

let seq = 0;
const newId = () => `q${Date.now().toString(36)}${(seq += 1).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function enqueue(item) {
  const row = { id: newId(), job: null, date: null, payload: {}, tries: 0, lastError: null, ...item, createdAt: item.createdAt || new Date().toISOString() };
  write([...read(), row]);
  return row;
}

export function list() {
  return read().slice().sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
}

export function count({ kind, job, date } = {}) {
  return read().filter((r) => (!kind || r.kind === kind) && (!job || r.job === job) && (!date || r.date === date)).length;
}

export function remove(id) {
  write(read().filter((r) => r.id !== id));
}

export function clear() { write([]); }

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// The write failed because the iPad is offline (not because the database said no).
export function isNetworkError(e, nav = globalThis.navigator) {
  if (nav && nav.onLine === false) return true;
  const msg = String(e?.message || e || '');
  return e?.name === 'TypeError' && /fetch|network|load failed/i.test(msg) || /Failed to fetch|NetworkError|Load failed/i.test(msg);
}

/*
 * Send everything, oldest first. handlers: { [kind]: async (item, db) => void }.
 * A sent item is removed; a failed one stays with tries + 1 and lastError.
 * onProgress({ sent, total }) after each item. Returns { sent, failed, total }.
 */
let flushing = null;
export function flush(db, handlers = {}, onProgress) {
  if (flushing) return flushing;
  flushing = (async () => {
    const items = list();
    let sent = 0;
    let failed = 0;
    for (const item of items) {
      const run = handlers[item.kind];
      try {
        if (!run) throw new Error(`Nothing sends ${item.kind} yet.`);
        await run(item, db);
        remove(item.id);
        sent += 1;
      } catch (e) {
        failed += 1;
        write(read().map((r) => (r.id === item.id ? { ...r, tries: (r.tries || 0) + 1, lastError: String(e?.message || e) } : r)));
      }
      onProgress?.({ sent, failed, total: items.length });
    }
    return { sent, failed, total: items.length };
  })();
  return flushing.finally(() => { flushing = null; });
}

// --- photo bytes in IndexedDB -------------------------------------------------
const DB_NAME = 'taccon-field';
const STORE = 'photos';

function openDb() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) { reject(new Error('This browser cannot keep photos offline.')); return; }
    const req = globalThis.indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn) {
  const idb = await openDb();
  return new Promise((resolve, reject) => {
    const t = idb.transaction(STORE, mode);
    const out = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(out?.result);
    t.onerror = () => reject(t.error);
  });
}

export const putPhoto = (key, blob) => tx('readwrite', (s) => s.put(blob, key));
export const getPhoto = (key) => tx('readonly', (s) => s.get(key));
export const deletePhoto = (key) => tx('readwrite', (s) => s.delete(key));

// base64 <-> Blob for the photo function's JSON body.
export function base64ToBlob(b64, type = 'image/jpeg') {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

export async function blobToBase64(blob) {
  const raw = blob.arrayBuffer ? await blob.arrayBuffer() : await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(blob);
  });
  const buf = new Uint8Array(raw);
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
}
