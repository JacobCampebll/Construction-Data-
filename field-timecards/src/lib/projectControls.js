// Project Controls in the Field App (E1–E5). Issues, RFIs and Dig Permits have no tables of
// their own (FB-PC): the office creates three safety_form_template rows once, and each item is a
// safety_form row with that template, the job number and answers._pc = 'issue' | 'rfi' | 'dig_permit'.
// Potential Change Orders read change_order (FB-PCO); Submittals are job documents (FB-SUBMITTAL).

export const PC_PREFIX = 'Project Controls · ';

export const PC_SECTIONS = [
  { key: 'issues', label: 'Issues', one: 'Issue', icon: 'flag', kind: 'issue' },
  { key: 'pcos', label: 'Potential Change Orders', one: 'Change Order', icon: 'dollar', kind: null },
  { key: 'rfis', label: 'RFIs', one: 'RFI', icon: 'help', kind: 'rfi' },
  { key: 'submittals', label: 'Submittals', one: 'Submittal', icon: 'file', kind: null },
  { key: 'dig-permits', label: 'Dig Permits', one: 'Dig Permit', icon: 'mappin', kind: 'dig_permit' },
];
export const pcSection = (key) => PC_SECTIONS.find((s) => s.key === key) || PC_SECTIONS[0];

const f = (key, label, type = 'text', extra = {}) => ({ key, label, type, ...extra });

// The three templates "Set up Project Controls" inserts (kind 'other').
export const PC_TEMPLATE_DEFS = {
  issue: {
    name: `${PC_PREFIX}Issue`,
    fields: [
      f('title', 'Title', 'text', { required: true }), f('description', 'Description'),
      f('priority', 'Priority', 'choice', { options: ['Low', 'Normal', 'High'] }), f('assigned_to', 'Assigned to'),
      f('due_date', 'Due date', 'date'), f('status', 'Status', 'choice', { options: ['Open', 'In Progress', 'Closed'] }),
    ],
  },
  rfi: {
    name: `${PC_PREFIX}RFI`,
    fields: [
      f('number', 'Number'), f('subject', 'Subject', 'text', { required: true }), f('question', 'Question', 'text', { required: true }),
      f('to', 'To'), f('due_date', 'Due date', 'date'), f('answer', 'Answer'),
      f('status', 'Status', 'choice', { options: ['Open', 'Answered', 'Closed'] }),
    ],
  },
  dig_permit: {
    name: `${PC_PREFIX}Dig Permit`,
    fields: [
      f('ticket_no', 'Ticket no.', 'text', { required: true }), f('locate_company', 'Utility locate company'),
      f('called_on', 'Called on', 'date'), f('valid_from', 'Valid from', 'date'), f('expires_on', 'Expires on', 'date'),
      f('locations', 'Locations'), f('status', 'Status', 'choice', { options: ['Requested', 'Clear', 'Expired'] }),
    ],
  },
};

// Which item statuses count as closed, per kind (for the Open / Closed chips).
const CLOSED = { issue: ['Closed'], rfi: ['Closed', 'Answered'], dig_permit: ['Expired'] };
const FIRST = { issue: 'Open', rfi: 'Open', dig_permit: 'Requested' };

export const isPcTemplate = (t) => String(t?.name || '').startsWith(PC_PREFIX);

// { issue: template, rfi: template, dig_permit: template } from the active template rows (newest version).
export function pcTemplates(templates = []) {
  const out = {};
  for (const [kind, def] of Object.entries(PC_TEMPLATE_DEFS)) {
    const t = templates.filter((x) => x.name === def.name && x.active !== false).sort((a, b) => (b.version || 1) - (a.version || 1))[0];
    if (t) out[kind] = t;
  }
  return out;
}
export const pcReady = (tpl = {}) => Object.keys(PC_TEMPLATE_DEFS).every((k) => tpl[k]);
// Template rows for the kinds still missing.
export const pcTemplateRows = (tpl = {}) => Object.entries(PC_TEMPLATE_DEFS)
  .filter(([k]) => !tpl[k]).map(([, d]) => ({ kind: 'other', name: d.name, version: 1, fields: d.fields, active: true }));

// One kind's items for a job, newest first.
export function pcItems(forms = [], kind, job) {
  return forms.filter((r) => r.answers?._pc === kind && (!job || r.job_number === job))
    .sort((a, b) => String(b.created_at || b.work_date || '').localeCompare(String(a.created_at || a.work_date || '')));
}

export const pcStatus = (item) => String(item?.answers?.status || FIRST[item?.answers?._pc] || 'Open');
export const pcClosed = (item) => (CLOSED[item?.answers?._pc] || ['Closed']).includes(pcStatus(item));

// List row text: title, number, due date and assignee per kind.
export function pcRow(item) {
  const a = item?.answers || {};
  if (a._pc === 'rfi') return { title: a.subject || 'RFI', number: a.number || '', due: a.due_date || '', who: a.to || '' };
  if (a._pc === 'dig_permit') return { title: a.locations || a.locate_company || 'Dig permit', number: a.ticket_no || '', due: a.expires_on || '', who: a.locate_company || '' };
  return { title: a.title || 'Issue', number: a.priority || '', due: a.due_date || '', who: a.assigned_to || '' };
}

// The safety_form row a new item becomes.
export function pcNewRow(kind, template, job, answers = {}, { date, email } = {}) {
  return {
    template_id: template.id, kind: template.kind || 'other', job_number: job, work_date: date,
    answers: { ...answers, status: answers.status || FIRST[kind], _pc: kind },
    status: 'submitted', submitted_at: new Date().toISOString(), ...(email ? { submitted_by: email } : {}),
  };
}

// Required fields still empty, by label.
export const pcMissing = (template, answers = {}) => (template?.fields || [])
  .filter((x) => x.required && !String(answers[x.key] ?? '').trim()).map((x) => x.label);

// Search over every text the row shows (title, number, answers) and the Open / All / Closed chip.
export function pcFilter(rows = [], { q = '', chip = 'open', text = (r) => JSON.stringify(r.answers || r), closed = pcClosed } = {}) {
  const s = q.trim().toLowerCase();
  return rows.filter((r) => (chip === 'all' || (chip === 'closed' ? closed(r) : !closed(r))) && (!s || text(r).toLowerCase().includes(s)));
}
