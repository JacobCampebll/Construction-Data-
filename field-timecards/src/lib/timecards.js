// Pure helpers for the Time Cards workspace. No database calls here.
import { parse, addDays, today as todayFn } from './dates.js';
import { byLine, personName } from './people.js';

const DAY_LONG = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
const DAY_SHORT = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const MONTH_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH_SHORT = MONTH_LONG.map((m) => m.slice(0, 3));

// TODAY / YESTERDAY for those two days, otherwise the weekday from `names`.
function dayWord(d, today, names) {
  if (today && d === today) return 'TODAY';
  if (today && d === addDays(today, -1)) return 'YESTERDAY';
  return names[parse(d).getUTCDay()];
}

// "SATURDAY, December 05"; "YESTERDAY, December 09"; "TODAY, December 10"
export function cardTitleDate(d, today = todayFn()) {
  if (!d) return '';
  const x = parse(d);
  return `${dayWord(d, today, DAY_LONG)}, ${MONTH_LONG[x.getUTCMonth()]} ${String(x.getUTCDate()).padStart(2, '0')}`;
}

// "SAT, Dec 5"; "YESTERDAY, Dec 9"; "TODAY, Dec 10"
export function dateBarLabel(d, today = todayFn()) {
  const x = parse(d);
  return `${dayWord(d, today, DAY_SHORT)}, ${MONTH_SHORT[x.getUTCMonth()]} ${x.getUTCDate()}`;
}

export const STATUS_LINE = {
  draft: 'Pending',
  submitted: 'Submitted',
  approved: 'Approved',
  rejected: 'Rejected',
  sent_to_payroll: 'Sent to Payroll',
};

// Which workflow steps a card has reached. Pass the card to also get Reviewed
// (accounting review is a column on the card, not a status).
export function statusFlags(status, card = null) {
  const f = {
    submitted: ['submitted', 'approved', 'sent_to_payroll'].includes(status),
    approved: ['approved', 'sent_to_payroll'].includes(status),
    sent: status === 'sent_to_payroll',
    rejected: status === 'rejected',
  };
  if (card) f.reviewed = Boolean(card.accounting_reviewed_at);
  return f;
}

export const ALL_STATUSES = ['draft', 'submitted', 'approved', 'sent_to_payroll', 'rejected'];

/*
 * Status filter: tri-state Yes / No / Both for Submitted, Approved, Reviewed and
 * Sent to Payroll, plus an Include rejected switch. Returns the statuses to query.
 * Reviewed lives in its own column, so the query also needs reviewedFilter();
 * here Reviewed = Yes only drops drafts, which can never be reviewed.
 */
export function allowedStatuses({ submitted = 'both', approved = 'both', sent = 'both', reviewed = 'both' } = {}, includeRejected = true) {
  return ALL_STATUSES.filter((s) => {
    if (s === 'rejected') return includeRejected;
    const f = statusFlags(s);
    const ok = (want, has) => want === 'both' || (want === 'yes' ? has : !has);
    if (reviewed === 'yes' && s === 'draft') return false;
    return ok(submitted, f.submitted) && ok(approved, f.approved) && ok(sent, f.sent);
  });
}

// Reviewed = Yes / No as a column test on accounting_reviewed_at; null for Both.
export function reviewedFilter(status = {}) {
  return status.reviewed === 'yes' || status.reviewed === 'no' ? status.reviewed : null;
}

// Group cards (already sorted) under their work date, newest first.
export function groupByDate(cards, today = todayFn()) {
  const out = [];
  for (const c of cards) {
    const last = out[out.length - 1];
    if (last && last.date === c.work_date) last.cards.push(c);
    else out.push({ date: c.work_date, label: dateBarLabel(c.work_date, today), cards: [c] });
  }
  return out;
}

// Sort keys for Options → Time Cards Sort Order. Each is [column, ascending] in order.
export const SORT_ORDERS = {
  date: [['work_date', false], ['foreman_name', true], ['job_number', true]],
  job: [['job_number', true], ['work_date', false], ['foreman_name', true]],
  foreman: [['foreman_name', true], ['work_date', false], ['job_number', true]],
};
export const sortOrder = (key) => SORT_ORDERS[key] || SORT_ORDERS.date;

