/*
 * Time Card Warnings (Preferences › Time Card Warnings, FB-WARN). Templates live in setting
 * timecard_warning_templates; a job picks one in field.job_setup.warning_template, else the
 * default template applies. evaluateWarnings runs in the browser when a card is submitted.
 */
export const WARN_KEY = 'timecard_warning_templates';
export const LEVELS = [['ignore', 'Ignore'], ['warn', 'Warn']];
export const WEEKDAYS = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']];
export const SCHEDULED_KINDS = [['all', 'All'], ['meetings', 'meetings'], ['inspections', 'inspections']];

export const SAFETY_RULES = ['safety_meeting', 'jha', 'scheduled', 'equip_inspection'];
export const CARD_RULES = ['diary', 'missing_qty', 'over_100', 'no_notes', 'tags_none', 'tags_any', 'emp_min_hours', 'equip_min_hours'];

export function defaultRules() {
  return {
    safety_meeting: { level: 'ignore', days: ['all'] },
    jha: { level: 'ignore', days: ['all'] },
    scheduled: { level: 'ignore', kind: 'all' },
    equip_inspection: { level: 'ignore' },
    diary: { level: 'warn' },
    missing_qty: { level: 'warn' },
    over_100: { level: 'ignore' },
    no_notes: { level: 'ignore' },
    tags_none: { level: 'ignore', tags: [] },
    tags_any: { level: 'ignore', tags: [] },
    emp_min_hours: { level: 'ignore', hours: '' },
    equip_min_hours: { level: 'ignore', hours: '' },
  };
}

export const seedTemplate = () => ({ id: 'wt-001', name: 'Warning Template 001', is_default: true, rules: defaultRules() });

// Saved templates with every rule filled in; one default template at least.
export function normalizeTemplates(v) {
  const list = Array.isArray(v) && v.length ? v : [seedTemplate()];
  const out = list.map((t, i) => {
    const base = defaultRules();
    const rules = Object.fromEntries(Object.entries(base).map(([k, d]) => [k, { ...d, ...((t?.rules || {})[k] || {}) }]));
    return { id: t?.id || `wt-${i + 1}`, name: t?.name || `Warning Template ${String(i + 1).padStart(3, '0')}`, is_default: Boolean(t?.is_default), rules };
  });
  if (!out.some((t) => t.is_default)) out[0].is_default = true;
  return out;
}

export function templateForJob(templates, jobSetup, job) {
  const list = normalizeTemplates(templates);
  const want = jobSetup && typeof jobSetup === 'object' ? jobSetup[job]?.warning_template : null;
  return list.find((t) => want && (t.id === want || t.name === want)) || list.find((t) => t.is_default) || list[0];
}

