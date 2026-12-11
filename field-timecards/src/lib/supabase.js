import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export const configured = Boolean(url && key);

// All app tables and views live in the "field" schema.
export const db = configured
  ? createClient(url, key, {
      db: { schema: 'field' },
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    })
  : null;

export const AUTH_MODE = (import.meta.env.VITE_AUTH_MODE || 'magiclink').toLowerCase();

// Throws a readable Error when a Supabase call fails.
export function must({ data, error }) {
  if (error) throw new Error(friendly(error));
  return data;
}

export function friendly(error) {
  const msg = error?.message || String(error);
  if (/Invalid schema: field/i.test(msg)) {
    return 'The database is not serving the "field" schema yet. An admin needs to add it under Supabase > Project Settings > Data API > Exposed schemas.';
  }
  if (/duplicate key value.*time_card_foreman_email_job_number_work_date_shift_key/i.test(msg)) {
    return 'You already have a card for that job, date and shift.';
  }
  // Server payroll lock (submit / approve / reject / revise, new card, date move).
  if (/payroll-locked/i.test(msg)) return 'This date is payroll-locked (Preferences)';
  if (/row-level security/i.test(msg)) return 'You do not have permission to change this.';
  return msg;
}

export async function rpc(name, args) {
  return must(await db.rpc(name, args));
}
