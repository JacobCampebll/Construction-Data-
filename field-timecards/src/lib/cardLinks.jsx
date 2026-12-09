import { Link } from 'react-router-dom';
import { db } from './supabase.js';
import { niceDate } from './dates.js';

// Look up the cards behind change-log rows. A card id that no longer exists comes
// back as { deleted: true } with whatever the log remembers about it, so the page can
// say "deleted" instead of linking to a card that will not open.
export async function lookupCards(rows, known = {}) {
  const need = [...new Set(rows.map((r) => r.card_id).filter((id) => id && !known[id]))];
  if (!need.length) return {};
  const out = {};
  for (let i = 0; i < need.length; i += 200) {
    const part = need.slice(i, i + 200);
    const { data, error } = await db.from('time_card').select('id,job_number,work_date,foreman_name').in('id', part);
    if (error) return out; // leave unknown; links still work
    for (const c of data) out[c.id] = c;
    for (const id of part) {
      if (out[id]) continue;
      const remembered = rows.find((r) => r.card_id === id && r.table_name === 'time_card' && (r.before || r.after));
      out[id] = { deleted: true, ...(remembered ? remembered.before || remembered.after : {}) };
    }
  }
  return out;
}

export const cardLabel = (c) => (c && c.job_number ? `${c.job_number} · ${niceDate(c.work_date)} · ${c.foreman_name || ''}`.replace(/ · $/, '') : '');

// Link to a card from the change log, or plain "deleted" text when the card is gone.
export function CardRef({ id, card, text }) {
  if (!id) return null;
  if (card?.deleted) {
    const label = cardLabel(card);
    return <span className="muted" title="This card was deleted">{label ? `${label} · ` : ''}<i>deleted</i></span>;
  }
  return <Link to={`/card/${id}`}>{text || cardLabel(card) || 'open card'}</Link>;
}
