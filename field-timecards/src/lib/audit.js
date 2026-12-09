// Shared wording for the change log (card History tab and the Activity page).
const SKIP = new Set(['updated_at', 'created_at', 'id', 'card_id']);

export const TABLE_LABEL = {
  time_card: 'Card', card_cost_code: 'Cost code', card_employee: 'Employee', card_equipment: 'Equipment',
  card_hours: 'Hours', card_material: 'Material', card_sub: 'Subcontractor', card_photo: 'Photo', card_signoff: 'Sign-off',
  app_user: 'User', employee: 'Employee list', equipment: 'Equipment list', pay_class: 'Pay class', vendor: 'Vendor',
  material: 'Material list', cost_code: 'Cost code list', hour_code: 'Hour code', setting: 'Setting',
  signoff_question: 'Sign-off question', payroll_batch: 'Payroll batch', tag: 'Tag', cost_code_tag: 'Cost code tag', job_tag: 'Job tag',
};

const ACTION_LABEL = { insert: 'added', update: 'changed', delete: 'removed' };

const show = (v) => (v == null ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

export function describe(r) {
  const what = TABLE_LABEL[r.table_name] || r.table_name;
  if (r.table_name === 'time_card' && r.action === 'update' && r.before?.status !== r.after?.status) {
    return `Card ${show(r.before?.status).replace(/_/g, ' ')} → ${show(r.after?.status).replace(/_/g, ' ')}`;
  }
  return `${what} ${ACTION_LABEL[r.action] || r.action}`;
}

export function changes(r) {
  if (r.action === 'update') {
    return Object.keys(r.after || {})
      .filter((k) => !SKIP.has(k) && JSON.stringify(r.after[k]) !== JSON.stringify(r.before?.[k]))
      .map((k) => `${k}: ${show(r.before?.[k])} → ${show(r.after[k])}`);
  }
  const row = r.after || r.before || {};
  const keys = ['status', 'code', 'hours', 'item', 'sub_name', 'quantity', 'answer', 'name', 'email', 'role', 'job_number', 'work_date', 'reject_reason']
    .filter((k) => row[k] != null && row[k] !== '');
  return keys.map((k) => `${k}: ${show(row[k])}`);
}
