// Change-order columns on a card: the same cost code can appear twice (base work and a CO),
// so a CO column always carries "(CO #n)" (or "(CO)" when the number is unknown).

// coNumbers: { [change_order_id]: co_number }
export function coSuffix(col, coNumbers = {}) {
  if (!col?.change_order_id) return '';
  const n = coNumbers?.[col.change_order_id];
  return n != null && String(n).trim() !== '' ? `(CO #${String(n).trim()})` : '(CO)';
}

// "3020 TEST Surface course (CO #1)"; plain text for a base (non-CO) column.
export function coColumnLabel(text, col, coNumbers = {}) {
  const t = String(text ?? '').trim();
  const s = coSuffix(col, coNumbers);
  if (!s) return t;
  return t ? `${t} ${s}` : s;
}

// { id: co_number } from change_order rows.
export const coNumberMap = (rows = []) => Object.fromEntries((rows || []).map((r) => [r.id, r.co_number]));
