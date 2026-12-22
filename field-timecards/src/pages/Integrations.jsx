import { useState } from 'react';
import { Link } from 'react-router-dom';
import Papa from 'papaparse';
import { db, must, friendly } from '../lib/supabase.js';
import { useSession } from '../lib/session.jsx';
import { useLoad, ErrorNote } from '../components/ui.jsx';
import ReferenceLinks from '../components/ReferenceLinks.jsx';
import { Spinner } from '../components/hj/Feedback.jsx';
import { download } from '../lib/csv.js';
import { readSource } from '../lib/allenData.js';
import {
  INTEGRATIONS, STATUS_TEXT, FIELD_LINKS, checkCsv, templateCsv, safeUrl, unitLink,
} from '../lib/integrations.js';

// Settings live in field.setting (members read, admins write), so no new table is needed.
function useSetting(key) {
  const load = useLoad(async () => {
    const rows = must(await db.from('setting').select('key,value').eq('key', key));
    return rows[0]?.value || {};
  }, [key]);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  async function save(value) {
    setErr(''); setOk('');
    const { error } = await db.from('setting').upsert({ key, value }, { onConflict: 'key' });
    if (error) setErr(friendly(error)); else { setOk('Saved.'); load.reload(); }
  }
  return { value: load.data, loading: load.loading, error: load.error || err, ok, save };
}

