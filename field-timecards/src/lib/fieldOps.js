// Rules for the field-operations screens: approval stages and ground conditions on the card,
// safety forms, repair requests, truck orders, alerts, phase groups and rate sets.
// Pure functions so they can be tested; the database enforces who may do what.

// ---------------------------------------------------------------------------
// Card: approval stages and ground conditions
// ---------------------------------------------------------------------------
export const APPROVAL_STAGES = [
  { key: 'super', cap: 'superintendent', label: 'Superintendent', by: 'super_approved_by', at: 'super_approved_at', verb: 'Superintendent approve' },
  { key: 'pm', cap: 'pm', label: 'PM', by: 'pm_approved_by', at: 'pm_approved_at', verb: 'PM approve' },
  { key: 'accounting', cap: 'accounting', label: 'Accounting', by: 'accounting_reviewed_by', at: 'accounting_reviewed_at', verb: 'Accounting reviewed' },
];

// What each stage shows and whether this user can set or clear it. Stages apply to
// submitted or approved cards; the database refuses anyone without the capability
// (or admin), and only office users can update a submitted card at all.
export function stageView(card, { caps = [], isAdmin = false, isOffice = false } = {}) {
  const open = card && ['submitted', 'approved'].includes(card.status);
  return APPROVAL_STAGES.map((s) => {
    const done = !!card?.[s.by];
    const allowed = isOffice && (isAdmin || caps.includes(s.cap));
    return { ...s, done, who: card?.[s.by] || null, when: card?.[s.at] || null, canSet: open && allowed && !done, canClear: open && allowed && done };
  });
}

export const GROUND_CONDITIONS = ['Dry', 'Damp', 'Wet', 'Muddy', 'Frozen', 'Snow / ice', 'Saturated (rained out)'];

// Submit needs ground conditions once the column exists on the card.
export const needsGround = (card) => !!card && 'ground_conditions' in card && !String(card.ground_conditions || '').trim();

// ---------------------------------------------------------------------------
// Safety forms (templates are a list of fields; answers are keyed by field key)
// ---------------------------------------------------------------------------
export const FORM_KINDS = [
  ['jsa', 'Job safety analysis (JSA)'],
  ['traffic_control', 'Traffic control'],
  ['safety', 'Safety inspection'],
  ['erosion', 'Erosion control'],
  ['grading', 'Grading'],
  ['pipe', 'Pipe'],
  ['grading_pipe', 'Grading and pipe'],
  ['other', 'Other'],
];
export const FIELD_TYPES = [
  ['yesno', 'Yes / No / N/A'],
  ['check', 'Checkbox'],
  ['text', 'Short text'],
  ['textarea', 'Long text'],
  ['number', 'Number'],
];

export const fieldKey = (label, taken = []) => {
  const base = String(label || 'field').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/(^_|_$)/g, '').slice(0, 40) || 'field';
  let k = base; let i = 2;
  while (taken.includes(k)) k = `${base}_${i++}`;
  return k;
};

export function validateTemplate(t) {
  const errs = [];
  if (!String(t.name || '').trim()) errs.push('Name the form.');
  const fields = t.fields || [];
  if (!fields.length) errs.push('Add at least one question.');
  if (fields.some((f) => !String(f.label || '').trim())) errs.push('Every question needs text.');
  const keys = fields.map((f) => f.key);
  if (new Set(keys).size !== keys.length) errs.push('Two questions have the same key.');
  return errs;
}

// Keys that start with "_" are reserved for the screen's own notes on a form (follow-ups),
// never questions.
export const isReservedKey = (k) => String(k || '').startsWith('_');
const questions = (fields) => (fields || []).filter((f) => !isReservedKey(f.key));

// Required questions left blank.
export function missingAnswers(fields, answers = {}) {
  return questions(fields).filter((f) => f.required).filter((f) => {
    const v = answers[f.key];
    if (f.type === 'check') return v !== true;
    return v == null || String(v).trim() === '';
  }).map((f) => f.label);
}

