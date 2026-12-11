import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { db, must, friendly } from '../lib/supabase.js';
import { useMyCapabilities } from '../lib/capabilities.js';
import { niceDate, today } from '../lib/dates.js';
import { useLoad, ErrorNote, JobPicker } from '../components/ui.jsx';
import DataGrid from '../components/hj/DataGrid.jsx';
import { Spinner } from '../components/hj/Feedback.jsx';
import {
  JOB_NOTE_KINDS, NOTE_SEVERITIES, label, bannerNotes, validateLocation, locationRow, mapsLink,
} from '../lib/safety.js';

export const JOB_SETUP_TABS = [
  ['notes', 'Notes & Safety'],
  ['locations', 'Locations'],
  ['crew', 'Budgeted Crew'],
];

const blank = (v) => (String(v ?? '').trim() || null);

function Select({ value, onChange, options, ...p }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} {...p}>
      {options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
    </select>
  );
}

// ---------------------------------------------------------------------------
// Job notes, including high-risk safety requirements shown as a banner on cards.
// ---------------------------------------------------------------------------
const EMPTY_NOTE = { kind: 'general', title: '', body: '', severity: 'info', show_banner: false, starts_on: '', ends_on: '', budgeted_crew_size: '' };

export function NotesTab({ job, canWrite }) {
  const [edit, setEdit] = useState(null);
  const [showOld, setShowOld] = useState(false);
  const [err, setErr] = useState('');
  const list = useLoad(async () => must(await db.from('job_note').select('*').eq('job_number', job).order('created_at', { ascending: false })), [job]);
  const rows = (list.data || []).filter((n) => showOld || n.active);
  const onCards = bannerNotes(list.data, today());

  async function save() {
    setErr('');
    if (!edit.title.trim()) { setErr('Give the note a title.'); return; }
    if (edit.starts_on && edit.ends_on && edit.ends_on < edit.starts_on) { setErr('The end date is before the start date.'); return; }
    const crew = edit.budgeted_crew_size === '' || edit.budgeted_crew_size == null ? null : Number(edit.budgeted_crew_size);
    if (crew != null && (!Number.isInteger(crew) || crew < 0)) { setErr('Crew size must be a whole number.'); return; }
    const row = {
      job_number: job, kind: edit.kind, title: edit.title.trim(), body: blank(edit.body), severity: edit.severity,
      show_banner: !!edit.show_banner, starts_on: edit.starts_on || null, ends_on: edit.ends_on || null, budgeted_crew_size: crew,
    };
    const res = edit.id ? await db.from('job_note').update(row).eq('id', edit.id) : await db.from('job_note').insert(row);
    if (res.error) setErr(friendly(res.error)); else { setEdit(null); list.reload(); }
  }
  async function setActive(n, active) {
    const { error } = await db.from('job_note').update({ active }).eq('id', n.id);
    if (error) setErr(friendly(error)); else list.reload();
  }

  return (
    <>
      <section className="panel" aria-label="On today's cards">
        <h2>On today's cards for this job</h2>
        {onCards.length ? <JobNoteBannerList notes={onCards} /> : <p className="small muted">No banner notes. Tick "Show on the foreman's card" on a note to put it on every card for this job.</p>}
      </section>
      <div className="actions compact">
        {canWrite && !edit && <button className="btn primary" onClick={() => setEdit({ ...EMPTY_NOTE })}>Add note</button>}
        <label className="check"><input type="checkbox" checked={showOld} onChange={(e) => setShowOld(e.target.checked)} /> Show inactive notes</label>
      </div>
      {edit && (
        <section className="panel stack sf-form" aria-label={edit.id ? 'Edit note' : 'Add note'}>
          <h2>{edit.id ? 'Edit note' : 'Add note'}</h2>
          <div className="sf-row">
            <label>Kind <Select value={edit.kind} onChange={(v) => setEdit({ ...edit, kind: v, ...(v === 'high_risk_area' && edit.severity === 'info' ? { severity: 'danger', show_banner: true } : {}) })} options={JOB_NOTE_KINDS} aria-label="Kind" /></label>
            <label>Level <Select value={edit.severity} onChange={(v) => setEdit({ ...edit, severity: v })} options={NOTE_SEVERITIES} aria-label="Level" /></label>
            <label className="grow">Title <input value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} placeholder="Overhead power lines at Sta. 120+00" /></label>
          </div>
          <label>Details <textarea rows={3} value={edit.body || ''} onChange={(e) => setEdit({ ...edit, body: e.target.value })} /></label>
          <div className="sf-row">
            <label>From <input type="date" value={edit.starts_on || ''} onChange={(e) => setEdit({ ...edit, starts_on: e.target.value })} /></label>
            <label>To <input type="date" value={edit.ends_on || ''} onChange={(e) => setEdit({ ...edit, ends_on: e.target.value })} /></label>
            {(edit.kind === 'budget' || edit.kind === 'estimate') && (
              <label>Budgeted crew size <input type="number" min="0" step="1" value={edit.budgeted_crew_size ?? ''} onChange={(e) => setEdit({ ...edit, budgeted_crew_size: e.target.value })} /></label>
            )}
          </div>
          <label className="check"><input type="checkbox" checked={!!edit.show_banner} onChange={(e) => setEdit({ ...edit, show_banner: e.target.checked })} /> Show on the foreman's card for this job</label>
          <ErrorNote error={err} />
          <div className="actions"><button className="btn primary" onClick={save}>Save</button><button className="btn" onClick={() => { setEdit(null); setErr(''); }}>Cancel</button></div>
        </section>
      )}
      {!edit && <ErrorNote error={err} />}
      <ErrorNote error={list.error} />
      {list.loading ? <Spinner /> : !rows.length ? <p className="muted">No notes for this job.</p> : (
        <ul className="sf-feed">
          {rows.map((n) => (
            <li key={n.id} className={`panel sf-item js-note js-${n.severity}${n.active ? '' : ' js-inactive'}`}>
              <div className="sf-item-head">
                <span className="tag">{label(JOB_NOTE_KINDS, n.kind)}</span>
                <b>{n.title}</b>
                {n.show_banner && <span className="tag warn">On cards</span>}
                {!n.active && <span className="tag">Inactive</span>}
              </div>
              {n.body && <p className="sf-body">{n.body}</p>}
              <p className="small muted">
                {label(NOTE_SEVERITIES, n.severity)}
                {n.starts_on || n.ends_on ? ` · ${n.starts_on ? niceDate(n.starts_on) : '…'} to ${n.ends_on ? niceDate(n.ends_on) : '…'}` : ''}
                {n.budgeted_crew_size != null ? ` · Budgeted crew ${n.budgeted_crew_size}` : ''}
                {n.created_by ? ` · ${n.created_by}` : ''}
              </p>
              {canWrite && (
                <div className="actions">
                  <button type="button" className="hj-link-btn" onClick={() => setEdit({ ...EMPTY_NOTE, ...n })}>Edit</button>
                  <button type="button" className="hj-link-btn" onClick={() => setActive(n, !n.active)}>{n.active ? 'Make inactive' : 'Make active'}</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function JobNoteBannerList({ notes }) {
  return (
    <div className="js-banners">
      {notes.map((n) => (
        <div key={n.id} className={`banner js-banner js-${n.severity}`} role={n.severity === 'danger' ? 'alert' : 'note'}>
          <b>{n.title}</b>{n.body ? ` · ${n.body}` : ''}
        </div>
      ))}
    </div>
  );
}

// On a time card: banner notes for the card's job and date.
export function JobNotesBanner({ job, date }) {
  const list = useLoad(async () => (job
    ? must(await db.from('job_note').select('id,title,body,severity,show_banner,active,starts_on,ends_on').eq('job_number', job).eq('active', true).eq('show_banner', true))
    : []), [job]);
  const notes = bannerNotes(list.data, date);
  if (!notes.length) return null;
  return <JobNoteBannerList notes={notes} />;
}

// ---------------------------------------------------------------------------
// Job and phase locations.
// ---------------------------------------------------------------------------
const EMPTY_LOC = { kind: 'job', phase_code: '', name: '', road_name: '', route_number: '', county: '', city: '', begin_mp: '', end_mp: '', latitude: '', longitude: '', maps_url: '', utility_notes: '' };

export function LocationsTab({ job, canWrite }) {
  const [edit, setEdit] = useState(null);
  const [err, setErr] = useState('');
  const list = useLoad(async () => must(await db.from('job_location').select('*').eq('job_number', job).order('sort').order('name')), [job]);
  async function save() {
    const errs = validateLocation(edit);
    if (errs.length) { setErr(errs.join(' ')); return; }
    setErr('');
    const row = locationRow(edit, job);
    const res = edit.id ? await db.from('job_location').update(row).eq('id', edit.id) : await db.from('job_location').insert(row);
    if (res.error) setErr(friendly(res.error)); else { setEdit(null); list.reload(); }
  }
  async function remove(l) {
    if (!window.confirm(`Delete location ${l.name}?`)) return;
    const { error } = await db.from('job_location').delete().eq('id', l.id);
    if (error) setErr(friendly(error)); else list.reload();
  }
  const set = (k) => (e) => setEdit({ ...edit, [k]: e.target.value });
  const cols = [
    { key: 'name', label: 'Name' },
    { key: 'kind', label: 'For', get: (r) => (r.kind === 'phase' ? `Phase ${r.phase_code}` : 'Whole job') },
    { key: 'road', label: 'Road', get: (r) => [r.route_number, r.road_name].filter(Boolean).join(' ') },
    { key: 'place', label: 'County / city', get: (r) => [r.county, r.city].filter(Boolean).join(' / ') },
    { key: 'mp', label: 'Milepoints', get: (r) => (r.begin_mp != null || r.end_mp != null ? `${r.begin_mp ?? ''} to ${r.end_mp ?? ''}` : '') },
    { key: 'map', label: 'Map', render: (r) => (mapsLink(r) ? <a href={mapsLink(r)} target="_blank" rel="noopener noreferrer">Open map</a> : ''), get: (r) => mapsLink(r) || '' },
    { key: 'utility_notes', label: 'Utilities' },
    ...(canWrite ? [{ key: 'act', label: '', get: () => '', render: (r) => (
      <span className="actions">
        <button type="button" className="hj-link-btn" onClick={() => setEdit({ ...EMPTY_LOC, ...Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v ?? ''])) })}>Edit</button>
        <button type="button" className="hj-link-btn" onClick={() => remove(r)}>Delete</button>
      </span>
    ) }] : []),
  ];
  return (
    <>
      <div className="actions compact">{canWrite && !edit && <button className="btn primary" onClick={() => setEdit({ ...EMPTY_LOC })}>Add location</button>}</div>
      {edit && (
        <section className="panel stack sf-form" aria-label={edit.id ? 'Edit location' : 'Add location'}>
          <h2>{edit.id ? 'Edit location' : 'Add location'}</h2>
          <div className="sf-row">
            <label>For <Select value={edit.kind} onChange={(v) => setEdit({ ...edit, kind: v })} options={[['job', 'Whole job'], ['phase', 'One phase']]} aria-label="For" /></label>
            {edit.kind === 'phase' && <label>Phase code <input value={edit.phase_code} onChange={set('phase_code')} /></label>}
            <label className="grow">Name <input value={edit.name} onChange={set('name')} placeholder="KY 9 northbound" /></label>
          </div>
          <div className="sf-row">
            <label>Route <input value={edit.route_number} onChange={set('route_number')} placeholder="KY 9" /></label>
            <label className="grow">Road / street <input value={edit.road_name} onChange={set('road_name')} /></label>
            <label>County <input value={edit.county} onChange={set('county')} /></label>
            <label>City <input value={edit.city} onChange={set('city')} /></label>
          </div>
          <div className="sf-row">
            <label>Begin MP <input type="number" step="0.001" value={edit.begin_mp} onChange={set('begin_mp')} /></label>
            <label>End MP <input type="number" step="0.001" value={edit.end_mp} onChange={set('end_mp')} /></label>
            <label>Latitude <input type="number" step="any" value={edit.latitude} onChange={set('latitude')} /></label>
            <label>Longitude <input type="number" step="any" value={edit.longitude} onChange={set('longitude')} /></label>
          </div>
          <label>Maps link <input type="url" value={edit.maps_url} onChange={set('maps_url')} placeholder="https://" /></label>
          <label>Utility notes <textarea rows={2} value={edit.utility_notes} onChange={set('utility_notes')} placeholder="Gas main along the east shoulder; call 811 ticket #…" /></label>
          <ErrorNote error={err} />
          <div className="actions"><button className="btn primary" onClick={save}>Save</button><button className="btn" onClick={() => { setEdit(null); setErr(''); }}>Cancel</button></div>
        </section>
      )}
      {!edit && <ErrorNote error={err} />}
      <ErrorNote error={list.error} />
      {list.loading ? <Spinner /> : <DataGrid columns={cols} rows={list.data || []} rowKey="id" exportName={`locations_${job}`} emptyText="No locations for this job" />}
    </>
  );
}

// ---------------------------------------------------------------------------
// Budgeted crew: head count by pay class or equipment category.
// ---------------------------------------------------------------------------
export function CrewTab({ job, canWrite }) {
  const [f, setF] = useState({ by: 'pay_class', pay_class_id: '', equipment_category: '', cost_code: '', head_count: '' });
  const [err, setErr] = useState('');
  const refs = useLoad(async () => {
    const [pc, eq, cc] = await Promise.all([
      db.from('pay_class').select('id,code,description').eq('active', true).order('code').then(must),
      db.from('equipment').select('category').eq('active', true).limit(5000).then(must),
      db.from('cost_code').select('code,description').eq('job_number', job).eq('active', true).order('code').then(must),
    ]);
    const cats = [...new Set((eq || []).map((e) => e.category).filter(Boolean))].sort();
    return { payClasses: pc || [], cats, codes: cc || [] };
  }, [job]);
  const list = useLoad(async () => must(await db.from('budget_crew').select('*').eq('job_number', job).order('cost_code', { nullsFirst: true })), [job]);
  const pcName = (id) => {
    const p = (refs.data?.payClasses || []).find((x) => x.id === id);
    return p ? `${p.code}${p.description ? ` ${p.description}` : ''}` : '';
  };
  async function add(e) {
    e.preventDefault();
    setErr('');
    const n = Number(f.head_count);
    if (f.head_count === '' || Number.isNaN(n) || n < 0) { setErr('Enter a head count of 0 or more.'); return; }
    if (f.by === 'pay_class' && !f.pay_class_id) { setErr('Pick a pay class.'); return; }
    if (f.by === 'equipment' && !f.equipment_category.trim()) { setErr('Pick or type an equipment category.'); return; }
    const { error } = await db.from('budget_crew').insert({
      job_number: job, cost_code: f.cost_code || null, head_count: n,
      pay_class_id: f.by === 'pay_class' ? f.pay_class_id : null,
      equipment_category: f.by === 'equipment' ? f.equipment_category.trim() : null,
    });
    if (error) setErr(friendly(error)); else { setF({ ...f, head_count: '' }); list.reload(); }
  }
  async function remove(r) {
    const { error } = await db.from('budget_crew').delete().eq('id', r.id);
    if (error) setErr(friendly(error)); else list.reload();
  }
  const rows = list.data || [];
  const people = rows.filter((r) => r.pay_class_id).reduce((s, r) => s + Number(r.head_count || 0), 0);
  const units = rows.filter((r) => !r.pay_class_id).reduce((s, r) => s + Number(r.head_count || 0), 0);
  const cols = [
    { key: 'cost_code', label: 'Cost code', get: (r) => r.cost_code || 'Whole job' },
    { key: 'what', label: 'Pay class / equipment', get: (r) => (r.pay_class_id ? pcName(r.pay_class_id) : `Equipment: ${r.equipment_category}`) },
    { key: 'head_count', label: 'Count', num: true },
    { key: 'source', label: 'Source' },
    ...(canWrite ? [{ key: 'del', label: '', get: () => '', render: (r) => <button type="button" className="hj-link-btn" onClick={() => remove(r)}>Delete</button> }] : []),
  ];
  return (
    <>
      <div className="stats live-stats">
        <div className="stat"><b>{people}</b><span>Budgeted people</span></div>
        <div className="stat"><b>{units}</b><span>Budgeted equipment</span></div>
      </div>
      {canWrite && (
        <form className="panel sf-row sf-form" onSubmit={add} aria-label="Add budgeted crew">
          <label>By <Select value={f.by} onChange={(v) => setF({ ...f, by: v })} options={[['pay_class', 'Pay class'], ['equipment', 'Equipment category']]} aria-label="By" /></label>
          {f.by === 'pay_class' ? (
            <label className="grow">Pay class
              <select value={f.pay_class_id} onChange={(e) => setF({ ...f, pay_class_id: e.target.value })}>
                <option value="">Pick…</option>
                {(refs.data?.payClasses || []).map((p) => <option key={p.id} value={p.id}>{p.code} {p.description}</option>)}
              </select>
            </label>
          ) : (
            <label className="grow">Equipment category
              <input list="js-cats" value={f.equipment_category} onChange={(e) => setF({ ...f, equipment_category: e.target.value })} />
              <datalist id="js-cats">{(refs.data?.cats || []).map((c) => <option key={c} value={c} />)}</datalist>
            </label>
          )}
          <label>Cost code
            <select value={f.cost_code} onChange={(e) => setF({ ...f, cost_code: e.target.value })}>
              <option value="">Whole job</option>
              {(refs.data?.codes || []).map((c) => <option key={c.code} value={c.code}>{c.code} {c.description}</option>)}
            </select>
          </label>
          <label>Count <input type="number" min="0" step="0.5" value={f.head_count} onChange={(e) => setF({ ...f, head_count: e.target.value })} className="js-count" /></label>
          <button className="btn primary">Add</button>
        </form>
      )}
      <ErrorNote error={err || list.error || refs.error} />
      {list.loading ? <Spinner /> : <DataGrid columns={cols} rows={rows} rowKey="id" exportName={`budget_crew_${job}`} emptyText="No budgeted crew for this job" />}
      <p className="small muted">The crew-makeup alert that compares this to each day's card comes in a later step.</p>
    </>
  );
}

const TAB_BODY = { notes: NotesTab, locations: LocationsTab, crew: CrewTab };

// /job-setup?job=…&tab=…
export default function JobSetup() {
  const [params, setParams] = useSearchParams();
  const me = useMyCapabilities();
  const jobNo = params.get('job') || '';
  const tab = TAB_BODY[params.get('tab')] ? params.get('tab') : 'notes';
  const job = jobNo ? { job_number: jobNo, job_name: params.get('name') || '' } : null;
  const Body = TAB_BODY[tab];
  const canWrite = tab === 'notes' ? me.isOffice || me.isSafety : me.isOffice;
  const keep = (extra) => ({ ...(jobNo ? { job: jobNo } : {}), ...(params.get('name') ? { name: params.get('name') } : {}), ...extra });
  return (
    <div className="page js-page">
      <div className="page-head"><h1>Job Setup{job ? ` · ${job.job_number}` : ''}</h1></div>
      <div className="live-bar" role="group" aria-label="Job">
        <label className="grow">Job
          <JobPicker value={job} onChange={(j) => setParams({ job: j.job_number, ...(j.job_name ? { name: j.job_name } : {}), tab })} placeholder="Pick a job" />
        </label>
      </div>
      {!job ? <section className="panel"><p className="muted">Pick a job to see its notes, safety requirements, locations and budgeted crew.</p></section> : (
        <>
          {job.job_name && <p className="small muted">{job.job_name}</p>}
          <div className="hj-tabs" role="tablist" aria-label="Job setup">
            {JOB_SETUP_TABS.map(([k, l]) => (
              <Link key={k} role="tab" aria-selected={k === tab} className={k === tab ? 'on' : ''} to={`/job-setup?${new URLSearchParams(keep({ tab: k }))}`}>{l}</Link>
            ))}
          </div>
          {me.loading ? <Spinner /> : <Body key={`${tab}-${jobNo}`} job={jobNo} canWrite={canWrite} />}
          {!canWrite && !me.loading && <p className="small muted">{tab === 'notes' ? 'Office and safety edit job notes.' : 'The office edits this.'}</p>}
        </>
      )}
    </div>
  );
}
