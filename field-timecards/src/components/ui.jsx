import { useEffect, useRef, useState } from 'react';
import { db } from '../lib/supabase.js';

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
export function JobPicker({ value, onChange, placeholder = 'Job number or name', autoFocus }) {
  const [q, setQ] = useState(value ? `${value.job_number} ${value.job_name || ''}`.trim() : '');
  const [list, setList] = useState([]);
  const [open, setOpen] = useState(false);
  const t = useRef();

  useEffect(() => {
    setQ(value ? `${value.job_number} ${value.job_name || ''}`.trim() : '');
  }, [value?.job_number]);

  function search(text) {
    setQ(text);
    setOpen(true);
    clearTimeout(t.current);
    const s = text.trim();
    if (!s) { setList([]); return; }
    t.current = setTimeout(async () => {
      const safe = s.replace(/[%,()]/g, ' ');
      const { data } = await db
        .from('v_jobs')
        .select('job_number,job_name,customer,superintendent,is_test')
        .or(`job_number.ilike.${safe}%,job_name.ilike.%${safe}%`)
        .order('job_number', { ascending: false })
        .limit(25);
      setList(data || []);
    }, 200);
  }

  return (
    <div className="picker">
      <input
        value={q}
        placeholder={placeholder}
        autoFocus={autoFocus}
        onChange={(e) => search(e.target.value)}
        onFocus={() => q && setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      {open && list.length > 0 && (
        <ul className="picker-list">
          {list.map((j) => (
            <li key={j.job_number} onMouseDown={() => { onChange(j); setQ(`${j.job_number} ${j.job_name || ''}`); setOpen(false); }}>
              <b>{j.job_number}</b> {j.job_name}
              {j.is_test && <span className="tag">test</span>}
              {j.superintendent && <small className="muted"> · {j.superintendent}</small>}
            </li>
          ))}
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