// "No" answers on yes/no questions: the items that need attention.
export const flaggedAnswers = (fields, answers = {}) => questions(fields).filter((f) => f.type === 'yesno' && answers[f.key] === 'no').map((f) => f.label);

// ---------------------------------------------------------------------------
// Repair requests and truck orders
// ---------------------------------------------------------------------------
export const REPAIR_PRIORITY = [['down', 'Down (not running)'], ['high', 'High'], ['normal', 'Normal'], ['low', 'Low']];
export const REPAIR_STATUS = { open: 'Open', acknowledged: 'Acknowledged', in_progress: 'In progress', done: 'Done', cancelled: 'Cancelled' };
export const TRUCK_STATUS = { requested: 'Requested', confirmed: 'Confirmed', filled: 'Filled', cancelled: 'Cancelled' };

// Next statuses the screen offers. Shop/office move a repair along; the reporter can
// only cancel while it is open (matches the RLS policy).
export function repairNext(r, { isShop = false, mine = false } = {}) {
  if (isShop) {
    return {
      open: [['acknowledged', 'Acknowledge'], ['in_progress', 'Start'], ['done', 'Done'], ['cancelled', 'Cancel']],
      acknowledged: [['in_progress', 'Start'], ['done', 'Done'], ['cancelled', 'Cancel']],
      in_progress: [['done', 'Done'], ['open', 'Reopen']],
      done: [['open', 'Reopen']],
      cancelled: [['open', 'Reopen']],
    }[r.status] || [];
  }
  return mine && r.status === 'open' ? [['cancelled', 'Cancel']] : [];
}

export function truckNext(t, { isOffice = false, mine = false } = {}) {
  if (isOffice) {
    return {
      requested: [['confirmed', 'Confirm'], ['cancelled', 'Cancel']],
      confirmed: [['filled', 'Filled'], ['requested', 'Back to requested'], ['cancelled', 'Cancel']],
      filled: [['confirmed', 'Reopen']],
      cancelled: [['requested', 'Reopen']],
    }[t.status] || [];
  }
  return mine && t.status === 'requested' ? [['cancelled', 'Cancel']] : [];
}

// Shared by the desktop Requests page and the Field App screens so both write the same rows.
const blankText = (v) => (String(v ?? '').trim() || null);
export const REPAIR_CLOSED = ['done', 'cancelled'];
export const TRUCK_OPEN = ['requested', 'confirmed'];

// Repair form -> equipment_repair_request columns (insert, or the reporter's edit while open).
export function validateRepair(f) {
  if (!f.equipment_id && !String(f.equipment_no || '').trim()) return 'Pick the unit or type its number.';
  if (!String(f.problem || '').trim()) return 'Describe the problem.';
  return '';
}
export function repairRow(f, { fleet = [], jobNumber = null } = {}) {
  const eq = fleet.find((x) => x.id === f.equipment_id);
  return {
    equipment_id: f.equipment_id || null, equipment_no: eq?.equipment_no || blankText(f.equipment_no),
    priority: f.priority || 'normal', problem: String(f.problem || '').trim(), job_number: jobNumber || null,
  };
}
// Status change: closing stamps who and when; reopening clears them. notes: shop notes, if edited.
export function repairMovePatch(status, email, notes) {
  const closing = REPAIR_CLOSED.includes(status);
  const patch = { status, closed_at: closing ? new Date().toISOString() : null, closed_by: closing ? email : null };
  if (notes != null) patch.shop_notes = blankText(notes);
  return patch;
}

