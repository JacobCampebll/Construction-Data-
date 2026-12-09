import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { db, friendly } from '../lib/supabase.js';
import { useSession } from '../lib/session.jsx';
import { niceDate, niceTime, addDays, today } from '../lib/dates.js';
import { callFn, fileSize } from '../lib/files.js';
import { JobPicker, ErrorNote, Modal } from '../components/ui.jsx';

const CATEGORIES = ['Plans', 'Specs', 'Permits', 'Traffic control', 'Safety', 'Submittals', 'Other'];

// Photos from every card on a job, and the job's documents.
export default function Files() {
  const [params, setParams] = useSearchParams();
  const [job, setJob] = useState(null);
  const tab = params.get('t') === 'docs' ? 'docs' : 'photos';

  useEffect(() => {
    const j = params.get('job');
    if (j && j !== job?.job_number) {
      db.from('v_jobs').select('job_number,job_name').eq('job_number', j).maybeSingle().then(({ data }) => setJob(data || { job_number: j, job_name: '' }));
    }
  }, [params.get('job')]);

  const pickJob = (j) => { setJob(j); setParams({ job: j.job_number, t: tab }); };
  const setTab = (t) => setParams(job ? { job: job.job_number, t } : { t });

  return (
    <div className="page">
      <div className="page-head"><h1>Photos & docs</h1></div>
      <section className="panel stack">
        <label>Job<JobPicker value={job} onChange={pickJob} autoFocus={!job} /></label>
        <div className="tabs">
          <button className={tab === 'photos' ? 'on' : ''} onClick={() => setTab('photos')}>Photos</button>
          <button className={tab === 'docs' ? 'on' : ''} onClick={() => setTab('docs')}>Documents</button>
        </div>
        {!job ? <p className="muted">Pick a job.</p> : tab === 'photos' ? <Photos job={job} /> : <Docs job={job} />}
      </section>
    </div>
  );
}

function Photos({ job }) {
  const [from, setFrom] = useState(addDays(today(), -89));
  const [to, setTo] = useState(today());
  const [photos, setPhotos] = useState(null);
  const [err, setErr] = useState('');
  const [big, setBig] = useState(null);

  useEffect(() => {
    setPhotos(null); setErr('');
    callFn('photos', 'GET', `?job_number=${encodeURIComponent(job.job_number)}&from=${from}&to=${to}`)
      .then((r) => setPhotos(r.photos), (e) => { setErr(e.message); setPhotos([]); });
  }, [job.job_number, from, to]);

  const byDay = (photos || []).reduce((m, p) => ((m[p.work_date] ||= []).push(p), m), {});
  return (
    <div className="stack">
      <div className="filter-row">
        <label>From<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>To<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        {photos && <span className="muted small">{photos.length} photo{photos.length === 1 ? '' : 's'}{photos.length === 500 ? ' (first 500)' : ''}</span>}
      </div>
      <ErrorNote error={err} />
      {photos === null ? <p className="muted">Loading…</p> : photos.length === 0 ? <p className="muted">No photos on this job's cards for these dates. Photos are added on a card's Diary & photos tab.</p> : (
        Object.entries(byDay).map(([d, list]) => (
          <div key={d} className="stack tight">
            <h3>{niceDate(d)}</h3>
            <div className="photo-grid">
              {list.map((p) => (
                <button key={p.id} className="photo-tile" onClick={() => setBig(p)}>
                  <img src={p.url} alt={p.caption || 'Job photo'} loading="lazy" />
                  <span>{p.caption || p.foreman_name}</span>
                </button>
              ))}
            </div>
          </div>
        ))
      )}
      {big && (
        <Modal title={`${niceDate(big.work_date)} · ${big.foreman_name}`} onClose={() => setBig(null)} wide>
          <img src={big.url} alt={big.caption || 'Job photo'} className="photo-big" />
          {big.caption && <p>{big.caption}</p>}
          <p className="small muted">Added {niceTime(big.created_at)}{big.uploaded_by ? ` by ${big.uploaded_by}` : ''} · <Link to={`/card/${big.card_id}`}>open the card</Link> · <a href={big.url} target="_blank" rel="noreferrer">full size</a></p>
        </Modal>
      )}
    </div>
  );
}