// Max Results: a whole number from 1 to 1000, 100 when blank or bad.
export function maxResults(v) {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n) || n < 1) return 100;
  return Math.min(n, 1000);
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
  const ev = [];
  // verb + who let the timeline print "<b>Approved</b> <small>by Name</small>"; text is the whole line.
  const add = (kind, icon, verb, who, at, extra = {}) => {
    const name = who === undefined ? '' : personName(who, names);
    ev.push({ kind, icon, verb, who: name, text: who === undefined ? verb : byLine(verb, who, names), at, ...extra });
  };
  if (card.sent_to_payroll_at) add('sent', 'dollar', 'Sent to Payroll', undefined, card.sent_to_payroll_at);
  if (card.approved_at && card.approved_by) add('approved', 'check', 'Approved', card.approved_by, card.approved_at);
  if (card.rejected_at && card.rejected_by) add('rejected', 'x', 'Rejected', card.rejected_by, card.rejected_at, { note: card.reject_reason || '' });
  if (card.submitted_at && card.submitted_by) add('submitted', 'plane', 'Submitted', card.submitted_by, card.submitted_at);
  if (card.created_at) add('created', 'plus', 'Created', card.created_by, card.created_at);
  return ev.sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

/*
 * Status lines for the card header, HeavyJob style: one line per event that the
 * card's status stands on. Submitted: "Submitted by". Approved: "Approved by".
 * Sent: "Approved by" then "Sent to Payroll". Rejected: "Rejected by". A draft shows
 * a single "Pending" line. Always at least one line.
 */
export function headerStatusLines(card, names = {}) {
  if (!card) return [];
  if (card.status === 'draft') return [{ kind: 'pending', status: 'draft', text: STATUS_LINE.draft, at: null }];
  const ev = Object.fromEntries(cardTimeline(card, names).map((e) => [e.kind, e]));
  const want = {
    submitted: ['submitted'], approved: ['approved'], sent_to_payroll: ['approved', 'sent'], rejected: ['rejected'],
  }[card.status] || [];
  const kindStatus = { sent: 'sent_to_payroll', approved: 'approved', submitted: 'submitted', rejected: 'rejected' };
  const lines = want.filter((k) => ev[k]).map((k) => ({ ...ev[k], status: kindStatus[k] }));
  if (!lines.length) lines.push({ kind: card.status, status: card.status, text: STATUS_LINE[card.status] || card.status, at: null });
  return lines;
}

// Default list filter. The office starts on This Pay Week, as in HeavyJob; a foreman's
// own list keeps 45 days (Custom) so last week's card is still there.
export function defaultListFilter(scope, today = todayFn(), weekStart = 1) {
  const date = scope === 'mine'
    ? { preset: 'custom', from: addDays(today, -44), to: addDays(today, 1) }
    : { preset: 'thisPayWeek', ...payWeek(today, weekStart, 0) };
  return {
    date,
    jobs: 'active', job: null, tags: [],
    foremen: 'all', foreman: '',
    status: { submitted: 'both', approved: 'both', reviewed: 'both', sent: 'both' },
    rejected: true,
    max: 100,
    sort: 'date',
  };
}

// Pay week containing today, shifted by `weeks` (-1 = last pay week).
export function payWeek(today, weekStart = 1, weeks = 0) {
  const diff = (parse(today).getUTCDay() - weekStart + 7) % 7;
  const from = addDays(today, -diff + weeks * 7);
  return { from, to: addDays(from, 6) };
}

// Filter for a ?status= deep link (Dashboard): that status only, the last 60 days.
export function filterFromQuery(params, base, today = todayFn()) {
  const want = params?.get?.('status');
  if (!want) return base;
  const status = { submitted: 'both', approved: 'both', reviewed: 'both', sent: 'both' };
  if (want === 'submitted') Object.assign(status, { submitted: 'yes', approved: 'no' });
  else if (want === 'approved') Object.assign(status, { approved: 'yes', sent: 'no' });
  else if (want === 'sent_to_payroll') status.sent = 'yes';
  else if (want === 'draft') status.submitted = 'no';
  // Rejected only: no other status passes Submitted = No with Sent = Yes.
  else if (want === 'rejected') Object.assign(status, { submitted: 'no', sent: 'yes' });
  return {
    ...base,
    jobs: 'all',
    date: { preset: 'custom', from: addDays(today, -60), to: today },
    status,
    rejected: want === 'rejected' || want === 'submitted',
  };
}

