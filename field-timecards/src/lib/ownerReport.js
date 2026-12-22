/*
 * Customer / Owner export: what may leave the company, and nothing else.
 *
 * The report is built field by field from a short allowed list, so anything not named here
 * (internal notes, hours, crew, rates, costs, foreman names) cannot reach the PDF even when the
 * rows passed in carry it. Free text that people typed is also checked: a sentence that mentions
 * money is left out.
 */
import { parseDiary } from './digest.js';
import { filledNote } from './noteTemplates.js';
import { weatherKind } from './weather.js';

const MONEY = new RegExp([
  '\\$', '\\bt\\s*&\\s*m\\b',
  '\\b(?:dollars?|usd|cents?|bucks|wages?|payroll|salary|salaries|profits?|invoices?|invoiced|budgets?|costing|mark-?ups?|mark ups?)\\b',
  '\\bcosts?\\b(?!\\s+codes?\\b)',
  // "Pay item 0010" and "pay limits" are contract wording, not money.
  '\\b(?:pay|paid|pays)\\b(?!\\s+(?:items?|limits?|quantit(?:y|ies))\\b)',
  '\\b(?:pay|hourly|labor|labour|equipment|bill|billing|billed|burden|burdened|overtime|ot|rental|overhead)\\s+rates?\\b',
  '\\bunit\\s+prices?\\b', '\\bpric(?:e|es|ed|ing)\\b',
  '\\b\\d+(?:\\.\\d+)?\\s*(?:/|per|an)\\s*(?:hr|hour)\\b',
].join('|'), 'i');

export const mentionsMoney = (s) => MONEY.test(String(s ?? ''));

// Text without the sentences that mention money. Line breaks are kept.
export function scrubMoney(value) {
  return String(value ?? '').replace(/\r\n/g, '\n').split('\n').map((line) => {
    if (!mentionsMoney(line)) return line;
    // Pieces end at ". ", "! ", "? " or "; " ("$1.50" stays whole).
    return (line.match(/.*?(?:[.!?;]+\s+|$)/g) || []).filter((s) => s && !mentionsMoney(s)).join('').trimEnd();
  }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

const publicText = (v) => scrubMoney(filledNote(v));
const MONEY_UNIT = /^(\$|dol|doll|dollars?|usd)$/i;
const r3 = (v) => Math.round(Number(v) * 1000) / 1000;

// One day's hourly readings -> "Overcast · High 61°F / Low 44°F · Rain 0.25 in", or ''.
export function weatherSummary(hours = {}) {
  const list = Object.entries(hours || {}).map(([h, r]) => ({ h: Number(h), ...r }));
  const temps = list.map((r) => r.temp).filter((t) => t != null && Number.isFinite(Number(t))).map(Number);
  if (!temps.length) return '';
  const noon = list.filter((r) => r.code != null).sort((a, b) => Math.abs(a.h - 12) - Math.abs(b.h - 12))[0];
  const wet = list.reduce((s, r) => s + (Number(r.precip) || 0), 0);
  return [
    noon ? weatherKind(noon.code, 1).text : '',
    `High ${Math.round(Math.max(...temps))}°F / Low ${Math.round(Math.min(...temps))}°F`,
    wet >= 0.005 ? `Precipitation ${wet.toFixed(2)} in` : '',
  ].filter(Boolean).join(' · ');
}

function production(rows) {
  const m = new Map();
  for (const p of rows) {
    if (p.quantity == null || !Number(p.quantity) || MONEY_UNIT.test(String(p.unit || '').trim())) continue;
    const k = `${p.code}|${p.unit || ''}`;
    if (!m.has(k)) m.set(k, { code: String(p.code || ''), description: scrubMoney(p.description), quantity: 0, unit: String(p.unit || '') });
    m.get(k).quantity = r3(m.get(k).quantity + Number(p.quantity));
  }
  return [...m.values()].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
}

/*
 * job { job_number, job_name, customer }; cards [{ id, work_date, status, diary }];
 * prod: production rows (card_id, work_date, code, description, quantity, unit, inspector_note);
 * photos [{ id, card_id, work_date, url, caption }]; weather { [date]: { [hour]: reading } }.
 * Rejected cards and anything that belongs to a card not in `cards` or another job are left out.
 */
export function buildOwnerReport({ job = {}, from, to, kind = 'daily', cards = [], prod = [], photos = [], weather = {} } = {}) {
  const mine = cards.filter((c) => c.status !== 'rejected' && (!c.job_number || !job.job_number || c.job_number === job.job_number));
  const dateOf = new Map(mine.map((c) => [c.id, c.work_date]));
  const rows = prod.filter((p) => dateOf.has(p.card_id));
  const pics = photos.filter((p) => dateOf.has(p.card_id));
  const on = (list, d) => list.filter((x) => dateOf.get(x.card_id) === d);
  const days = [...new Set(mine.map((c) => c.work_date))].sort().map((date) => ({
    date,
    weather: weatherSummary(weather[date]),
    diary: mine.filter((c) => c.work_date === date).map((c) => {
      const d = parseDiary(c.diary);
      return { conditions: publicText(d.conditions), notes: publicText(d.notes) };
    }).filter((d) => d.conditions || d.notes),
    production: production(on(rows, date)),
    notes: on(rows, date).map((p) => ({ code: String(p.code || ''), description: scrubMoney(p.description), text: publicText(p.inspector_note) })).filter((n) => n.text),
    photos: on(pics, date).map((p) => ({ id: p.id, url: p.url || '', caption: scrubMoney(p.caption) })),
  }));
  return {
    title: kind === 'weekly' ? 'Weekly Report' : 'Daily Report',
    job_number: String(job.job_number || ''), job_name: String(job.job_name || ''), customer: String(job.customer || ''),
    from, to, days,
    totals: days.length > 1 ? production(rows) : [],
  };
}

export const ownerPhotos = (report) => report.days.flatMap((d) => d.photos);
export const ownerFileName = (r) => `${r.title.toLowerCase().replace(/\s+/g, '_')}_${r.job_number}_${r.from}${r.to && r.to !== r.from ? `_${r.to}` : ''}.pdf`;
