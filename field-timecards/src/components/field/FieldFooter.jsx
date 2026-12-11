import { useEffect, useState } from 'react';
import Icon from '../hj/Icon.jsx';
import { AllenLogo } from '../ui.jsx';
import { HEADER_WORD } from '../../lib/brand.js';
import { refreshedText } from '../../lib/fieldApp.js';
import { useField } from './context.js';

// Re-render every 30 s so "Refreshed …" stays true.
export function useTicker(ms = 30000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

/*
 * Work Plan status bar: Allen logo · "Refreshed …" · Send All Transactions(N).
 * The send button is gray and off while nothing is waiting.
 */
export default function FieldFooter() {
  const f = useField();
  const now = useTicker();
  const n = f.queue.length;
  return (
    <footer className="fa-footer">
      <span className="fa-footer-brand"><AllenLogo className="allen-logo fa-logo" /><span className="fa-footer-word">{HEADER_WORD}</span></span>
      <span className="fa-refreshed" aria-live="polite">{refreshedText(f.refreshedAt, now)}</span>
      <button type="button" className={`fa-sendall${n ? ' on' : ''}`} aria-label={`Send All Transactions(${n})`} disabled={n === 0} onClick={() => f.flush()}>
        <span className="fa-sendall-long">Send All Transactions({n})</span>
        <span className="fa-sendall-short">Send ({n})</span>
        <Icon name="plane" size={16} />
      </button>
    </footer>
  );
}
