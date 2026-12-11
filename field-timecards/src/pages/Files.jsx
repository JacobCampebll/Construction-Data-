import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { db, friendly } from '../lib/supabase.js';
import { useSession } from '../lib/session.jsx';
import { niceDate, niceTime, addDays, today } from '../lib/dates.js';
import { callFn, fileSize } from '../lib/files.js';
import { JobPicker, ErrorNote, Modal } from '../components/ui.jsx';
import { Spinner } from '../components/hj/Feedback.jsx';
import DataGrid from '../components/hj/DataGrid.jsx';
import FilterPanel, { presetRange } from '../components/hj/FilterPanel.jsx';
import Icon from '../components/hj/Icon.jsx';
import { sec, useForemen } from './reports/panel.jsx';

const CATEGORIES = ['Plans', 'Specs', 'Permits', 'Traffic control', 'Safety', 'Submittals', 'Other'];

const ALL = { job_number: 'all', job_name: 'All jobs' };
const isAll = (j) => j?.job_number === 'all';
const dayOf = (ts) => String(ts || '').slice(0, 10);
const isPdf = (d) => /pdf/i.test(d.content_type || '') || /\.pdf$/i.test(d.name || d.file_name || '');

/*
 * Rows for the Photos & Docs grid: one row per card with photos, and one per PDF document.
 * f: { from, to, foreman, types: ['photos', 'pdf'] }
 */
export function photoDocRows(photos = [], docs = [], f = {}) {
  const types = f.types || ['photos', 'pdf'];
  const who = String(f.foreman || '').trim().toLowerCase();
  const rows = [];
  if (types.includes('photos')) {
    const byCard = new Map();
    for (const p of photos) {
      if (who && !String(p.foreman_name || '').toLowerCase().includes(who)) continue;
      let r = byCard.get(p.card_id);
      if (!r) byCard.set(p.card_id, (r = { id: `card-${p.card_id}`, kind: 'photos', card_id: p.card_id, date: p.work_date, job_number: p.job_number, job_name: p.job_name || '', foreman: p.foreman_name || '', photos: [], notes: [] }));
      r.photos.push(p);
      if (p.caption) r.notes.push(p.caption);
    }
    rows.push(...byCard.values());
  }
  if (types.includes('pdf')) {
    for (const d of docs) {
      const day = dayOf(d.created_at);
      if (!isPdf(d) || (f.from && day < f.from) || (f.to && day > f.to)) continue;
      if (who && !String(d.uploaded_by || '').toLowerCase().includes(who)) continue;
      rows.push({ id: `doc-${d.id}`, kind: 'pdf', doc: d, date: day, job_number: d.job_number, job_name: d.job_name || '', foreman: d.uploaded_by || '', photos: [], notes: [d.name, d.note].filter(Boolean) });
    }
  }
  return rows.sort((a, b) => (b.date || '').localeCompare(a.date || '') || String(a.job_number).localeCompare(String(b.job_number)));
}

export const FILE_TYPES = [['photos', 'Photos'], ['pdf', 'PDF']];

// Tags section: keep rows whose job is in `jobs` (a Set), or every row when jobs is null.
export const rowsForJobs = (rows, jobs) => (jobs ? rows.filter((r) => jobs.has(String(r.job_number))) : rows);

// Jobs that carry a transaction tag on any of their cost codes (Setup → Cost Codes).
async function jobsWithTag(tagId) {
  const links = (await db.from('cost_code_tag').select('cost_code_id').eq('tag_id', tagId).limit(5000)).data || [];
  if (!links.length) return new Set();
  const codes = (await db.from('cost_code').select('job_number').in('id', links.map((l) => l.cost_code_id)).limit(5000)).data || [];
  return new Set(codes.map((c) => String(c.job_number)));
}

function useTags() {
  const [tags, setTags] = useState([]);
  useEffect(() => {
    let live = true;
    db.from('tag').select('id,name').order('name').then(({ data }) => { if (live) setTags(data || []); }, () => {});
    return () => { live = false; };
  }, []);
  return tags;
}

