import { useEffect, useRef, useState } from 'react';
import Icon from '../../components/hj/Icon.jsx';

export const POS_KEY = 'hj.cards.panelPos';

function readPos() {
  try {
    const p = JSON.parse(localStorage.getItem(POS_KEY) || 'null');
    return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? p : null;
  } catch { return null; }
}

/*
 * Desktop split: work area on the left, pinned list (~300px) on the right.
 * Un-pinned (HeavyJob's Un-Pin), the same list floats over the page on the right
 * edge and the work area takes the full width. Its title bar has a drag handle
 * (.tc-drag, rendered by the list) that moves it; the spot is kept in localStorage.
 * hidden: the floating panel was closed with its X; a thin "Time Cards" rail brings it back.
 * Phones stack the two and ignore Un-Pin; `phoneFocus` hides the list while a card is open.
 */
export default function SplitLayout({ left, right, pinned = true, hidden = false, onShow, phoneFocus = false }) {
  const [pos, setPos] = useState(readPos);
  const drag = useRef(null);
  const asideRef = useRef(null);

  useEffect(() => {
    if (pinned) return undefined;
    const move = (e) => {
      const d = drag.current;
      if (!d) return;
      const x = Math.max(0, Math.min(window.innerWidth - 120, d.x0 + e.clientX - d.cx));
      const y = Math.max(0, Math.min(window.innerHeight - 60, d.y0 + e.clientY - d.cy));
      setPos({ x, y });
    };
    const up = () => {
      if (!drag.current) return;
      drag.current = null;
      setPos((p) => { try { if (p) localStorage.setItem(POS_KEY, JSON.stringify(p)); } catch { /* private mode */ } return p; });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  }, [pinned]);

  function startDrag(e) {
    if (pinned || !e.target.closest?.('.tc-drag')) return;
    const r = asideRef.current?.getBoundingClientRect();
    if (!r) return;
    e.preventDefault();
    drag.current = { cx: e.clientX, cy: e.clientY, x0: r.left, y0: r.top };
  }

  const floatStyle = !pinned && pos ? { left: `${pos.x}px`, top: `${pos.y}px`, right: 'auto' } : undefined;
  return (
    <div className={`tc-split ${pinned ? 'pinned' : 'unpinned'} ${hidden && !pinned ? 'list-hidden' : ''} ${phoneFocus ? 'phone-focus' : ''}`}>
      <div className="tc-left">{left}</div>
      <aside
        ref={asideRef}
        className={`tc-right ${pinned ? '' : 'tc-floating'}`}
        aria-label="Time card list"
        style={floatStyle}
        onPointerDown={startDrag}
      >
        <div className="tc-right-list">{right}</div>
      </aside>
      {!pinned && hidden && (
        <button type="button" className="tc-rail" onClick={onShow} aria-label="Show time card list" title="Show time card list">
          <Icon name="timecard" size={14} /><span>Time Cards</span>
        </button>
      )}
    </div>
  );
}
