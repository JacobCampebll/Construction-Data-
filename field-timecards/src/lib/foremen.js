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

// Employee numbers for the foremen, matched by name ("FIRST LAST" or "LAST, FIRST"),
// so pickers can read "6333: Jacob Campbell" like HeavyJob. Unmatched foremen keep no number.
export function attachEmployeeNos(foremen = [], employees = []) {
  const key = (s) => String(s || '').toUpperCase().replace(/[^A-Z ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const byName = new Map();
  for (const e of employees) {
    if (!e.employee_no) continue;
    byName.set(key(`${e.first_name} ${e.last_name}`), e.employee_no);
    byName.set(key(`${e.last_name} ${e.first_name}`), e.employee_no);
  }
  return foremen.map((f) => ({ ...f, employee_no: f.employee_no || byName.get(key(f.foreman_name)) || null }));
}

// Foremen with their employee numbers when the employee list can be read.
export async function loadForemenLabeled() {
  const [foremen, emps] = await Promise.all([
    loadForemen(),
    db.from('employee').select('employee_no,first_name,last_name').then(({ data }) => data || [], () => []),
  ]);
  return attachEmployeeNos(foremen, emps);
}