// Truck order form -> truck_order columns. Returns { error } or { row }.
export function truckRow(f, jobNumber) {
  if (!jobNumber) return { error: 'Pick the job.' };
  if (!f.order_date) return { error: 'Pick the date.' };
  const n = (v) => (v === '' || v == null ? null : Number(v));
  const tons = n(f.tons); const trucks = n(f.truck_count);
  if ((tons != null && (Number.isNaN(tons) || tons < 0)) || (trucks != null && (!Number.isInteger(trucks) || trucks < 0))) return { error: 'Tons and trucks must be 0 or more (trucks a whole number).' };
  if (tons == null && trucks == null) return { error: 'Enter tons, trucks or both.' };
  return {
    row: {
      job_number: jobNumber, order_date: f.order_date,
      needed_at: f.time ? new Date(`${f.order_date}T${f.time}`).toISOString() : null,
      phase_code: blankText(f.phase_code), plant_site: blankText(f.plant_site), mix_code: blankText(f.mix_code),
      tons, truck_count: trucks, hauler: blankText(f.hauler), notes: blankText(f.notes),
    },
  };
}
export const truckMovePatch = (status, email) => ({ status, ...(status === 'confirmed' ? { confirmed_by: email } : {}) });

// Who may change the fields of a request (the RLS policies): shop / office always; the
// reporter while it is still open (repair) or requested (truck).
const same = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();
export const canEditRepair = (r, { isShop = false, email = '' } = {}) => !r || isShop || (same(r.reported_by, email) && r.status === 'open');
export const canEditTruck = (t, { isOffice = false, email = '' } = {}) => !t || isOffice || (same(t.requested_by, email) && t.status === 'requested');

// "HH:MM" local time of a needed_at timestamp, for the time input.
export function localTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const rank = { down: 0, high: 1, normal: 2, low: 3 };
export const sortRepairs = (rows) => [...(rows || [])].sort((a, b) => {
  const closed = (r) => (['done', 'cancelled'].includes(r.status) ? 1 : 0);
  return closed(a) - closed(b) || (rank[a.priority] ?? 9) - (rank[b.priority] ?? 9) || String(b.reported_at).localeCompare(String(a.reported_at));
});

// ---------------------------------------------------------------------------
// Alerts
// ---------------------------------------------------------------------------
export const ALERT_KINDS = [
  ['crew_makeup', 'Crew makeup vs. budget'],
  ['equipment_breakdown', 'Equipment down'],
  ['job_note', 'High-risk job note on a worked job'],
  ['tag', 'Transaction tag used'],
  ['custom', 'Custom (recorded only)'],
];
export const CHECKED_KINDS = ['crew_makeup', 'equipment_breakdown', 'job_note'];

const rulesFor = (rules, kind, job) => rules.filter((r) => r.active !== false && r.kind === kind && (!r.job_number || r.job_number === job));

// Cards whose crew (count by pay class) is short of the job's budgeted crew by more
// than the rule's tolerance (condition.tolerance, default 0).
export function crewMakeupEvents(rules, cards, cardEmployees, budget, payClasses = []) {
  const pcName = (id) => payClasses.find((p) => p.id === id)?.code || 'class';
  const out = [];
  for (const card of cards) {
    const rs = rulesFor(rules, 'crew_makeup', card.job_number);
    if (!rs.length) continue;
    const need = (budget || []).filter((b) => b.job_number === card.job_number && b.pay_class_id && !b.cost_code);
    if (!need.length) continue;
    const have = {};
    for (const e of cardEmployees) if (e.card_id === card.id && e.pay_class_id) have[e.pay_class_id] = (have[e.pay_class_id] || 0) + 1;
    for (const r of rs) {
      const tol = Number(r.condition?.tolerance ?? 0);
      const short = need.map((b) => ({ id: b.pay_class_id, budget: Number(b.head_count), actual: have[b.pay_class_id] || 0 }))
        .filter((x) => x.budget - x.actual > tol);
      if (short.length) {
        out.push({
          rule_id: r.id, kind: 'crew_makeup', job_number: card.job_number, card_id: card.id,
          message: `${card.job_number} ${card.work_date} (${card.foreman_name || 'crew'}): short ${short.map((x) => `${pcName(x.id)} ${x.actual}/${x.budget}`).join(', ')}`,
          payload: { short },
        });
      }
    }
  }
  return out;
}

