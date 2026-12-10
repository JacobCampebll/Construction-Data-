// Pure helpers for the Time Cards workspace. No database calls here.
import { parse, addDays, today as todayFn } from './dates.js';
import { personName } from './people.js';

const DAY_LONG = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
const DAY_SHORT = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const MONTH_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH_SHORT = MONTH_LONG.map((m) => m.slice(0, 3));

// "SATURDAY, December 05"
export function cardTitleDate(d) {
  if (!d) return '';
  const x = parse(d);
  return `${DAY_LONG[x.getUTCDay()]}, ${MONTH_LONG[x.getUTCMonth()]} ${String(x.getUTCDate()).padStart(2, '0')}`;
}

// "SAT, Dec 5"
export function dateBarLabel(d) {
  const x = parse(d);
  return `${DAY_SHORT[x.getUTCDay()]}, ${MONTH_SHORT[x.getUTCMonth()]} ${x.getUTCDate()}`;
}

export const STATUS_LINE = {
  draft: 'Pending',
  submitted: 'Submitted',
  approved: 'Approved',
  rejected: 'Rejected',
  sent_to_payroll: 'Sent to Payroll',
};

// Which workflow steps a card has reached.
export function statusFlags(status) {
  return {
    submitted: ['submitted', 'approved', 'sent_to_payroll'].includes(status),
    approved: ['approved', 'sent_to_payroll'].includes(status),
    sent: status === 'sent_to_payroll',
    rejected: status === 'rejected',
  };
}

export const ALL_STATUSES = ['draft', 'submitted', 'approved', 'sent_to_payroll', 'rejected'];

/*
 * Status filter: tri-state Yes / No / Both for Submitted, Approved and Sent to
 * Payroll, plus an Include rejected switch. Returns the statuses to query.
 */
export function allowedStatuses({ submitted = 'both', approved = 'both', sent = 'both' } = {}, includeRejected = true) {
  return ALL_STATUSES.filter((s) => {
    if (s === 'rejected') return includeRejected;
    const f = statusFlags(s);
    const ok = (want, has) => want === 'both' || (want === 'yes' ? has : !has);
    return ok(submitted, f.submitted) && ok(approved, f.approved) && ok(sent, f.sent);
  });
}

// Group cards (already sorted) under their work date, newest first.
export function groupByDate(cards) {
  const out = [];
  for (const c of cards) {
    const last = out[out.length - 1];
    if (last && last.date === c.work_date) last.cards.push(c);
    else out.push({ date: c.work_date, label: dateBarLabel(c.work_date), cards: [c] });
  }
  return out;
}

/*
 * Grid rows: each employee, then the equipment that employee operates, then
 * any equipment with no operator on the crew under an "Unassigned Equipment" group.
 * defaultOperator: optional { equipment_id: employee_id } used when a row has no operator set.
 */
export function interleaveRows(emps = [], eqs = [], defaultOperator = {}) {
  const out = [];
  const used = new Set();
  const opOf = (q) => q.operator_employee_id || defaultOperator[q.equipment_id] || null;
  for (const e of emps) {
    out.push({ type: 'emp', key: `e:${e.id}`, row: e });
    for (const q of eqs) {
      if (!used.has(q.id) && opOf(q) && opOf(q) === e.employee_id) {
        out.push({ type: 'eq', key: `q:${q.id}`, row: q, linked: true });
        used.add(q.id);
      }
    }
  }
  const rest = eqs.filter((q) => !used.has(q.id));
  if (rest.length) {
    out.push({ type: 'group', key: 'unassigned', label: 'Unassigned Equipment' });
    for (const q of rest) out.push({ type: 'eq', key: `q:${q.id}`, row: q, linked: false });
  }
  return out;
}

// N / M badges for a cost code column: notes on it, materials or subs charged to it.
export function columnBadges(col, mats = [], subs = []) {
  const out = [];
  if ((col.internal_note && String(col.internal_note).trim()) || (col.inspector_note && String(col.inspector_note).trim())) out.push('N');
  if ([...mats, ...subs].some((m) => m.card_cost_code_id === col.id)) out.push('M');
  return out;
}

