// KYTC bid items, addenda and proposal pages for one job: pure helpers plus the read-only load.
// The job's contract is its CID on the Monday Morning Report (field.v_jobs.cid). A job number is
// never tried as a contract ID: both are six digits, so a guess could show another job's contract.
import { readSource, readSourceAll } from './allenData.js';

export const NO_KYTC = 'No KYTC bid items or proposal pages found for this job.';

// "221327", " 0221327 ", "26-1109", "CID 251026 / 251027" -> the contract IDs to look for:
// the text as stored, then every six-digit form.
export function contractIdCandidates(cid) {
  const raw = String(cid ?? '').trim();
  if (!raw) return [];
  const six = raw.split(/[\s,;/&]+/).map((t) => t.replace(/\D/g, '').replace(/^0+/, '')).filter((t) => t.length === 6);
  return [...new Set([raw, ...six])];
}

const num = (v) => (v == null || v === '' ? 0 : Number(v));
const text = (v) => String(v ?? '');
const terms = (q) => text(q).trim().toLowerCase().split(/\s+/).filter(Boolean);
const hasAll = (hay, words) => words.every((w) => hay.includes(w));

export const sortBidItems = (rows = []) => [...rows].sort((a, b) => text(a.contract_id).localeCompare(text(b.contract_id))
  || text(a.section).localeCompare(text(b.section)) || text(a.line).localeCompare(text(b.line), undefined, { numeric: true }));
export const sortPages = (rows = []) => [...rows].sort((a, b) => text(a.contract_id).localeCompare(text(b.contract_id))
  || num(a.addendum_no) - num(b.addendum_no) || num(a.pdf_page) - num(b.pdf_page));
export const sortAddenda = (rows = []) => [...rows].sort((a, b) => text(a.contract_id).localeCompare(text(b.contract_id)) || num(a.addendum_no) - num(b.addendum_no));

// Every word typed must be somewhere on the row.
export function filterBidItems(rows = [], q = '') {
  const w = terms(q);
  if (!w.length) return rows;
  return rows.filter((r) => hasAll([r.section, r.line, r.bid_code, r.description, r.unit, r.revision_note].map(text).join(' ').toLowerCase(), w));
}

export function filterPages(rows = [], { q = '', all = false } = {}) {
  const w = terms(q);
  return rows.filter((p) => (all || p.is_current === true) && (!w.length || hasAll(`${text(p.page_label)} ${text(p.body)}`.toLowerCase(), w)));
}

export const addendumName = (n) => (num(n) === 0 ? 'Original proposal' : `Addendum ${n}`);
export function pageName(p = {}) {
  const page = p.page_no != null && p.page_no !== '' ? `Page ${p.page_no}` : `PDF page ${p.pdf_page ?? ''}`.trim();
  return [page, p.page_label].filter(Boolean).join(' · ');
}
export const qtyText = (v) => (v == null || v === '' ? '' : Number(v).toLocaleString('en-US', { maximumFractionDigits: 3 }));

// A readable piece of the page around the first word found (the top of the page with no search).
export function pagePreview(body, q = '', size = 280) {
  const s = text(body).replace(/\s+/g, ' ').trim();
  if (s.length <= size) return s;
  const low = s.toLowerCase();
  const at = Math.min(...terms(q).map((w) => low.indexOf(w)).filter((i) => i >= 0), Infinity);
  const from = Number.isFinite(at) ? Math.max(0, Math.min(at - 80, s.length - size)) : 0;
  return `${from > 0 ? '… ' : ''}${s.slice(from, from + size).trim()}${from + size < s.length ? ' …' : ''}`;
}

// Text cut into [{ text, hit }] so the searched words can be marked.
export function markParts(value, q = '') {
  const s = text(value);
  const w = terms(q);
  if (!w.length || !s) return s ? [{ text: s, hit: false }] : [];
  const esc = [...w].sort((a, b) => b.length - a.length).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return s.split(new RegExp(`(${esc.join('|')})`, 'gi')).filter((x) => x !== '').map((x) => ({ text: x, hit: w.includes(x.toLowerCase()) }));
}

/*
 * Everything for one job, read only. Returns { state, note, contracts, items, addenda, pages }:
 *   'ok' something came back, 'empty' no contract or no rows, 'blocked' a read was refused or failed
 *   (so a problem never reads as "this job has no bid items").
 */
export async function loadKytcContract(db, job) {
  const none = { state: 'empty', note: '', contracts: [], items: [], addenda: [], pages: [] };
  if (!job) return none;
  const { data, error } = await db.from('v_jobs').select('job_number,cid').eq('job_number', job).limit(5);
  if (error) return { ...none, state: 'blocked', note: 'Could not read this data right now. Try again in a few minutes.' };
  const ids = contractIdCandidates((data || []).find((j) => j.job_number === job)?.cid);
  if (!ids.length) return none;
  const [items, addenda, pages] = await Promise.all([
    readSourceAll(db, 'kytc_bid_items', (q) => q.select('id,contract_id,section,line,bid_code,description,quantity,unit,revision_note').in('contract_id', ids).order('id')),
    readSource(db, 'kytc_addenda', (q) => q.select('contract_id,addendum_no,issued_date,summary').in('contract_id', ids).order('addendum_no')),
    readSourceAll(db, 'kytc_pages', (q) => q.select('id,contract_id,addendum_no,pdf_page,page_no,page_label,is_current,body').in('contract_id', ids).order('id')),
  ]);
  const bad = [items, addenda, pages].find((r) => r.state === 'blocked');
  const some = items.rows.length + addenda.rows.length + pages.rows.length > 0;
  return {
    state: some ? 'ok' : bad ? 'blocked' : 'empty',
    note: bad ? bad.note : '',
    contracts: [...new Set([...items.rows, ...addenda.rows, ...pages.rows].map((r) => r.contract_id))],
    items: sortBidItems(items.rows), addenda: sortAddenda(addenda.rows), pages: sortPages(pages.rows),
  };
}