const DOW = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
export function dayMatches(days, workDate) {
  if (!Array.isArray(days) || !days.length || days.includes('all')) return true;
  const d = new Date(`${String(workDate).slice(0, 10)}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && days.includes(DOW[d.getUTCDay()]);
}

const sum = (rows) => rows.reduce((s, h) => s + Number(h.hours || 0), 0);
const noteText = (c) => [c.internal_note, c.inspector_note].filter(Boolean).join(' ').toLowerCase();

/*
 * card: time_card row. template: one normalized template.
 * context: { cols, emps, eqs, hours } as loadCard returns them, plus
 *   progress { [code]: { pct_complete } }, safetyMeeting / jha (true when submitted for the job
 *   and date), scheduled { meetings, inspections } (outstanding counts), inspected (Set of
 *   equipment ids with an inspection that day). A missing piece of context never fires a rule.
 * Returns [{ key, message }] for rules set to Warn that apply.
 */
export function evaluateWarnings(card, template, context = {}) {
  if (!card || !template) return [];
  const r = normalizeTemplates([template])[0].rules;
  const warn = (k) => r[k]?.level === 'warn';
  const out = [];
  const push = (key, message) => out.push({ key, message });
  const cols = context.cols || [];
  const hours = context.hours || [];
  const jobCols = cols.filter((c) => !c.hour_code_id);
  const hoursOn = (colId) => sum(hours.filter((h) => h.card_cost_code_id === colId));

  if (warn('safety_meeting') && dayMatches(r.safety_meeting.days, card.work_date) && context.safetyMeeting === false) push('safety_meeting', 'Safety Meeting not submitted');
  if (warn('jha') && dayMatches(r.jha.days, card.work_date) && context.jha === false) push('jha', 'JHA not submitted');
  if (warn('scheduled') && context.scheduled) {
    const k = r.scheduled.kind || 'all';
    const n = (k === 'all' || k === 'meetings' ? Number(context.scheduled.meetings || 0) : 0) + (k === 'all' || k === 'inspections' ? Number(context.scheduled.inspections || 0) : 0);
    if (n > 0) push('scheduled', `The user has not completed ${n} scheduled ${k === 'all' ? 'item' : k.replace(/s$/, '')}${n === 1 ? '' : 's'}`);
  }
  if (warn('equip_inspection') && context.inspected instanceof Set) {
    const missing = (context.eqs || []).filter((q) => sum(hours.filter((h) => h.card_equipment_id === q.id)) > 0 && !context.inspected.has(q.equipment_id || q.equipment?.id));
    if (missing.length) push('equip_inspection', `Equipment hours recorded without an inspection: ${missing.map((q) => q.equipment?.equipment_no || q.equipment_id).join(', ')}`);
  }
  if (warn('diary') && !String(card.diary ?? '').trim()) push('diary', 'Diary not sent');
  if (warn('missing_qty')) {
    const miss = jobCols.filter((c) => hoursOn(c.id) > 0 && (c.quantity == null || Number(c.quantity) === 0));
    if (miss.length) push('missing_qty', `Cost code missing production quantities: ${miss.map((c) => c.code).join(', ')}`);
  }
  if (warn('over_100') && context.progress) {
    const over = jobCols.filter((c) => Number(context.progress[c.code]?.pct_complete) > 100);
    if (over.length) push('over_100', `Cost code more than 100% complete: ${over.map((c) => c.code).join(', ')}`);
  }
  if (warn('no_notes')) {
    const none = jobCols.filter((c) => !noteText(c).trim());
    if (none.length) push('no_notes', `Cost code has no notes: ${none.map((c) => c.code).join(', ')}`);
  }
  const tagHit = (c, tags) => tags.some((t) => noteText(c).includes(String(t).toLowerCase()));
  if (warn('tags_none') && r.tags_none.tags?.length) {
    const bad = jobCols.filter((c) => !tagHit(c, r.tags_none.tags));
    if (bad.length) push('tags_none', `None of the selected tags are used on a cost code note: ${bad.map((c) => c.code).join(', ')}`);
  }
  if (warn('tags_any') && r.tags_any.tags?.length) {
    const hit = jobCols.filter((c) => tagHit(c, r.tags_any.tags));
    if (hit.length) push('tags_any', `A selected tag is used on a cost code note: ${hit.map((c) => c.code).join(', ')}`);
  }
  const min = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));
  if (warn('emp_min_hours') && min(r.emp_min_hours.hours) != null) {
    const low = (context.emps || []).filter((e) => sum(hours.filter((h) => h.card_employee_id === e.id)) < min(r.emp_min_hours.hours));
    if (low.length) push('emp_min_hours', `Employee has less than ${min(r.emp_min_hours.hours)} hours recorded: ${low.map((e) => (e.employee ? `${e.employee.last_name}, ${e.employee.first_name}` : e.employee_id)).join('; ')}`);
  }
  if (warn('equip_min_hours') && min(r.equip_min_hours.hours) != null) {
    const low = (context.eqs || []).filter((q) => sum(hours.filter((h) => h.card_equipment_id === q.id)) < min(r.equip_min_hours.hours));
    if (low.length) push('equip_min_hours', `Equipment has less than ${min(r.equip_min_hours.hours)} hours recorded: ${low.map((q) => q.equipment?.equipment_no || q.equipment_id).join(', ')}`);
  }
  return out;
}
