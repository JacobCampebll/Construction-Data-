import { referenceSections } from '../lib/references.js';

/*
 * The curated reference links, each opening in a new tab. field: the Field App's list style.
 * fieldLinks: the admin's Field Links addresses (adds the fueling portal once it is set).
 */
export default function ReferenceLinks({ fieldLinks = null, field = false }) {
  const sections = referenceSections(fieldLinks);
  if (field) {
    return sections.map((s) => (
      <section key={s.key} aria-label={s.title}>
        <h2 className="fa-allen-dayhead">{s.title}</h2>
        <ul className="fa-list fa-allen-list">
          {s.links.map((l) => (
            <li key={l.key}>
              <a className="fa-row" href={l.url} target="_blank" rel="noopener noreferrer">
                <span className="fa-row-label"><b>{l.name}</b><span className="fa-muted">{l.note}</span></span>
                <span className="fa-ref-open">Open</span>
              </a>
            </li>
          ))}
        </ul>
      </section>
    ));
  }
  return sections.map((s) => (
    <section key={s.key} className="fl-refs" aria-label={s.title}>
      <h3>{s.title}</h3>
      <div className="fl-grid">
        {s.links.map((l) => (
          <div key={l.key} className="panel fl-card">
            <h2>{l.name}</h2>
            <p className="small muted">{l.note}</p>
            <div className="fl-actions"><a className="btn primary" href={l.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${l.name}`}>Open</a></div>
          </div>
        ))}
      </div>
    </section>
  ));
}
