import { useEffect, useRef, useState } from 'react';
import { db } from '../lib/supabase.js';
import { fetchAllPages } from '../lib/jobsData.js';

import { STATUS_TEXT } from '../lib/status.js';
export const STATUS_LABEL = STATUS_TEXT;

export function Status({ value }) {
  return <span className={`status s-${value}`}>{STATUS_LABEL[value] || value}</span>;
}

export function Modal({ title, onClose, children, wide, className = '' }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''} ${className}`.trim()} role="dialog" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="btn ghost small" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function ErrorNote({ error }) {
  if (!error) return null;
  return <p className="error">{String(error)}</p>;
}

// Search jobs from field.v_jobs by number or name.
// Monday Morning Report jobs (updated weekly), loaded once per page load for the job dropdown.
let mmrCache = null;
export function loadMmrJobs() {
  if (!mmrCache) {
    mmrCache = fetchAllPages(() => db.from('v_jobs').select('job_number,job_name,customer,superintendent,on_monday_report')
      .eq('on_monday_report', true).order('job_number'))
      .catch((e) => { mmrCache = null; throw e; });
  }
  return mmrCache;
}
export const resetMmrJobs = () => { mmrCache = null; };

const jobText = (j) => (j ? `${j.job_number} ${j.job_name || ''}`.trim() : '');
const norm = (x) => String(x || '').toLowerCase();

/*
 * Job dropdown with type-to-find over the Monday Morning Report jobs only (updated weekly).
 * Clicking it lists every job; typing narrows by number, name or customer.
 */
export function JobPicker({ value, onChange, placeholder = 'Job number or name', autoFocus }) {
  const [q, setQ] = useState(jobText(value));
  const [mmr, setMmr] = useState([]);
  const [load, setLoad] = useState('loading');
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState(false);
  const [hi, setHi] = useState(0);

  useEffect(() => { setQ(jobText(value)); setTyped(false); }, [value?.job_number]);
  useEffect(() => {
    let live = true;
    loadMmrJobs().then((r) => { if (live) { setMmr(r); setLoad('ok'); } }, () => live && setLoad('error'));
    return () => { live = false; };
  }, []);

  const s = typed ? norm(q.trim()) : '';
  const items = s ? mmr.filter((j) => norm(j.job_number).includes(s) || norm(j.job_name).includes(s) || norm(j.customer).includes(s)) : mmr;

  function pick(j) { onChange(j); setQ(jobText(j)); setTyped(false); setOpen(false); }
  function key(e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setHi((h) => Math.min(h + 1, items.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
    else if (e.key === 'Enter' && open && items[hi]) { e.preventDefault(); pick(items[hi]); }
    else if (e.key === 'Escape') setOpen(false);
  }

  return (
    <div className="picker">
      <input
        value={q}
        placeholder={placeholder}
        autoFocus={autoFocus}
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        onChange={(e) => { setQ(e.target.value); setTyped(true); setOpen(true); setHi(0); }}
        onFocus={(e) => { e.target.select(); setOpen(true); }}
        onClick={() => setOpen(true)}
        onKeyDown={key}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      {open && (items.length > 0 || s || load !== 'ok') && (
        <ul className="picker-list" role="listbox">
          {items.map((j, i) => (
            <li key={j.job_number} role="option" aria-selected={i === hi} className={i === hi ? 'hi' : ''} onMouseEnter={() => setHi(i)} onMouseDown={() => pick(j)}>
              <b>{j.job_number}</b> {j.job_name}
              {j.superintendent && <small className="muted"> · {j.superintendent}</small>}
            </li>
          ))}
          {items.length === 0 && load === 'loading' && <li className="picker-empty muted">Loading jobs…</li>}
          {items.length === 0 && load === 'error' && <li className="picker-empty muted">Couldn't load the job list. Check your connection and reopen.</li>}
          {items.length === 0 && load === 'ok' && (mmr.length === 0
            ? <li className="picker-empty muted">No Monday Morning Report jobs are available to you yet.</li>
            : <li className="picker-empty muted">No Monday Morning Report job matches "{q.trim()}".</li>)}
        </ul>
      )}
    </div>
  );
}

/*
 * Type-to-find over a list already loaded (equipment, employees …).
 * items: [{ id, code, label }]; value: id; onChange(id).
 */
export function ListPicker({ items = [], value, onChange, placeholder = 'Type to find', ariaLabel, limit = 60 }) {
  const cur = items.find((x) => x.id === value);
  const [q, setQ] = useState(cur ? `${cur.code} ${cur.label || ''}`.trim() : '');
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState(false);
  const [hi, setHi] = useState(0);
  useEffect(() => { setQ(cur ? `${cur.code} ${cur.label || ''}`.trim() : ''); setTyped(false); }, [value, cur?.code]);
  const s = typed ? norm(q.trim()) : '';
  const shown = (s ? items.filter((x) => norm(`${x.code} ${x.label}`).includes(s)) : items).slice(0, limit);
  function pick(x) { onChange(x.id); setQ(`${x.code} ${x.label || ''}`.trim()); setTyped(false); setOpen(false); }
  function key(e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setHi((h) => Math.min(h + 1, shown.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
    else if (e.key === 'Enter' && open && shown[hi]) { e.preventDefault(); pick(shown[hi]); }
    else if (e.key === 'Escape') setOpen(false);
  }
  return (
    <div className="picker">
      <input
        value={q} placeholder={placeholder} aria-label={ariaLabel} role="combobox" aria-expanded={open} aria-autocomplete="list"
        onChange={(e) => { setQ(e.target.value); setTyped(true); setOpen(true); setHi(0); }}
        onFocus={(e) => { e.target.select(); setOpen(true); }} onClick={() => setOpen(true)} onKeyDown={key}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      {open && (
        <ul className="picker-list" role="listbox">
          {shown.map((x, i) => (
            <li key={x.id} role="option" aria-selected={i === hi} className={i === hi ? 'hi' : ''} onMouseEnter={() => setHi(i)} onMouseDown={() => pick(x)}>
              <b>{x.code}</b> {x.label}
            </li>
          ))}
          {shown.length === 0 && <li className="picker-empty muted">Nothing matches.</li>}
        </ul>
      )}
    </div>
  );
}

// Load-on-mount helper.
export function useLoad(fn, deps) {
  const [state, set] = useState({ loading: true, data: null, error: '' });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    set((s) => ({ ...s, loading: true, error: '' }));
    fn().then(
      (data) => live && set({ loading: false, data, error: '' }),
      (e) => live && set({ loading: false, data: null, error: e.message || String(e) })
    );
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { ...state, reload: () => setTick((x) => x + 1) };
}

// Shown after a PDF is built, in case the browser blocked the new tab or saved it quietly.
export function PdfReady({ pdf, onClose }) {
  if (!pdf) return null;
  return (
    <div className="banner ok-banner">
      {pdf.opened ? 'PDF opened in a new tab.' : 'PDF downloaded. Check your Downloads folder, or open it here.'}{' '}
      <a href={pdf.url} target="_blank" rel="noreferrer">Open PDF</a>{' · '}
      <a href={pdf.url} download={pdf.filename}>Download</a>
      {onClose && <button className="btn small ghost" onClick={onClose} aria-label="Dismiss">✕</button>}
    </div>
  );
}

// Company wordmark, drawn in the current text color so it can sit on green or white.
// tagline adds a word under the mark, set full width in the same face (sign-in screen).
export function AllenLogo({ className = 'allen-logo', tagline }) {
  const f = "'Archivo Black', Arial, sans-serif";
  return (
    <svg className={className} viewBox={`0 0 760 ${tagline ? 222 : 150}`} xmlns="http://www.w3.org/2000/svg" role="img"
      aria-label={tagline ? `The Allen Co. Inc ${tagline}` : 'The Allen Co. Inc'} fill="currentColor">
      <rect x="0" y="0" width="760" height="15" />
      <text x="10" y="102" fontFamily={f} fontSize="48">THE</text>
      <text x="384" y="107" textAnchor="middle" fontFamily={f} fontSize="112" letterSpacing="-8">ALLEN</text>
      <text x="750" y="102" textAnchor="end" fontFamily={f} fontSize="48">CO.</text>
      <rect x="10" y="126" width="228" height="13" />
      <text x="384" y="148" textAnchor="middle" fontFamily={f} fontSize="46" transform="translate(384,148) skewX(-13) translate(-384,-148)">INC</text>
      <rect x="530" y="126" width="220" height="13" />
      {tagline && (
        <text x="10" y="216" fontFamily={f} fontSize="60" textLength="740" lengthAdjust="spacingAndGlyphs">{tagline.toUpperCase()}</text>
      )}
    </svg>
  );
}
