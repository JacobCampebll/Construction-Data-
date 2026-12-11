// Zero-migration home for new Setup data (§4): JSON values in the key/value `setting` table,
// written only through useSettings().put / putMany. When that write is refused the value is
// kept in this browser under taccon.setup.<key> and the page says "Saved on this computer only".
export const LOCAL_PREFIX = 'taccon.setup.';
export const LOCAL_NOTE = 'Saved on this computer only';

function readLocal(key) {
  try {
    const raw = localStorage.getItem(LOCAL_PREFIX + key);
    return raw == null ? undefined : JSON.parse(raw);
  } catch { return undefined; }
}
function writeLocal(key, value) {
  try { localStorage.setItem(LOCAL_PREFIX + key, JSON.stringify(value)); return true; } catch { return false; }
}
function dropLocal(key) {
  try { localStorage.removeItem(LOCAL_PREFIX + key); } catch { /* private mode */ }
}

// settings: { key: value } from useSettings().s. The saved row wins, then this browser's copy,
// then the fallback.
export function getSetupValue(settings, key, fallback) {
  const v = settings?.[key];
  if (v !== undefined && v !== null) return v;
  const local = readLocal(key);
  return local === undefined ? fallback : local;
}

/*
 * putMany: useSettings().putMany (resolves true when the row was written). Returns
 * { ok, local }: local is true when the database refused and the value was kept in this browser.
 * opts.localKey: keep the local copy under another key (job setup keeps one per job).
 */
export async function putSetupValue(putMany, key, value, opts = {}) {
  let saved = false;
  try { saved = Boolean(await putMany({ [key]: value })); } catch { saved = false; }
  const localKey = opts.localKey || key;
  if (saved) { dropLocal(localKey); return { ok: true, local: false }; }
  const kept = writeLocal(localKey, opts.localValue === undefined ? value : opts.localValue);
  return { ok: kept, local: kept };
}

export { readLocal as getLocalSetupValue };