// Photos & Docs: every job's card photos and PDF documents in one grid, plus the job document library.
export default function Files() {
  const [params, setParams] = useSearchParams();
  const { isOffice, weekStart } = useSession();
  const tab = params.get('t') === 'docs' ? 'docs' : 'photos';
  const jobParam = params.get('job');
  const [job, setJob] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [tick, setTick] = useState(0);
  const foremen = useForemen();
  const [v, setV] = useState(() => ({
    date: { preset: 'last30', ...presetRange('last30', today(), weekStart ?? 1) },
    jobs: jobParam && jobParam !== 'all' ? 'custom' : 'all',
    job: jobParam && jobParam !== 'all' ? { job_number: jobParam, job_name: '' } : null,
    foremen: 'all', foreman: '', types: ['photos', 'pdf'], tags: 'all', tagId: '',
  }));

  useEffect(() => {
    if (!jobParam || jobParam === 'all') { setJob(jobParam === 'all' ? ALL : null); return; }
    let live = true;
    setJob((cur) => (cur?.job_number === jobParam ? cur : { job_number: jobParam, job_name: '' }));
    db.from('v_jobs').select('job_number,job_name').eq('job_number', jobParam).maybeSingle()
      .then(({ data }) => { if (live && data) setJob(data); });
    return () => { live = false; };
  }, [jobParam]);

  const setTab = (t) => setParams(jobParam ? { job: jobParam, t } : { t });
  const pickJob = (j) => setParams({ job: j.job_number, t: 'docs' });

  return (
    <div className="page">
      {/* The breadcrumb already says Photos & Docs, so no page title (HeavyJob 03). */}
      <div className="pd-top">
        {isOffice && <button type="button" className="btn hj-btn run pd-upload" onClick={() => setUploading(true)}><Icon name="plus" size={13} />UPLOAD FILES</button>}
      </div>
      {tab === 'photos' ? <PhotoGrid v={v} setV={setV} foremen={foremen} weekStart={weekStart ?? 1} tick={tick} tabs={<PdTabs tab={tab} setTab={setTab} />} /> : (
        <section className="panel stack">
          <PdTabs tab={tab} setTab={setTab} />
          <div className="filter-row">
            <label className="grow">Job<JobPicker value={isAll(job) ? null : job} onChange={pickJob} autoFocus={!job} placeholder={isAll(job) ? 'All jobs (type to pick one)' : undefined} /></label>
            <button className={`btn${isAll(job) ? ' primary' : ''}`} onClick={() => pickJob(ALL)}>All jobs</button>
          </div>
          {!job ? <p className="muted">Pick a job, or choose All jobs.</p> : <Docs job={job} key={`${job.job_number}-${tick}`} />}
        </section>
      )}
      {uploading && <AddDocs job={job && !isAll(job) ? job : null} onClose={() => setUploading(false)} onDone={() => { setUploading(false); setTick((n) => n + 1); }} />}
    </div>
  );
}

// Secondary tabs inside the grid card: the photo grid, or the per-job document library.
function PdTabs({ tab, setTab }) {
  return (
    <div className="hj-tabs pd-tabs" role="tablist" aria-label="Photos and documents">
      <button role="tab" aria-selected={tab === 'photos'} className={tab === 'photos' ? 'on' : ''} onClick={() => setTab('photos')}>Photos & Files</button>
      <button role="tab" aria-selected={tab === 'docs'} className={tab === 'docs' ? 'on' : ''} onClick={() => setTab('docs')}>Job Documents</button>
    </div>
  );
}

