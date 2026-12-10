import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { db, must } from '../lib/supabase.js';
import { today, addDays, niceDate } from '../lib/dates.js';
import { useLoad, ErrorNote, Status, JobPicker } from '../components/ui.jsx';
import DataGrid from '../components/hj/DataGrid.jsx';
import { Spinner } from '../components/hj/Feedback.jsx';
import { useSession } from '../lib/session.jsx';
import { fetchAll } from './reports/kit.jsx';
import { diaryRows, preview } from '../lib/diaryNotes.js';

const iso = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null);
const COLS = 'id,job_number,job_name,work_date,foreman_name,status,diary';

// Cards with a diary between two dates. RLS decides whose: a foreman sees their own, the office all.
async function loadDiaries(from, to) {
  return fetchAll(() => db.from('time_card').select(COLS).not('diary', 'is', null)
    .gte('work_date', from).lte('work_date', to).order('work_date', { ascending: false }));
}

/*
 * General Diary Notes, the first thing on the Dashboard (office) and on My Cards (foremen):
 * the newest diary entries from the last few days, with a link to the full report.
 */
export const diaryTitle = (n) => (n == null ? 'General Diary Notes' : `General Diary Notes (${n})`);

export function DiaryNotesPanel({ days = 3, max = 8, collapsible = false }) {
  const [open, setOpen] = useState(!collapsible);
  const to = today();
  const from = addDays(to, -(days - 1));
  const load = useLoad(async () => must(await db.from('time_card').select(COLS).not('diary', 'is', null)
    .gte('work_date', from).lte('work_date', to).order('work_date', { ascending: false }).limit(200)), [from, to]);
  const rows = useMemo(() => diaryRows(load.data || []), [load.data]);
  return (
    <section className={`panel diary-panel${collapsible ? ' collapsible' : ''}${open ? '' : ' closed'}`} aria-label="General diary notes">
      <div className="diary-head">
        {collapsible ? (
          <button type="button" className="diary-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
            <span className="caret">{open ? '▾' : '▸'}</span>
            <h2>{diaryTitle(load.loading ? null : rows.length)}</h2>
          </button>
        ) : <h2>General Diary Notes</h2>}
        <span className="small muted">{niceDate(from)} – {niceDate(to)}</span>
        <Link className="small" to="/diary-notes">All diary notes</Link>
      </div>
      {open && <ErrorNote error={load.error} />}
      {!open ? null : load.loading ? <Spinner /> : rows.length === 0 ? (
        <p className="muted small">No diary notes in the last {days} days.</p>
      ) : (
        <ul className="diary-list">
          {rows.slice(0, max).map((r) => (
            <li key={r.id}>
              <div className="small">
                <b>{niceDate(r.work_date)}</b> · <b>{r.job_number}</b> <span className="muted">{r.job_name}</span> · {r.foreman_name}
                {' '}<Link to={`/card/${r.card_id}`}>Open card</Link>
              </div>
              <p className="diary-text">{preview(r.diary)}</p>
            </li>
          ))}
          {rows.length > max && <li className="muted small">and {rows.length - max} more · <Link to="/diary-notes">see all</Link></li>}
        </ul>
      )}
    </section>
  );
}

export const DIARY_COLUMNS = [
  { key: 'work_date', label: 'Date', render: (r) => niceDate(r.work_date), get: (r) => r.work_date },
  { key: 'job_number', label: 'Job' },
  { key: 'job_name', label: 'Job name' },
  { key: 'foreman_name', label: 'Foreman' },
  { key: 'status', label: 'Status', render: (r) => <Status value={r.status} /> },
  { key: 'diary', label: 'Diary', render: (r) => <span className="diary-cell">{r.diary}</span> },
  { key: 'card', label: '', sortable: false, filterable: false, render: (r) => <Link to={`/card/${r.card_id}`}>Card</Link>, csv: () => '' },
];

// Reports-style page: every diary note in a date range, filterable and exportable.
export default function DiaryNotes() {
  const { isOffice } = useSession();
  const [params, setParams] = useSearchParams();
  const now = today();
  const from = iso(params.get('from')) || addDays(now, -13);
  const to = iso(params.get('to')) || now;
  const job = params.get('job') || '';
  const foreman = params.get('foreman') || '';
  const [search, setSearch] = useState(params.get('q') || '');
  const set = (patch) => {
    const next = { from, to, job, foreman, q: search, ...patch };
    setParams(Object.fromEntries(Object.entries(next).filter(([, v]) => v)));
  };
  const load = useLoad(() => loadDiaries(from, to), [from, to]);
  const rows = useMemo(() => diaryRows(load.data || [], { job, foreman, search: params.get('q') || '' }), [load.data, job, foreman, params]);
  const foremen = useMemo(() => [...new Set((load.data || []).map((c) => c.foreman_name).filter(Boolean))].sort(), [load.data]);

  return (
    <div className="page diary-page">
      <div className="page-head">
        <h1>General Diary Notes</h1>
        <div className="actions no-print"><button className="btn" onClick={() => window.print()}>Print</button></div>
      </div>
      <div className="diary-bar no-print" role="group" aria-label="Diary filters">
        <label>From <input type="date" value={from} max={to} onChange={(e) => e.target.value && set({ from: e.target.value })} /></label>
        <label>To <input type="date" value={to} min={from} max={now} onChange={(e) => e.target.value && set({ to: e.target.value })} /></label>
        <label className="grow">Job
          <JobPicker value={job ? { job_number: job, job_name: '' } : null} onChange={(j) => set({ job: j.job_number })} placeholder="All jobs" />
        </label>
        {isOffice && (
          <label>Foreman
            <select aria-label="Foreman" value={foreman} onChange={(e) => set({ foreman: e.target.value })}>
              <option value="">All foremen</option>
              {foremen.map((f) => <option key={f}>{f}</option>)}
            </select>
          </label>
        )}
        <label className="grow">Search
          <input type="search" aria-label="Search diary" value={search} placeholder="Words in the diary"
            onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') set({ q: search }); }} onBlur={() => set({ q: search })} />
        </label>
        {(job || foreman || params.get('q')) && <button type="button" className="hj-link-btn" onClick={() => { setSearch(''); setParams({ from, to }); }}>Clear</button>}
      </div>
      <p className="small muted">{rows.length} card diar{rows.length === 1 ? 'y' : 'ies'}, {niceDate(from)} – {niceDate(to)}. {isOffice ? 'All foremen.' : 'Your cards.'} Export to Excel downloads exactly what is listed.</p>
      <ErrorNote error={load.error} />
      <DataGrid columns={DIARY_COLUMNS} rows={rows} rowKey="id" loading={load.loading} exportName={`diary_notes_${from}_${to}`} emptyText="No diary notes for this filter." className="diary-grid" />
    </div>
  );
}
