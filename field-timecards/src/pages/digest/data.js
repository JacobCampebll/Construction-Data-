import { db } from '../../lib/supabase.js';
import { callFn } from '../../lib/files.js';

// Secondary digest data is best effort: a refused or failed query reads as no rows,
// so the feed still shows what it has.
const soft = (q) => Promise.resolve(q).then((r) => (r?.error ? [] : r?.data || []), () => []);
const uniq = (xs) => [...new Set(xs.filter((x) => x != null && x !== ''))];
const lower = (s) => String(s || '').trim().toLowerCase();

/*
 * Everything the foreman entries need beyond the feed rows, for the cards shown:
 * full diary + workflow stamps (time_card), diary change history (audit_log), names and
 * contacts (app_user / employee), budgets (cost_code), costs (v_cost_detail, office only),
 * safety forms / meetings / pre-trips, card equipment and card photos.
 */
export async function loadDigestExtras({ cards = [], prod = [], from, to, isOffice }) {
  const ids = uniq(cards.map((c) => c.id));
  const jobs = uniq(cards.map((c) => c.job_number));
  if (!ids.length) return emptyExtras();
  const codeIds = uniq(prod.map((p) => p.cost_code_id));
  const [full, audit, users, budgets, costs, forms, meetings, cardEq, cardTrips, tags] = await Promise.all([
    soft(db.from('time_card').select('id,diary,foreman_email,submitted_at,submitted_by,approved_at,approved_by,rejected_at,rejected_by,sent_to_payroll_at,updated_at,created_at').in('id', ids)),
    soft(db.from('audit_log').select('row_id,actor,at,b:before->>diary,a:after->>diary').eq('table_name', 'time_card').in('row_id', ids).order('at', { ascending: false }).limit(2000)),
    soft(db.from('app_user').select('email,display_name,employee_id').limit(2000)),
    codeIds.length ? soft(db.from('cost_code').select('id,budget_qty,budget_hours').in('id', codeIds)) : [],
    isOffice ? soft(db.from('v_cost_detail').select('card_id,card_cost_code_id,line_type,cost').in('card_id', ids).limit(10000)) : [],
    jobs.length ? soft(db.from('safety_form').select('id,template_id,kind,job_number,card_id,work_date,answers,status,submitted_by,submitted_at,photo_paths')
      .in('job_number', jobs).gte('work_date', from).lte('work_date', to).neq('status', 'draft').limit(2000)) : [],
    jobs.length ? soft(db.from('safety_meeting').select('id,job_number,card_id,meeting_date,topic,leader,created_by')
      .in('job_number', jobs).gte('meeting_date', from).lte('meeting_date', to).limit(2000)) : [],
    soft(db.from('card_equipment').select('card_id,equipment_id,equipment(equipment_no,description)').in('card_id', ids).limit(5000)),
    soft(db.from('pre_trip_inspection').select('id,equipment_id,work_date,card_id,job_number,inspector,items').in('card_id', ids).limit(2000)),
    soft(db.from('tag').select('name,description').eq('active', true).limit(2000)),
  ]);
  const eqIds = uniq(cardEq.map((e) => e.equipment_id));
  const templateIds = uniq(forms.map((f) => f.template_id));
  const meetingIds = uniq(meetings.map((m) => m.id));
  const fullById = Object.fromEntries(full.map((c) => [c.id, c]));
  const emails = uniq(cards.map((c) => lower(fullById[c.id]?.foreman_email || c.foreman_email)));
  const empIds = uniq(users.filter((u) => emails.includes(lower(u.email))).map((u) => u.employee_id));
  const [templates, attendees, eqTrips, empsById, empsByEmail] = await Promise.all([
    templateIds.length ? soft(db.from('safety_form_template').select('id,name,fields').in('id', templateIds)) : [],
    meetingIds.length ? soft(db.from('safety_meeting_attendee').select('meeting_id,employee_id,signed_at').in('meeting_id', meetingIds)) : [],
    eqIds.length ? soft(db.from('pre_trip_inspection').select('id,equipment_id,work_date,card_id,job_number,inspector,items').in('equipment_id', eqIds).gte('work_date', from).lte('work_date', to).limit(5000)) : [],
    empIds.length ? soft(db.from('employee').select('id,employee_no,first_name,last_name,email,phone').in('id', empIds)) : [],
    emails.length ? soft(db.from('employee').select('id,employee_no,first_name,last_name,email,phone').in('email', emails)) : [],
  ]);
  // Card photos come through the photos function, only for cards that have any.
  const withPhotos = cards.filter((c) => Number(c.photo_count) > 0);
  const photoLists = await Promise.all(withPhotos.map((c) => callFn('photos', 'GET', `?card_id=${c.id}`).then((r) => [c.id, r?.photos || []], () => [c.id, []])));

  const names = Object.fromEntries(users.filter((u) => u.email).map((u) => [lower(u.email), u.display_name || '']));
  const empById = Object.fromEntries(empsById.map((e) => [e.id, e]));
  const contacts = {};
  for (const em of emails) {
    const u = users.find((x) => lower(x.email) === em);
    contacts[em] = (u?.employee_id && empById[u.employee_id]) || empsByEmail.find((e) => lower(e.email) === em) || null;
  }
  const trips = [...cardTrips];
  for (const t of eqTrips) if (!trips.some((x) => x.id === t.id)) trips.push(t);
  return {
    full: fullById, audit, names, contacts,
    budgets: Object.fromEntries(budgets.map((b) => [b.id, b])),
    costs, forms, templates: Object.fromEntries(templates.map((t) => [t.id, t])),
    meetings, attendees, cardEq, trips, photos: Object.fromEntries(photoLists),
    tags: Object.fromEntries(tags.filter((t) => t.name).map((t) => [lower(t.name), t.description || ''])),
  };
}

export function emptyExtras() {
  return { full: {}, audit: [], names: {}, contacts: {}, budgets: {}, costs: [], forms: [], templates: {}, meetings: [], attendees: [], cardEq: [], trips: [], photos: {}, tags: {} };
}
