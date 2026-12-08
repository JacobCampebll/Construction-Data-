import { db, must } from './supabase.js';

// Everything on one card, in one go.
export async function loadCard(id) {
  const [card, cols, emps, eqs, hours, mats, signs, subs] = await Promise.all([
    db.from('time_card').select('*').eq('id', id).maybeSingle(),
    db.from('card_cost_code').select('*').eq('card_id', id).order('sort').order('created_at'),
    db.from('card_employee').select('*, employee:employee_id(id,employee_no,first_name,last_name,pay_class_id)').eq('card_id', id).order('sort').order('created_at'),
    db.from('card_equipment').select('*, equipment:equipment_id(id,equipment_no,description), operator:operator_employee_id(id,employee_no,first_name,last_name)').eq('card_id', id).order('sort').order('created_at'),
    db.from('card_hours').select('*').eq('card_id', id),
    db.from('card_material').select('*').eq('card_id', id).order('sort').order('created_at'),
    db.from('card_signoff').select('*').eq('card_id', id),
    db.from('card_sub').select('*').eq('card_id', id).order('sort').order('created_at'),
  ]);
  const c = must(card);
  if (!c) return null;
  return {
    card: c,
    cols: must(cols),
    emps: must(emps),
    eqs: must(eqs),
    hours: must(hours),
    mats: must(mats),
    signs: must(signs),
    subs: must(subs),
  };
}

export const empName = (e) => (e ? `${e.last_name}, ${e.first_name}` : '');
export const hourKey = (colId, kind, rowId) => `${colId}|${kind}|${rowId}`;

export function hoursMap(rows) {
  const m = {};
  for (const h of rows) {
    const kind = h.card_employee_id ? 'e' : 'q';
    m[hourKey(h.card_cost_code_id, kind, h.card_employee_id || h.card_equipment_id)] = h;
  }
  return m;
}
