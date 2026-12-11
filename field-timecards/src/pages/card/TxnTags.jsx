import { useEffect, useState } from 'react';
import { db, friendly } from '../../lib/supabase.js';
import { TXN_TABLE, txnTagOptions, addTxnTag, removeTxnTag } from '../../lib/txnTags.js';

/*
 * Transaction tags on one cost code line of a card (card_cost_code_tag). Lists the line's tags;
 * when editable, + Tag picks from tags used on 'transaction' or 'any' and × removes one.
 * The database fills card_id from the line, and RLS lets only people who can edit the card change it.
 */
export default function TxnTags({ lineId, editable = false, code = '' }) {
  const [tags, setTags] = useState(null);
  const [options, setOptions] = useState(null);
  const [picking, setPicking] = useState(false);
  const [err, setErr] = useState('');

  async function load() {
    const { data, error } = await db.from(TXN_TABLE).select('tag_id, tag:tag_id(id,name)').eq('card_cost_code_id', lineId);
    if (error) { setTags([]); return; }
    setTags((data || []).map((r) => ({ id: r.tag_id, name: r.tag?.name || '' })).filter((t) => t.name).sort((a, b) => a.name.localeCompare(b.name)));
  }
  useEffect(() => { if (lineId) load().catch(() => setTags([])); }, [lineId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function openPicker() {
    setPicking(true); setErr('');
    if (options) return;
    const { data, error } = await db.from('tag').select('id,name,applies_to,active').in('applies_to', ['any', 'transaction']).order('name');
    setOptions(error ? [] : txnTagOptions(data || []));
  }
  async function add(tagId) {
    setErr('');
    try { await addTxnTag(lineId, tagId); setPicking(false); await load(); } catch (e) { setErr(friendly(e)); }
  }
  async function remove(tagId) {
    setErr('');
    try { await removeTxnTag(lineId, tagId); await load(); } catch (e) { setErr(friendly(e)); }
  }

  const list = tags || [];
  if (!editable && !list.length) return null;
  const free = (options || []).filter((o) => !list.some((t) => t.id === o.id));
  return (
    <div className="tc-txn-tags" aria-label={`Transaction tags for ${code}`}>
      {list.map((t) => (
        <span key={t.id} className="chip on small">{t.name}
          {editable && <button type="button" className="chip-x" aria-label={`Remove tag ${t.name} from ${code}`} onClick={() => remove(t.id)}>✕</button>}
        </span>
      ))}
      {editable && !picking && <button type="button" className="hj-link-btn plain small" aria-label={`Add tag to ${code}`} onClick={openPicker}>+ Tag</button>}
      {editable && picking && (
        <select aria-label={`Tag for ${code}`} defaultValue="" onChange={(e) => e.target.value && add(e.target.value)} onBlur={() => setPicking(false)}>
          <option value="">{options === null ? 'Loading…' : free.length ? 'Pick a tag…' : 'No transaction tags'}</option>
          {free.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      )}
      {err && <span className="bad small" role="alert">{err}</span>}
    </div>
  );
}
