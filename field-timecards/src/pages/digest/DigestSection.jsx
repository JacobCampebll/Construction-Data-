import { useSyncExternalStore } from 'react';
import Icon from '../../components/hj/Icon.jsx';
import { pushPref, pullPrefs } from '../../lib/userPrefs.js';

// Collapsed section types ("safety", "diary", …), kept for the browser session and saved to
// user_pref so the choice follows the user to another device (lib/userPrefs.js). Collapsing one
// Safety section collapses every Safety section on the page.
const KEY = 'hj:digest-collapsed';
const ss = () => (typeof sessionStorage === 'undefined' ? null : sessionStorage);
let state = (() => { try { return JSON.parse(ss()?.getItem(KEY) || '{}') || {}; } catch { return {}; } })();
const subs = new Set();
const tell = () => subs.forEach((f) => f());
export function setCollapsed(type, on) {
  state = { ...state, [type]: on };
  try { ss()?.setItem(KEY, JSON.stringify(state)); } catch { /* private mode */ }
  pushPref(KEY, state);
  tell();
}
// The saved choice from another device fills in only when this session has none yet.
let fetched = false;
function fetchSaved() {
  if (fetched) return;
  fetched = true;
  pullPrefs().then((v) => {
    const saved = v?.[KEY];
    if (saved && typeof saved === 'object' && !Object.keys(state).length) { state = { ...saved }; tell(); }
  }, () => {});
}
const subscribe = (f) => { fetchSaved(); subs.add(f); return () => subs.delete(f); };
export const useCollapsed = (type) => useSyncExternalStore(subscribe, () => Boolean(state[type]), () => false);

/*
 * One timeline row: icon on the line, a header bar (title, extra text, ^ chevron) and a body.
 * type: the section kind the collapse state is shared by.
 */
export default function DigestSection({ type, icon, title, extra, children, className = '' }) {
  const collapsed = useCollapsed(type);
  return (
    <section className={`dg-tl-row dg-sec dg-sec-${type} ${collapsed ? 'is-collapsed' : ''} ${className}`.trim()}>
      <span className="dg-tl-icon" aria-hidden="true"><Icon name={icon} size={14} /></span>
      <div className="dg-sec-main">
        <div className="dg-sec-head">
          <span className="dg-sec-title">{title}</span>
          {extra && <span className="dg-sec-extra">{extra}</span>}
          <button type="button" className="dg-chev" aria-expanded={!collapsed} aria-label={`${collapsed ? 'Expand' : 'Collapse'} ${typeof title === 'string' ? title : type}`}
            onClick={() => setCollapsed(type, !collapsed)}><Icon name="up" size={12} /></button>
        </div>
        {!collapsed && <div className="dg-sec-body">{children}</div>}
      </div>
    </section>
  );
}

// A header-only timeline row (Time Card bar, "No Safety data available").
export function DigestBar({ icon, className = '', children }) {
  return (
    <div className={`dg-tl-row dg-bar ${className}`.trim()}>
      <span className="dg-tl-icon" aria-hidden="true"><Icon name={icon} size={14} /></span>
      <div className="dg-sec-main"><div className="dg-sec-head">{children}</div></div>
    </div>
  );
}
