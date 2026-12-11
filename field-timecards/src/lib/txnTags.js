// Transaction tags (FB-C): tags on one cost code line of a time card, in field.card_cost_code_tag
// (card_cost_code_id, tag_id; card_id is filled by the database from the line, so RLS follows
// the card). Tags usable here have applies_to 'transaction' or 'any'.
import { db } from './supabase.js';

export const TXN_TABLE = 'card_cost_code_tag';
export const TXN_APPLIES = ['any', 'transaction'];
const BATCH = 200;

// Active tags a line can carry, by name.
export function txnTagOptions(tags = []) {
  return tags
    .filter((t) => t && t.active !== false && (!t.applies_to || TXN_APPLIES.includes(t.applies_to)))
    .sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true }));
}

// links: card_cost_code_tag rows; tags: tag rows. -> Map(card_cost_code_id -> [tag names, sorted]).
export function tagsByLine(links = [], tags = []) {
  const name = new Map(tags.map((t) => [t.id, t.name]));
  const out = new Map();
  for (const l of links) {
    const n = name.get(l.tag_id);
    if (!n) continue;
    if (!out.has(l.card_cost_code_id)) out.set(l.card_cost_code_id, []);
    const list = out.get(l.card_cost_code_id);
    if (!list.includes(n)) list.push(n);
  }
  for (const list of out.values()) list.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return out;
}

// The insert row for one tag on one line (card_id comes from the database trigger).
export const txnTagRow = (lineId, tagId) => ({ card_cost_code_id: lineId, tag_id: tagId });

async function inParts(ids, make) {
  const uniq = [...new Set((ids || []).filter(Boolean))];
  const out = [];
  for (let i = 0; i < uniq.length; i += BATCH) {
    const { data, error } = await make(uniq.slice(i, i + BATCH));
    if (error) throw error;
    out.push(...(data || []));
  }
  return out;
}

// Tag names per line for the given card_cost_code ids. A refused read gives an empty map.
export async function loadTxnTags(lineIds = [], client = db) {
  if (!client || !lineIds.length) return new Map();
  try {
    const links = await inParts(lineIds, (part) => client.from(TXN_TABLE).select('card_cost_code_id,tag_id').in('card_cost_code_id', part));
    if (!links.length) return new Map();
    const tags = await inParts(links.map((l) => l.tag_id), (part) => client.from('tag').select('id,name').in('id', part));
    return tagsByLine(links, tags);
  } catch { return new Map(); }
}

export async function addTxnTag(lineId, tagId, client = db) {
  const { error } = await client.from(TXN_TABLE).insert(txnTagRow(lineId, tagId));
  if (error) throw error;
}

export async function removeTxnTag(lineId, tagId, client = db) {
  const { error } = await client.from(TXN_TABLE).delete().eq('card_cost_code_id', lineId).eq('tag_id', tagId);
  if (error) throw error;
}