function PhotoGrid({ v, setV, foremen, weekStart, tick, tabs }) {
  const tags = useTags();
  const [tagJobs, setTagJobs] = useState(null);
  const [open, setOpen] = useState(false);
  const [photos, setPhotos] = useState(null);
  const [docs, setDocs] = useState([]);
  const [err, setErr] = useState('');
  const [big, setBig] = useState(null);
  const from = v.date?.from || addDays(today(), -6);
  const to = v.date?.to || today();
  const jobNo = v.jobs === 'custom' && v.job?.job_number ? v.job.job_number : 'all';
  const foreman = v.foremen === 'custom' ? v.foreman : '';
  const types = v.types?.length ? v.types : [];

  useEffect(() => {
    let live = true;
    setPhotos(null); setErr('');
    const wantPhotos = types.includes('photos');
    const wantPdf = types.includes('pdf');
    Promise.all([
      wantPhotos ? callFn('photos', 'GET', `?job_number=${encodeURIComponent(jobNo)}&from=${from}&to=${to}`).then((r) => {
        if (!Array.isArray(r.photos)) throw new Error('The photo service sent an unexpected answer. Try again.');
        return r.photos;
      }) : Promise.resolve([]),
      wantPdf ? callFn('docs', 'GET', `?job_number=${encodeURIComponent(jobNo)}`).then((r) => (Array.isArray(r.docs) ? r.docs : [])) : Promise.resolve([]),
    ]).then(([p, d]) => { if (live) { setPhotos(p); setDocs(d); } })
      .catch((e) => { if (live) { setErr(e.message); setPhotos([]); setDocs([]); } });
    return () => { live = false; };
  }, [jobNo, from, to, types.join(','), tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const tagId = v.tags === 'custom' ? v.tagId : '';
  useEffect(() => {
    if (!tagId) { setTagJobs(null); return undefined; }
    let live = true;
    jobsWithTag(tagId).then((s) => live && setTagJobs(s), (e) => live && setErr(friendly(e)));
    return () => { live = false; };
  }, [tagId]);
  const rows = useMemo(() => rowsForJobs(photoDocRows(photos || [], docs, { from, to, foreman, types }), tagJobs), [photos, docs, from, to, foreman, types.join(','), tagJobs]); // eslint-disable-line react-hooks/exhaustive-deps
  const columns = [
    { key: 'date', label: 'Date', render: (r) => niceDate(r.date) },
    { key: 'job_number', label: 'Job Code' },
    { key: 'job_name', label: 'Job Description' },
    { key: 'foreman', label: 'Foreman' },
    {
      key: 'photos', label: 'Photos', sortable: false, filterable: false,
      get: (r) => (r.kind === 'pdf' ? r.doc.name : r.photos.length),
      csv: (r) => (r.kind === 'pdf' ? r.doc.name : `${r.photos.length} photo${r.photos.length === 1 ? '' : 's'}`),
      render: (r) => (r.kind === 'pdf'
        ? <a className="pd-file" href={r.doc.url} target="_blank" rel="noreferrer"><Icon name="file" size={14} />PDF</a>
        : (
          <span className="pd-thumbs">
            {r.photos.slice(0, 8).map((p) => (
              <button key={p.id} type="button" onClick={() => setBig(p)} title={p.caption || 'Open photo'}><img src={p.url} alt={p.caption || 'Job photo'} loading="lazy" /></button>
            ))}
            {r.photos.length > 8 && <Link className="small" to={`/card/${r.card_id}`}>+{r.photos.length - 8} more</Link>}
          </span>
        )),
    },
    { key: 'notes', label: 'Notes', get: (r) => r.notes.join('; '), render: (r) => (r.kind === 'photos' ? <>{r.notes.join('; ')} <Link className="small" to={`/card/${r.card_id}`}>card</Link></> : r.notes.join(' · ')) },
  ];
  const tagSection = {
    key: 'tags', label: 'Tags', icon: 'options', type: 'radio',
    options: [['all', 'All'], ['custom', 'Transaction Tag']],
    renderCustom: (d, set) => (
      <select aria-label="Transaction tag" value={d.tagId || ''} onChange={(e) => set('tagId', e.target.value)}>
        <option value="">Choose a tag…</option>
        {tags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
    ),
  };

  return (
    <section className="panel stack">
      {/* HeavyJob keeps the filters behind the orange handle only; no summary line. */}
      <FilterPanel
        title="Filters" value={v} onApply={setV} open={open} onOpenChange={setOpen} weekStart={weekStart}
        sections={[sec.date(), sec.jobs({ options: [['all', 'All active jobs'], ['custom', 'Custom']] }), sec.foremen(foremen), tagSection, { key: 'types', label: 'File Type', icon: 'file', type: 'checks', options: FILE_TYPES }].filter(Boolean)}
      />
      {tabs}
      <ErrorNote error={err} />
      <DataGrid
        columns={columns} rows={rows} rowKey="id" loading={photos === null} emptyText="No photos or PDFs in this range. Change filters."
        initialSort={{ key: 'date', dir: 'desc' }} exportName={`photos_docs_${from}_${to}`}
        paging={rows.length > 50 ? { pageSize: 25, sizes: [25, 50, 100] } : false}
      />
      {photos && photos.length === 500 && <p className="small muted">Showing the first 500 photos; narrow the dates to see the rest.</p>}
      {big && (
        <Modal title={`${big.job_number} · ${niceDate(big.work_date)} · ${big.foreman_name}`} onClose={() => setBig(null)} wide>
          <img src={big.url} alt={big.caption || 'Job photo'} className="photo-big" />
          {big.caption && <p>{big.caption}</p>}
          <p className="small muted">Added {niceTime(big.created_at)}{big.uploaded_by ? ` by ${big.uploaded_by}` : ''} · <Link to={`/card/${big.card_id}`}>open the card</Link> · <a href={big.url} target="_blank" rel="noreferrer">full size</a></p>
        </Modal>
      )}
    </section>
  );
}

function Docs({ job }) {
  const { isOffice } = useSession();
  const all = isAll(job);
  const [docs, setDocs] = useState(null);
  const [err, setErr] = useState('');
  const [adding, setAdding] = useState(false);
  const [tick, setTick] = useState(0);
  const load = () => setTick((n) => n + 1);

  useEffect(() => {
    let live = true;
    setDocs(null); setErr('');
    callFn('docs', 'GET', `?job_number=${encodeURIComponent(job.job_number)}`)
      .then((r) => {
        if (!Array.isArray(r.docs)) throw new Error('The document service sent an unexpected answer. Try again.');
        if (live) setDocs(r.docs);
      })
      .catch((e) => { if (live) { setErr(e.message); setDocs([]); } });
    return () => { live = false; };
  }, [job.job_number, tick]);

  async function remove(d) {
    if (!window.confirm(`Delete "${d.name}"?`)) return;
    try { await callFn('docs', 'DELETE', `?id=${d.id}`); load(); } catch (e) { setErr(e.message); }
  }
  const groups = (docs || []).reduce((m, d) => {
    const g = all ? `${d.job_number}${d.job_name ? ` · ${d.job_name}` : ''}` : d.category || 'Other';
    (m[g] ||= []).push(d);
    return m;
  }, {});

  return (
    <div className="stack">
      {isOffice && !all && <div><button className="btn primary" onClick={() => setAdding(true)}>+ Add documents</button></div>}
      {isOffice && all && <p className="small muted">Pick one job to add documents.</p>}
      <ErrorNote error={err} />
      {docs === null ? <Spinner /> : docs.length === 0 ? (err ? null : <p className="muted">No documents on {all ? 'any job' : 'this job'} yet.{isOffice ? '' : ' The office adds them.'}</p>) : (
        Object.entries(groups).map(([g, list]) => (
          <div key={g} className="stack tight">
            <h3>{g}</h3>
            <ul className="list doc-list">
              {list.map((d) => (
                <li key={d.id}>
                  <div>
                    <a href={d.url} target="_blank" rel="noreferrer"><b>{d.name}</b></a>
                    <div className="small muted">{all && d.category ? `${d.category} · ` : ''}{fileSize(d.size_bytes)} · {niceTime(d.created_at)}{d.uploaded_by ? ` · ${d.uploaded_by}` : ''}{d.note ? ` · ${d.note}` : ''}</div>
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

export function AddDocs({ job: startJob, onClose, onDone, category: startCategory = 'Plans' }) {
  const [job, setJob] = useState(startJob);
  const [files, setFiles] = useState([]);
  const [category, setCategory] = useState(startCategory);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');

  async function go() {
    setErr('');
    if (!job) { setErr('Pick a job.'); return; }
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
    <Modal title={job ? `Upload files · ${job.job_number}` : 'Upload files'} onClose={busy ? () => {} : onClose}>
      <label>Job *<JobPicker value={job} onChange={setJob} autoFocus={!job} /></label>
      <label>Files (up to 50 MB each)<input type="file" multiple onChange={(e) => setFiles([...e.target.files])} /></label>
      <label>Kind
        <select value={category} onChange={(e) => setCategory(e.target.value)}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
      </label>
      <label>Note (optional)<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Rev 3, issued 12/1" /></label>
      {busy && <p className="small">{busy}</p>}
      <ErrorNote error={err} />
      <div className="actions">
        <button className="btn primary" disabled={!files.length || !job || !!busy} onClick={go}>Upload {files.length || ''}</button>
        <button className="btn" disabled={!!busy} onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  );
}
