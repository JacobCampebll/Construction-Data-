import { createContext, useContext, useEffect } from 'react';
import Icon from './Icon.jsx';

// A detail page can name the last crumb ("Safety › Inspections › JSA").
export const CrumbTailContext = createContext(() => {});
export function useCrumbTail(label) {
  const set = useContext(CrumbTailContext);
  useEffect(() => { set(label || null); return () => set(null); }, [label, set]);
}

// Page trail under the top bar: small icon, bold "Group / Page" path, dashed rule.
export default function Breadcrumb({ trail = [], icon, children }) {
  if (!trail.length) return null;
  return (
    <nav className="hj-breadcrumb" aria-label="Breadcrumb">
      {icon && <Icon name={icon} size={14} className="hj-breadcrumb-icon" />}
      <ol>
        {trail.map((t, i) => (
          <li key={`${t}-${i}`} aria-current={i === trail.length - 1 ? 'page' : undefined}>{t}</li>
        ))}
      </ol>
      {children && <div className="hj-breadcrumb-extra">{children}</div>}
    </nav>
  );
}
