// Shared wording for the change log (card History tab and the Activity page).
const SKIP = new Set(['updated_at', 'created_at', 'id', 'card_id']);

export const TABLE_LABEL = {
  time_card: 'Card', card_cost_code: 'Cost code', card_employee: 'Employee', card_equipment: 'Equipment',
  card_hours: 'Hours', card_material: 'Material', card_sub: 'Subcontractor', card_photo: 'Photo', card_signoff: 'Sign-off',
  app_user: 'User', employee: 'Employee list', equipment: 'Equipment list', pay_class: 'Pay class', vendor: 'Vendor',
  material: 'Material list', cost_code: 'Cost code list', hour_code: 'Hour code', setting: 'Setting',
  signoff_question: 'Sign-off question', payroll_batch: 'Payroll batch', tag: 'Tag', cost_code_tag: 'Cost code tag', job_tag: 'Job tag',
  tm_labor_rate: 'T&M labor rate', tm_equipment_rate: 'T&M equipment rate', tm_ticket: 'T&M ticket', crew_job_link: 'Crew job link',
  change_order: 'Change order', job_note: 'Job note', job_location: 'Job location', budget_crew: 'Budget crew',
  app_user_capability: 'User capability', safety_form: 'Safety form', safety_form_template: 'Safety form template',
  safety_bonus_record: 'Safety bonus', equipment_repair_request: 'Repair request', truck_order: 'Truck order',
  alert_rule: 'Alert rule', alert_event: 'Alert', phase_group: 'Phase group', phase_group_code: 'Phase group code',
  rate_set: 'Rate set', rate_set_rate: 'Rate set rate', rate_set_job: 'Rate set job', employee_cert: 'Employee cert',
  diary_note: 'Diary note', file: 'File', vendor_contact: 'Vendor contact',
};

// "public.tm_labor_rate" -> "Tm labor rate": schema prefix dropped, underscores to spaces, first letter capital.
export function humanize(name) {
  const s = String(name ?? '').replace(/^[a-z_]+\./i, '').replace(/^v_/, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  return s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : '';
}

// The label people read for a table in the change log.
export function tableLabel(name) {
  const bare = String(name ?? '').replace(/^[a-z_]+\./i, '');
  return TABLE_LABEL[bare] || humanize(bare);
}

const ACTION_LABEL = { insert: 'added', update: 'changed', delete: 'removed' };

const show = (v) => (v == null ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

export function describe(r) {
  const what = tableLabel(r.table_name);
  if (r.table_name === 'time_card' && r.action === 'update' && r.before?.status !== r.after?.status) {
    return `Card ${show(r.before?.status).replace(/_/g, ' ')} → ${show(r.after?.status).replace(/_/g, ' ')}`;
  }
  return `${what} ${ACTION_LABEL[r.action] || r.action}`;
}

export function changes(r) {
  if (r.action === 'update') {
    return Object.keys(r.after || {})
      .filter((k) => !SKIP.has(k) && JSON.stringify(r.after[k]) !== JSON.stringify(r.before?.[k]))
      .map((k) => `${humanize(k)}: ${show(r.before?.[k])} → ${show(r.after[k])}`);
  }
  const row = r.after || r.before || {};
  const keys = ['status', 'code', 'hours', 'item', 'sub_name', 'quantity', 'answer', 'name', 'email', 'role', 'job_number', 'work_date', 'reject_reason']
    .filter((k) => row[k] != null && row[k] !== '');
  return keys.map((k) => `${humanize(k)}: ${show(row[k])}`);
}