// "372.13 TON"
// Sign-off answers on a card: how many are "No" and how many are still missing.
// The Sign-off section opens by itself when either is above zero.
export function signoffFlags(emps = [], questions = [], signs = []) {
  const got = new Map(signs.map((s) => [`${s.card_employee_id}|${s.question_id}`, s.answer]));
  let no = 0;
  let missing = 0;
  for (const e of emps) {
    for (const q of questions) {
      const a = got.get(`${e.id}|${q.id}`);
      if (a === 'no') no += 1;
      else if (!a) missing += 1;
    }
  }
  return { no, missing };
}

export function signoffBadge({ no, missing }) {
  const parts = [];
  if (no) parts.push(`${no} No`);
  if (missing) parts.push(`${missing} missing`);
  return parts.join(' · ');
}

// Hours grid keyboard (P2-12): Enter / ↓ go to the same cost code on the next
// row, Shift+Enter / ↑ to the row above. Tab keeps the browser's left→right order.
// Returns the row step (-1, 1) or 0 when the key does not move.
export function gridStep(key, shiftKey = false) {
  if (key === 'Enter') return shiftKey ? -1 : 1;
  if (key === 'ArrowDown') return 1;
  if (key === 'ArrowUp') return -1;
  return 0;
}

export function quantityLabel(col) {
  if (col.quantity == null || col.quantity === '') return '';
  const n = Number(col.quantity).toLocaleString('en-US', { maximumFractionDigits: 3 });
  return `${n}${col.unit ? ` ${String(col.unit).toUpperCase()}` : ''}`;
}

/*
 * Workflow events on a card, newest first. Built from the card's own
 * submitted/approved/rejected/payroll fields.
 */
export function cardTimeline(card, names = {}) {
  if (!card) return [];
  const n = (w) => personName(w, names);
  const ev = [];
  if (card.sent_to_payroll_at) ev.push({ kind: 'sent', icon: 'dollar', text: 'Sent to Payroll', at: card.sent_to_payroll_at });
  if (card.approved_at && card.approved_by) ev.push({ kind: 'approved', icon: 'check', text: `Approved by ${n(card.approved_by)}`, at: card.approved_at });
  if (card.rejected_at && card.rejected_by) ev.push({ kind: 'rejected', icon: 'x', text: `Rejected by ${n(card.rejected_by)}`, at: card.rejected_at, note: card.reject_reason || '' });
  if (card.submitted_at && card.submitted_by) ev.push({ kind: 'submitted', icon: 'plane', text: `Submitted by ${n(card.submitted_by)}`, at: card.submitted_at });
  if (card.created_at) ev.push({ kind: 'created', icon: 'plus', text: `Created${card.created_by ? ` by ${n(card.created_by)}` : ''}`, at: card.created_at });
  return ev.sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

/*
 * Status lines for the card header, HeavyJob style: the events ARE the status.
 * Approved card: "Approved by Name" then "Submitted by Name"; sent card leads with
 * "Sent to Payroll"; a draft shows a single "Pending" line. Always at least one line.
 */
export function headerStatusLines(card, names = {}) {
  if (!card) return [];
  if (card.status === 'draft') return [{ kind: 'pending', status: 'draft', text: STATUS_LINE.draft, at: null }];
  const f = statusFlags(card.status);
  const kindStatus = { sent: 'sent_to_payroll', approved: 'approved', submitted: 'submitted', rejected: 'rejected' };
  const lines = cardTimeline(card, names).filter((e) => (
    (e.kind === 'sent' && f.sent)
    || (e.kind === 'approved' && f.approved)
    || (e.kind === 'submitted' && f.submitted && !f.sent)
    || (e.kind === 'rejected' && f.rejected)
  )).map((e) => ({ ...e, status: kindStatus[e.kind] }));
  if (!lines.length || lines[0].status !== card.status) {
    lines.unshift({ kind: card.status, status: card.status, text: STATUS_LINE[card.status] || card.status, at: null });
  }
  return lines;
}

// Default list range: two weeks for the office, 45 days for a foreman's own cards.
export function defaultListFilter(scope, today = todayFn()) {
  const back = scope === 'mine' ? 44 : 13;
  return {
    date: { preset: 'custom', from: addDays(today, -back), to: addDays(today, 1) },
    jobs: 'all', job: null,
    foremen: 'all', foreman: '',
    status: { submitted: 'both', approved: 'both', sent: 'both' },
    options: ['rejected'],
  };
}

// Link to Reports → Production analysis for one job and date.
export function productionLink(card) {
  const p = new URLSearchParams({ job: card.job_number, from: card.work_date, to: card.work_date });
  return `/reports/production-analysis?${p}`;
}