// Units reported down and not yet fixed.
export function equipmentDownEvents(rules, repairs) {
  const rs = rules.filter((r) => r.active !== false && r.kind === 'equipment_breakdown');
  if (!rs.length) return [];
  return (repairs || []).filter((x) => x.priority === 'down' && !['done', 'cancelled'].includes(x.status))
    .flatMap((x) => rs.filter((r) => !r.job_number || r.job_number === x.job_number).map((r) => ({
      rule_id: r.id, kind: 'equipment_breakdown', job_number: x.job_number || null, equipment_id: x.equipment_id || null,
      message: `Unit ${x.equipment_no || x.equipment_id} is down${x.job_number ? ` on ${x.job_number}` : ''}: ${x.problem}`,
      payload: { repair_request_id: x.id },
    })));
}

// Jobs worked that day that carry an active danger note.
export function jobNoteEvents(rules, cards, notes, date) {
  const out = [];
  const jobs = [...new Set(cards.map((c) => c.job_number))];
  for (const job of jobs) {
    const rs = rulesFor(rules, 'job_note', job);
    if (!rs.length) continue;
    const hits = (notes || []).filter((n) => n.job_number === job && n.active !== false && n.severity === 'danger'
      && (!n.starts_on || n.starts_on <= date) && (!n.ends_on || n.ends_on >= date));
    for (const r of rs) for (const n of hits) {
      out.push({ rule_id: r.id, kind: 'job_note', job_number: job, message: `${job} worked ${date}: ${n.title}`, payload: { job_note_id: n.id, date } });
    }
  }
  return out;
}

// Skip events already recorded (same rule, kind and message).
export const newEvents = (found, existing) => found.filter((e) => !(existing || []).some((x) => x.rule_id === e.rule_id && x.kind === e.kind && x.message === e.message));

// ---------------------------------------------------------------------------
// Phase groups: code patterns with * as a wildcard
// ---------------------------------------------------------------------------
export function matchPattern(code, pattern) {
  const p = String(pattern || '').trim();
  if (!p) return false;
  const re = new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`, 'i');
  return re.test(String(code || ''));
}

// code -> [group names] for one job: groups for that job plus company-wide groups.
export function phaseGroupsByCode(codes, groups, groupCodes, job) {
  const usable = (groups || []).filter((g) => !g.job_number || g.job_number === job)
    .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || String(a.name).localeCompare(String(b.name)));
  const out = {};
  for (const code of codes) {
    for (const g of usable) {
      const pats = (groupCodes || []).filter((c) => c.group_id === g.id).map((c) => c.code_pattern);
      if (pats.some((p) => matchPattern(code, p))) (out[code] ||= []).push(g.name);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Rate sets
// ---------------------------------------------------------------------------
// The rate in effect on a date: the latest effective_from on or before it.
export function rateOn(rates, date) {
  return [...(rates || [])].filter((r) => !r.effective_from || r.effective_from <= date)
    .sort((a, b) => String(b.effective_from || '').localeCompare(String(a.effective_from || '')))[0] || null;
}

export function validateRate(f) {
  const errs = [];
  if (f.kind === 'pay_class' && !f.pay_class_id) errs.push('Pick a pay class.');
  if (f.kind === 'equipment' && !f.equipment_id) errs.push('Pick a unit.');
  for (const [k, l] of [['rate', 'Rate'], ['ot_rate', 'OT rate'], ['fringe', 'Fringe']]) {
    if (f[k] === '' || f[k] == null) { if (k === 'rate') errs.push('Enter a rate.'); continue; }
    const n = Number(f[k]);
    if (Number.isNaN(n) || n < 0) errs.push(`${l} must be 0 or more.`);
  }
  return errs;
}
