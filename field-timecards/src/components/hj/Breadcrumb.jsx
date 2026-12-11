import { createContext, useContext, useEffect } from 'react';
import { Link } from 'react-router-dom';
import Icon from './Icon.jsx';

// A detail page can name the last crumb ("Safety › Inspections › JSA").
export const CrumbTailContext = createContext(() => {});
export function useCrumbTail(label) {
  const set = useContext(CrumbTailContext);
  useEffect(() => { set(label || null); return () => set(null); }, [label, set]);
}

// Page trail under the top bar: small icon, bold "Group / Page" path, dashed rule.
// A crumb is a label or { label, to }: parents that are pages are links (Setup / Jobs / Job List / 100100).
export default function Breadcrumb({ trail = [], icon, children }) {
  if (!trail.length) return null;
  return (
    <nav className="hj-breadcrumb" aria-label="Breadcrumb">
      {icon && <Icon name={icon} size={14} className="hj-breadcrumb-icon" />}
      <ol>
        {trail.map((t, i) => {
          const label = typeof t === 'object' && t ? t.label : t;
          const last = i === trail.length - 1;
          return (
            <li key={`${label}-${i}`} aria-current={last ? 'page' : undefined}>
              {!last && t?.to ? <Link to={t.to}>{label}</Link> : label}
            </li>
          );
        })}
      </ol>
      {children && <div className="hj-breadcrumb-extra">{children}</div>}
    </nav>
  );
}
