import { useEffect, useMemo, useState } from 'react';
import { db } from '../../lib/supabase.js';
import { niceDate } from '../../lib/dates.js';
import {
  loadKytcContract, filterBidItems, filterPages, pagePreview, pageName, addendumName, markParts, qtyText, NO_KYTC,
} from '../../lib/kytcContract.js';
import './kytc.css';

const STEP = 25;

function Marked({ text, q }) {
  return markParts(text, q).map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>));
}

function BidItems({ rows, field, many }) {
  const [q, setQ] = useState('');
  const list = useMemo(() => filterBidItems(rows, q), [rows, q]);
  return (
    <>
      <input type="search" className="kx-search" aria-label="Search bid items" placeholder="Search line, bid code or description" value={q} onChange={(e) => setQ(e.target.value)} />
      <p className="kx-count" role="status">{q.trim() ? `${list.length} of ${rows.length}` : rows.length} bid item{rows.length === 1 ? '' : 's'}</p>
      {!list.length ? <p className="kx-none">{rows.length ? 'No bid items match your search.' : 'No bid items for this contract.'}</p> : (
        <div className="kx-scroll">
          <table className={`kx-table${field ? ' big' : ''}`} aria-label="Bid items">
            <thead><tr>{many && <th>Contract</th>}<th>Section</th><th>Line</th><th>Bid Code</th><th>Description</th><th className="kx-num">Qty</th><th>Unit</th><th>Revision Note</th></tr></thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id}>
                  {many && <td>{r.contract_id}</td>}
                  <td><Marked text={r.section} q={q} /></td><td><Marked text={r.line} q={q} /></td><td><Marked text={r.bid_code} q={q} /></td>
                  <td><Marked text={r.description} q={q} /></td><td className="kx-num">{qtyText(r.quantity)}</td><td>{r.unit}</td><td>{r.revision_note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Addenda({ rows, many }) {
  if (!rows.length) return <p className="kx-none">No addenda for this contract.</p>;
  return (
    <div className="kx-scroll">
      <table className="kx-table" aria-label="Addenda">
        <thead><tr>{many && <th>Contract</th>}<th>Addendum #</th><th>Issued Date</th><th>Summary</th></tr></thead>
        <tbody>
          {rows.map((a) => (
            <tr key={`${a.contract_id}-${a.addendum_no}`}>
              {many && <td>{a.contract_id}</td>}
              <td className="nowrap">{addendumName(a.addendum_no)}</td><td className="nowrap">{a.issued_date ? niceDate(a.issued_date) : ''}</td><td className="kx-body">{a.summary}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Pages({ rows, many }) {
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const [shown, setShown] = useState(STEP);
  const [open, setOpen] = useState(null);
  const list = useMemo(() => filterPages(rows, { q, all }), [rows, q, all]);
  return (
    <>
      <div className="kx-tools">
        <input type="search" className="kx-search" aria-label="Search proposal pages" placeholder="Search the proposal and special notes" value={q} onChange={(e) => { setQ(e.target.value); setShown(STEP); }} />
        <label className="check"><input type="checkbox" checked={all} onChange={(e) => { setAll(e.target.checked); setShown(STEP); }} /> Show all pages, replaced ones too</label>
      </div>
      <p className="kx-count" role="status">{list.length} {all ? '' : 'current '}page{list.length === 1 ? '' : 's'}{q.trim() ? ' found' : ''}</p>
      {!list.length && <p className="kx-none">{q.trim() ? 'No proposal pages match your search.' : 'No proposal pages for this contract.'}</p>}
      <ul className="kx-pages" aria-label="Proposal pages">
        {list.slice(0, shown).map((p) => (
          <li key={p.id} className={p.is_current ? '' : 'old'}>
            <div className="kx-page-head">
              <b><Marked text={pageName(p)} q={q} /></b>
              <span className="kx-tag">{many ? `${p.contract_id} · ` : ''}{addendumName(p.addendum_no)}</span>
              {!p.is_current && <span className="kx-tag old">Replaced</span>}
              <button type="button" className="kx-read" aria-expanded={open === p.id} aria-label={`${open === p.id ? 'Close' : 'Read'} ${pageName(p)}`} onClick={() => setOpen(open === p.id ? null : p.id)}>{open === p.id ? 'Close page' : 'Read page'}</button>
            </div>
            {open === p.id
              ? <div className="kx-full"><Marked text={p.body || 'This page has no text.'} q={q} /></div>
              : <p className="kx-preview"><Marked text={pagePreview(p.body, q) || 'This page has no text.'} q={q} /></p>}
          </li>
        ))}
      </ul>
      {list.length > shown && <button type="button" className="kx-more" onClick={() => setShown(shown + STEP)}>Show {Math.min(STEP, list.length - shown)} more pages</button>}
    </>
  );
}

/*
 * KYTC Bid Items & Proposal Specs for one job: the bid items, the addenda and the proposal text.
 * Read only. Used on Job Detail (desktop) and the Field App (field).
 */
export default function KytcContract({ job, field = false, reload = 0 }) {
  const [d, setD] = useState(null);
  const [view, setView] = useState('items');
  useEffect(() => {
    let live = true;
    setD(null);
    loadKytcContract(db, job).then((r) => live && setD(r),
      () => live && setD({ state: 'blocked', note: 'Could not read this data right now. Try again in a few minutes.' }));
    return () => { live = false; };
  }, [job, reload]);
  if (!d) return <p className="kx-none">Loading KYTC bid items…</p>;
  if (d.state === 'blocked') return <p className="kx-note" role="note">{d.note}</p>;
  if (d.state !== 'ok') return <p className="kx-none" role="note">{NO_KYTC}</p>;
  const many = d.contracts.length > 1;
  const tabs = [['items', `Bid Items (${d.items.length})`], ['addenda', `Addenda (${d.addenda.length})`], ['pages', `Proposal Pages (${d.pages.filter((p) => p.is_current).length})`]];
  return (
    <div className={`kx${field ? ' kx-field' : ''}`}>
      <p className="kx-contract">KYTC contract {d.contracts.join(', ')}. Read only.</p>
      {d.note && <p className="kx-note" role="note">Some of this contract could not be read. {d.note}</p>}
      <div className="kx-tabs" role="tablist" aria-label="KYTC contract">
        {tabs.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={view === k} className={view === k ? 'on' : ''} onClick={() => setView(k)}>{l}</button>)}
      </div>
      {view === 'items' && <BidItems rows={d.items} field={field} many={many} />}
      {view === 'addenda' && <Addenda rows={d.addenda} many={many} />}
      {view === 'pages' && <Pages rows={d.pages} many={many} />}
    </div>
  );
}
