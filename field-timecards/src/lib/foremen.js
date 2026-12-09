import { db, must } from './supabase.js';

// Foremen from the crew schedule (office only), linked to their login when they have one.
export async function loadForemen() {
  return must(await db.from('v_foremen').select('foreman_key,foreman_name,email,superintendent_code,last_scheduled').order('foreman_name'));
}

// Limit a time_card query to one foreman: their login, or cards the office keeps under their name.
export function whereForeman(q, f) {
  if (!f) return q;
  const name = f.foreman_name.replace(/[",()]/g, ' ');
  return f.email
    ? q.or(`foreman_email.eq.${f.email},foreman_name.ilike."${name}"`)
    : q.ilike('foreman_name', name);
}