function Docs({ job }) {
  const { isOffice } = useSession();
  const [docs, setDocs] = useState(null);
  const [err, setErr] = useState('');
  const [adding, setAdding] = useState(false);

  const load = () => callFn('docs', 'GET', `?job_number=${encodeURIComponent(job.job_number)}`).then((r) => setDocs(r.docs), (e) => { setErr(e.message); setDocs([]); });
  useEffect(() => { setDocs(null); setErr(''); load(); }, [job.job_number]);

  async function remove(d) {
    if (!window.confirm(`Delete "${d.name}"?`)) return;
    try { await callFn('docs', 'DELETE', `?id=${d.id}`); load(); } catch (e) { setErr(e.message); }
  }
  const groups = (docs || []).reduce((m, d) => ((m[d.category || 'Other'] ||= []).push(d), m), {});

  return (
    <div className="stack">
      {isOffice && <div><button className="btn primary" onClick={() => setAdding(true)}>+ Add documents</button></div>}
      <ErrorNote error={err} />
      {docs === null ? <p className="muted">Loading…</p> : docs.length === 0 ? <p className="muted">No documents on this job yet.{isOffice ? '' : ' The office adds them.'}</p> : (
        Object.entries(groups).map(([g, list]) => (
          <div key={g} className="stack tight">
            <h3>{g}</h3>
            <ul className="list doc-list">
              {list.map((d) => (
                <li key={d.id}>
                  <div>
                    <a href={d.url} target="_blank" rel="noreferrer"><b>{d.name}</b></a>
                    <div className="small muted">{fileSize(d.size_bytes)} · {niceTime(d.created_at)}{d.uploaded_by ? ` · ${d.uploaded_by}` : ''}{d.note ? ` · ${d.note}` : ''}</div>
                  </div>
                  <div className="actions">
                    <a className="btn small" href={d.download_url}>Download</a>
                    {isOffice && <button className="btn small ghost danger-text" onClick={() => remove(d)}>Delete</button>}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
      {adding && <AddDocs job={job} onClose={() => setAdding(false)} onDone={() => { setAdding(false); load(); }} />}
    </div>
  );
}

function AddDocs({ job, onClose, onDone }) {
  const [files, setFiles] = useState([]);
  const [category, setCategory] = useState('Plans');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');

  async function go() {
    setErr('');
    for (const [i, file] of files.entries()) {
      setBusy(`Uploading ${i + 1} of ${files.length}: ${file.name}`);
      try {
        const r = await callFn('docs', 'POST', '', { job_number: job.job_number, file_name: file.name, name: file.name, category, note: note || null, content_type: file.type || null, size: file.size });
        const { error } = await db.storage.from(r.bucket).uploadToSignedUrl(r.path, r.token, file, { contentType: file.type || 'application/octet-stream' });
        if (error) {
          await callFn('docs', 'DELETE', `?id=${r.doc.id}`).catch(() => {});
          throw error;
        }
      } catch (e) { setErr(`${file.name}: ${friendly(e)}`); setBusy(''); return; }
    }
    setBusy('');
    onDone();
  }

  return (
    <Modal title={`Add documents · ${job.job_number}`} onClose={busy ? () => {} : onClose}>
      <label>Files (up to 50 MB each)<input type="file" multiple onChange={(e) => setFiles([...e.target.files])} /></label>
      <label>Kind
        <select value={category} onChange={(e) => setCategory(e.target.value)}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
      </label>
      <label>Note (optional)<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Rev 3, issued 12/1" /></label>
      {busy && <p className="small">{busy}</p>}
      <ErrorNote error={err} />
      <div className="actions">
        <button className="btn primary" disabled={!files.length || !!busy} onClick={go}>Upload {files.length || ''}</button>
        <button className="btn" disabled={!!busy} onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  );
}