// Link to Reports → Production analysis for one job and date.
export function productionLink(card) {
  const p = new URLSearchParams({ job: card.job_number, from: card.work_date, to: card.work_date });
  return `/reports/production-analysis?${p}`;
}

// "Mon, Dec 7 · 226436: US 60" — one row in Copy Previous.
export function copyRowLabel(c) {
  const x = parse(c.work_date);
  const day = DAY_SHORT[x.getUTCDay()];
  return `${day[0]}${day.slice(1).toLowerCase()}, ${MONTH_SHORT[x.getUTCMonth()]} ${x.getUTCDate()} · ${c.job_number}: ${c.job_name || ''}`.trim();
}

// Weekly Hours modal: "YESTERDAY" / "TODAY" / "TUESDAY" over the card day's columns.
export function weeklyDayLabel(d, today = todayFn()) {
  return d ? dayWord(d, today, DAY_LONG) : '';
}

// "WEEK OF 12/06" for the pay week starting on `weekStartDate`.
export function weekOfLabel(weekStartDate) {
  const x = parse(weekStartDate);
  return `WEEK OF ${String(x.getUTCMonth() + 1).padStart(2, '0')}/${String(x.getUTCDate()).padStart(2, '0')}`;
}

/*
 * One Weekly Hours row: this card's hours split into Worked (cost codes) and Other
 * (hour codes such as Weather or PTO), and the pay week's split with this card included.
 * `prior` is { worked, other } from the person's or machine's other cards that week.
 */
export function weeklyRow(day = {}, prior = {}) {
  const dayWorked = Number(day.worked || 0);
  const dayOther = Number(day.other || 0);
  const weekWorked = Number(prior.worked || 0) + dayWorked;
  const weekOther = Number(prior.other || 0) + dayOther;
  return { dayWorked, dayOther, weekWorked, weekOther, total: weekWorked + weekOther };
}

export const WEEKLY_FIELDS = ['dayWorked', 'dayOther', 'weekWorked', 'weekOther', 'total'];

// The bold Total row: each numeric column summed.
export function weeklyTotals(rows = []) {
  return Object.fromEntries(WEEKLY_FIELDS.map((k) => [k, rows.reduce((s, r) => s + Number(r[k] || 0), 0)]));
}

/*
 * Overtime split (card_hours.ot_hours / ot2_hours). hours stays the total for the entry; OT and
 * 2nd OT are the part of it paid at overtime, so Regular = hours - OT - 2nd OT. The database
 * checks ot_hours >= 0, ot2_hours >= 0 and ot_hours + ot2_hours <= hours (both default 0).
 */
const num = (v) => (v === '' || v == null ? 0 : Number(v));
const r2 = (n) => Math.round(n * 100) / 100;
export function otSplit(row = {}) {
  const hours = num(row.hours);
  const ot = num(row.ot_hours);
  const ot2 = num(row.ot2_hours);
  return { hours, reg: r2(hours - ot - ot2), ot, ot2 };
}
// A readable problem with an OT / 2nd OT split, or ''.
export function checkOtSplit(hours, ot, ot2) {
  const [h, a, b] = [num(hours), num(ot), num(ot2)];
  if ([h, a, b].some((n) => Number.isNaN(n))) return 'OT and 2nd OT must be numbers.';
  if (a < 0 || b < 0) return 'OT and 2nd OT cannot be negative.';
  if (r2(a + b) > h) return 'OT plus 2nd OT cannot be more than the hours.';
  return '';
}
// When an entry's hours drop below its OT split, trim 2nd OT first, then OT (keeps the check true).
export function clampOt(row = {}, hours) {
  const h = num(hours);
  let ot = num(row.ot_hours);
  let ot2 = num(row.ot2_hours);
  if (ot + ot2 <= h) return null;
  ot2 = Math.max(0, r2(h - ot));
  if (ot + ot2 > h) { ot2 = 0; ot = h; }
  return { ot_hours: ot, ot2_hours: ot2 };
}
// OT / 2nd OT totals over card_hours rows.
export const otTotals = (rows = []) => rows.reduce((t, r) => ({ ot: r2(t.ot + num(r.ot_hours)), ot2: r2(t.ot2 + num(r.ot2_hours)) }), { ot: 0, ot2: 0 });

// Shifts a time card can be on (time_card.shift allows 1-4).
export const CARD_SHIFTS = [1, 2, 3, 4];
