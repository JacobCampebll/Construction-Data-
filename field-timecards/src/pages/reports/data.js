// Read-only lookups the Job, Cost Code and Time Card reports share (no new tables or views).
import { db } from '../../lib/supabase.js';
import { fetchAll } from './kit.jsx';
import { costByCode } from '../../lib/reportCalc.js';

export const BATCH = 150;

// Run make(part) over a list in batches of `size` (an in() list stays short) and join the rows.
export async function inBatches(list, make, size = BATCH) {
  const uniq = [...new Set((list || []).filter((x) => x != null && x !== ''))];
  const out = [];
  for (let i = 0; i < uniq.length; i += size) {
    const part = uniq.slice(i, i + size);
    out.push(...await fetchAll(() => make(part)));
  }
  return out;
}

/*
 * Job-to-date figures for a set of jobs (FB-1).
 *   progress: v_cost_code_progress rows (budget qty / hours, qty and labor hours to date)
 *   jtd:      costByCode() of every cost line on those jobs (office only; empty for others)
 *   jtdHours: Map 'job|code' -> labor hours to date
 *   jtdEquip: Map 'job|code' -> { qty, equipmentHours } to date (only when opts.equip)
 * Rejected cards are left out, as in v_cost_code_progress.
 */
export async function loadJobToDate(jobs, { office = false, equip = false } = {}) {
  const [progress, costs, prod] = await Promise.all([
    inBatches(jobs, (part) => db.from('v_cost_code_progress').select('*').in('job_number', part).order('job_number').order('code')),
    office
      ? inBatches(jobs, (part) => db.from('v_cost_detail').select('job_number,cost_code,line_type,cost,hours,source_id,status')
        .in('job_number', part).neq('status', 'rejected').neq('line_type', 'quantity'))
      : [],
    equip
      ? inBatches(jobs, (part) => db.from('v_production').select('job_number,code,quantity,equipment_hours,status').in('job_number', part).neq('status', 'rejected'))
      : [],
  ]);
  const jtdHours = new Map(progress.map((p) => [`${p.job_number}|${p.code}`, Number(p.hours_to_date) || 0]));
  const jtdEquip = new Map();
  for (const r of prod) {
    const k = `${r.job_number}|${r.code}`;
    const x = jtdEquip.get(k) || { qty: 0, equipmentHours: 0 };
    x.qty += Number(r.quantity) || 0;
    x.equipmentHours += Number(r.equipment_hours) || 0;
    jtdEquip.set(k, x);
  }
  return { progress, costs, jtd: costByCode(costs), jtdHours, jtdEquip };
}

// Cost lines in the report's period (office only): common() filters already applied by the caller.
export const costLines = (q) => q.select('card_id,card_cost_code_id,job_number,cost_code,line_type,cost,hours,source_id,status,work_date,foreman_name');

/*
 * Foreman Code for each card (C4, C7, C8): the card's foreman email -> app_user.employee_id ->
 * employee.employee_no. Blank when the foreman has no employee record.
 */
export async function loadForemanCodes(cardIds) {
  const cards = await inBatches(cardIds, (part) => db.from('time_card').select('id,foreman_email').in('id', part));
  const emails = [...new Set(cards.map((c) => String(c.foreman_email || '').toLowerCase()).filter(Boolean))];
  if (!emails.length) return new Map();
  const users = await inBatches(emails, (part) => db.from('app_user').select('email,employee_id').in('email', part));
  const empIds = [...new Set(users.map((u) => u.employee_id).filter(Boolean))];
  const emps = empIds.length ? await inBatches(empIds, (part) => db.from('employee').select('id,employee_no').in('id', part)) : [];
  const noOf = new Map(emps.map((e) => [e.id, e.employee_no]));
  const codeOf = new Map(users.map((u) => [String(u.email).toLowerCase(), noOf.get(u.employee_id) || '']));
  return new Map(cards.map((c) => [c.id, codeOf.get(String(c.foreman_email || '').toLowerCase()) || '']));
}

// Every audit_log row for these cards (FB-F), oldest first. cols: the columns to read.
export function loadCardAudit(cardIds, cols = 'id,card_id,at,actor,table_name,row_id,action,before,after') {
  return inBatches(cardIds, (part) => db.from('audit_log').select(cols).in('card_id', part).order('at'));
}

/*
 * Setup Tags (C7, C8): the names of the tags on each cost code (cost_code_tag) and on each job
 * (job_tag). Returns { byCode: Map cost_code_id -> [names], byJob: Map job_number -> [names], tags }.
 */
export async function loadSetupTags(costCodeIds, jobNumbers) {
  const { data: tags, error } = await db.from('tag').select('id,name,applies_to').order('name');
  if (error) throw error;
  const name = new Map((tags || []).map((t) => [t.id, t.name]));
  const [codeTags, jobTags] = await Promise.all([
    inBatches(costCodeIds, (part) => db.from('cost_code_tag').select('cost_code_id,tag_id').in('cost_code_id', part)),
    inBatches(jobNumbers, (part) => db.from('job_tag').select('job_number,tag_id').in('job_number', part)),
  ]);
  const add = (m, k, id) => { if (!name.has(id)) return; const l = m.get(k) || []; if (!l.includes(name.get(id))) l.push(name.get(id)); m.set(k, l); };
  const byCode = new Map();
  const byJob = new Map();
  for (const r of codeTags) add(byCode, r.cost_code_id, r.tag_id);
  for (const r of jobTags) add(byJob, r.job_number, r.tag_id);
  return { byCode, byJob, tags: tags || [] };
}