// ---------------------------------------------------------------------------
// Tools → Field Links
// ---------------------------------------------------------------------------
export function FieldLinks() {
  const { isAdmin } = useSession();
  const st = useSetting('field_links');
  const [edit, setEdit] = useState(null);
  const [unit, setUnit] = useState('');
  const links = st.value || {};
  return (
    <div className="page fl-page">
      <div className="page-head">
        <h1>Field Links</h1>
        {isAdmin && !edit && <button className="btn" onClick={() => setEdit({ ...links })}>Edit addresses</button>}
      </div>
      <p className="small muted">Other tools the field uses. Addresses are set by an admin; a link without an address is not live yet.</p>
      <ErrorNote error={st.error} />
      {st.ok && <p className="ok">{st.ok}</p>}
      {st.loading ? <Spinner /> : (
        <div className="fl-grid">
          {FIELD_LINKS.map((l) => {
            const addr = String(links[l.key] || '').trim() || l.defaultUrl || '';
            const url = safeUrl(addr);
            const href = l.unitTemplate ? unitLink(addr, unit) : url;
            return (
              <section key={l.key} className="panel fl-card" aria-label={l.name}>
                <h2>{l.name}</h2>
                <p className="small muted">{l.note}</p>
                {edit ? (
                  <label className="small">Address
                    <input type="url" aria-label={`${l.name} address`} placeholder="https://" value={edit[l.key] || ''}
                      onChange={(e) => setEdit({ ...edit, [l.key]: e.target.value })} />
                  </label>
                ) : (
                  <div className="fl-actions">
                    {l.unitTemplate && url && url.includes('{unit}') && (
                      <input aria-label="Unit number" placeholder="Unit #" value={unit} onChange={(e) => setUnit(e.target.value)} className="fl-unit" />
                    )}
                    {href ? <a className="btn primary" href={href} target="_blank" rel="noopener noreferrer">Open {l.name}</a>
                      : <span className="tag">No address yet</span>}
                    {l.internal && <Link className="btn" to={l.internal}>Plans and specs in Photos & Docs</Link>}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
      {edit && (
        <div className="actions">
          <button className="btn primary" onClick={async () => {
            const bad = Object.entries(edit).filter(([, v]) => String(v || '').trim() && !safeUrl(v));
            if (bad.length) { window.alert('Addresses must start with https:// or http://'); return; }
            await st.save(Object.fromEntries(Object.entries(edit).map(([k, v]) => [k, String(v || '').trim()])));
            setEdit(null);
          }}>Save</button>
          <button className="btn" onClick={() => setEdit(null)}>Cancel</button>
        </div>
      )}
      {!edit && (
        <div className="fl-reference-pack">
          <h2>Field References</h2>
          <ReferenceLinks />
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Setup → Integrations
// ---------------------------------------------------------------------------
function CsvCheck({ item }) {
  const [res, setRes] = useState(null);
  const [name, setName] = useState('');
  function pick(file) {
    if (!file) return;
    setName(file.name);
    Papa.parse(file, {
      header: true, skipEmptyLines: true,
      complete: (out) => setRes(checkCsv(item.csv, out.meta.fields || [], out.data || [])),
      error: (e) => setRes({ ok: false, error: e.message }),
    });
  }
  return (
    <div className="ig-csv">
      <div className="ig-csv-actions">
        <button type="button" className="hj-link-btn" onClick={() => download(`${item.key}_template.csv`, templateCsv(item.csv))}>Blank template</button>
        <label className="btn small">Check a CSV<input type="file" accept=".csv,text/csv" hidden aria-label={`Check a CSV for ${item.name}`} onChange={(e) => pick(e.target.files[0])} /></label>
        {item.importTo && <Link className="btn small" to={`/setup/${item.importTo}`}>Import in Setup</Link>}
      </div>
      {res && (
        <div className={`ig-csv-result ${res.ok ? 'ok' : 'bad'}`} role="status">
          <b>{name}</b>{' '}
          {res.error ? res.error : res.ok
            ? `looks right: ${res.rows} row${res.rows === 1 ? '' : 's'}${res.blankRequired ? `, ${res.blankRequired} with a blank required value` : ''}.`
            : res.missing.length ? `is missing ${res.missing.join(', ')}.` : 'has no rows.'}
          {res.extra?.length > 0 && <span className="muted"> Ignored columns: {res.extra.join(', ')}.</span>}
          {res.ok && !item.importTo && <span> Nothing is stored yet: the import screen for this data is not built.</span>}
        </div>
      )}
    </div>
  );
}

function MotiveNote() {
  const r = useLoad(async () => readSource(db, 'tw_vehicles', (q) => q.select('id,number,motive_vehicle_id,active').limit(1000)), []);
  if (!r.data) return null;
  const rows = r.data.rows;
  const withId = rows.filter((v) => v.motive_vehicle_id).length;
  return <p className="small">In Allen's data now: {rows.length ? `${rows.length} fleet vehicles, ${withId} with a Motive vehicle ID.` : r.data.note}</p>;
}

// Endpoint, credentials and storage notes are for IT, so only admins see them.
function TechDetails({ item }) {
  return (
    <details className="ig-tech">
      <summary className="small">Technical details (for IT)</summary>
      <p className="small"><b>Endpoint:</b> {item.endpoint}</p>
      <p className="small"><b>Credentials needed:</b> {item.credentials}</p>
      {item.storeIn && <p className="small muted">Will be stored in: {item.storeIn} (table is in the database; import screen not built yet).</p>}
      {item.csv && <p className="small muted">CSV columns: {item.csv.required.join(', ')}{item.csv.optional.length ? `; optional: ${item.csv.optional.join(', ')}` : ''}.</p>}
    </details>
  );
}

export function IntegrationsHub() {
  const { isAdmin } = useSession();
  const st = useSetting('integrations');
  const [notes, setNotes] = useState({});
  const saved = st.value || {};
  const groups = [...new Set(INTEGRATIONS.map((i) => i.group))];
  return (
    <section className="ig-hub">
      <p className="small muted">
        Outside systems for job setup, payroll, safety and equipment. None is connected yet, and nothing below shows made-up data.
        Use Blank template to see the columns a file needs, and Check a CSV before importing.
      </p>
      <ErrorNote error={st.error} />
      {st.ok && <p className="ok">{st.ok}</p>}
      {groups.map((g) => (
        <div key={g}>
          <h2 className="dash-section">{g}</h2>
          <div className="ig-grid">
            {INTEGRATIONS.filter((i) => i.group === g).map((i) => {
              const note = notes[i.key] ?? saved[i.key]?.note ?? '';
              return (
                <article key={i.key} className="panel ig-card" aria-label={i.name}>
                  <div className="ig-head">
                    <h3>{i.name}</h3>
                    <span className={`tag ig-status ig-${i.status}`}>{STATUS_TEXT[i.status]}</span>
                  </div>
                  <p className="small"><b>Feeds:</b> {i.feeds}</p>
                  {i.key === 'motive' && <MotiveNote />}
                  {i.csv && <CsvCheck item={i} />}
                  {isAdmin && <TechDetails item={i} />}
                  <label className="small ig-note">Status note (who to ask, ticket number)
                    <textarea rows={2} value={note} onChange={(e) => setNotes({ ...notes, [i.key]: e.target.value })} />
                  </label>
                  {notes[i.key] != null && notes[i.key] !== (saved[i.key]?.note ?? '') && (
                    <button type="button" className="btn small primary" onClick={() => st.save({ ...saved, [i.key]: { ...(saved[i.key] || {}), note: notes[i.key] } })}>Save note</button>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      ))}
    </section>
  );
}
