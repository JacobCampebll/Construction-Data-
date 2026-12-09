import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import FilterStrip from '../components/hj/FilterStrip.jsx';
import Icon from '../components/hj/Icon.jsx';
import { useSession } from '../lib/session.jsx';
import JobView from './dashboard/JobView.jsx';
import { DiaryNotesPanel } from './DiaryNotes.jsx';
import './dashboard/dashboard.css';
import { db, must } from '../lib/supabase.js';
import { today, addDays, niceDate, niceTime, weekStartOf } from '../lib/dates.js';
import { describe } from '../lib/audit.js';
import { Status, useLoad, ErrorNote } from '../components/ui.jsx';
import { lookupCards, CardRef } from '../lib/cardLinks.jsx';
import { n2 } from './reports/kit.jsx';
import { Spinner } from '../components/hj/Feedback.jsx';

const norm = (s) => String(s || '').toLowerCase();

export const VIEW_OPTIONS = [['total', 'Σ Total'], ['detail', '≡ Cost Code Detail']];

// Does a card / schedule row pass the strip's job tag and search filters?
export function dashMatch(row, { tagJobs, search }) {
  const jobs = row.scheduled_job_numbers || (row.job_number ? [row.job_number] : []);
  if (tagJobs && !jobs.some((j) => tagJobs.has(j))) return false;
  const s = norm(search.trim());
  if (!s) return true;
  return [row.job_number, row.job_name, row.foreman_name, row.scheduled_jobs, ...jobs].some((x) => norm(x).includes(s));
}

// JOB TAGS cell: click to open a checklist of job tags.
function TagPicker({ tags, value, onChange, onClose }) {
  const ref = useRef();
  useEffect(() => {
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) onClose(); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [onClose]);
  const toggle = (id) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  return (
    <div className="dash-tag-pop" ref={ref} role="dialog" aria-label="Job tags">
      {tags.length === 0 ? <p className="small muted">No job tags yet. Add them in Setup → Transaction Tags.</p> : (
        <ul>
          {tags.map((t) => (
            <li key={t.id}><label className="check"><input type="checkbox" checked={value.includes(t.id)} onChange={() => toggle(t.id)} /> {t.name}</label></li>
          ))}
        </ul>
      )}
      <div className="dash-tag-actions">
        <button type="button" className="hj-link-btn" onClick={() => onChange([])} disabled={!value.length}>Clear</button>
        <button type="button" className="btn small primary" onClick={onClose}>Done</button>
      </div>
    </div>
  );
}

// Office landing page: what needs attention today.
export default function Dashboard() {
  const d = today();
  // Strip filters: edited in the strip, applied by RUN REPORT (On Demand).
  const [draft, setDraft] = useState({ tags: [], search: '', view: 'total' });
  const [applied, setApplied] = useState(draft);
  const [runKey, setRunKey] = useState(0);
  const [picking, setPicking] = useState(false);
  const run = () => { setApplied(draft); setRunKey((n) => n + 1); };
  const tagList = useLoad(async () => must(await db.from('tag').select('id,name').eq('active', true).in('applies_to', ['any', 'job']).order('name')), []);
  const tagKey = applied.tags.join(',');
  const tagJobsLoad = useLoad(async () => (applied.tags.length
    ? new Set(must(await db.from('job_tag').select('job_number').in('tag_id', applied.tags)).map((r) => r.job_number))
    : null), [tagKey]);
  const tagJobs = tagJobsLoad.data ?? null;
  const flt = useMemo(() => ({ tagJobs, search: applied.search }), [tagJobs, applied.search]);
  const pass = (r) => dashMatch(r, flt);
  const tagNames = (ids) => (tagList.data || []).filter((t) => ids.includes(t.id)).map((t) => t.name);
  const yest = addDays(d, -1);
  const { isAdmin, weekStart } = useSession();
  const wk = weekStartOf(d, weekStart);
  // Office users cannot open Setup; they match schedule names on their own page.
  const schedLink = (name) => `${isAdmin ? '/setup/schedule-jobs' : '/schedule-jobs'}${name ? `?q=${encodeURIComponent(name)}` : ''}`;

  const sched = useLoad(async () => must(await db.from('v_schedule_status').select('*').gte('work_date', yest).lte('work_date', d)
    .order('work_date', { ascending: false }).order('foreman_name')), [d, runKey]);
  const open = useLoad(async () => must(await db.from('v_card_summary')
    .select('id,job_number,job_name,work_date,foreman_name,status,submitted_at,rejected_at,reject_reason,updated_at,labor_hours,signoffs_no')
    .in('status', ['submitted', 'rejected', 'draft']).gte('work_date', addDays(d, -60))
    .order('work_date').limit(1000)), [d, runKey]);
  const week = useLoad(async () => must(await db.from('v_card_summary').select('labor_hours,equipment_hours,status,job_number,job_name,foreman_name')
    .gte('work_date', wk).lte('work_date', d).limit(5000)), [wk, runKey]);
  const unmatched = useLoad(async () => must(await db.from('v_crew_job_suggest').select('crew_job,match_state')
    .in('match_state', ['suggested', 'choose', 'no_match'])), []);
  const activity = useLoad(async () => {
    const rows = must(await db.from('audit_log').select('*').order('at', { ascending: false }).limit(12));
    const cards = await lookupCards(rows);
    return rows.map((r) => ({ ...r, card: cards[r.card_id] }));
  }, []);

  const missing = (sched.data || []).filter((r) => r.card_count === 0 && pass(r));
  const missingToday = missing.filter((r) => r.work_date === d);
  const missingYest = missing.filter((r) => r.work_date === yest);
  const rows = (open.data || []).filter(pass);
  const submitted = rows.filter((c) => c.status === 'submitted');
  const rejected = rows.filter((c) => c.status === 'rejected');
  const oldDrafts = rows.filter((c) => c.status === 'draft' && c.work_date < yest);
  const w = (week.data || []).filter(pass);
  const wkLabor = w.reduce((s, r) => s + Number(r.labor_hours || 0), 0);
  const wkEquip = w.reduce((s, r) => s + Number(r.equipment_hours || 0), 0);
  const wkJobs = new Set(w.map((r) => r.job_number)).size;

  return (
    <div className="page">
      <div className="page-head">
        <h1>Dashboard</h1>
        <div className="actions">
          <Link className="btn" to={`/digest?d=${yest}`}>Yesterday's digest</Link>
          <Link className="btn primary" to="/new">+ New card</Link>
        </div>
      </div>
      <DiaryNotesPanel />
      <div className="dash-run">
        <button type="button" className="btn hj-btn run dash-run-btn" onClick={run}><span aria-hidden="true">▶</span> RUN REPORT</button>
        <div className="dash-strip-wrap">
          <FilterStrip
            className="dash-strip"
            cells={[
              { key: 'tags', label: 'JOB TAGS', icon: 'jobs', value: draft.tags.length ? tagNames(draft.tags).join(', ') : 'Click to select', onClick: () => setPicking((x) => !x), title: 'Job tags' },
              { key: 'run', label: 'RUN REPORT', value: 'On Demand' },
              {
                key: 'view', label: 'VIEW',
                value: (
                  <select className="dash-view" aria-label="View" value={draft.view} onChange={(e) => { const next = { ...draft, view: e.target.value }; setDraft(next); setApplied((a) => ({ ...a, view: next.view })); }}>
                    {VIEW_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                ),
              },
              {
                key: 'search', label: 'SEARCH',
                value: (
                  <span className="dash-search">
                    <Icon name="search" size={12} />
                    <input className="hj-strip-input" type="search" aria-label="Search" placeholder="Job, job name, cost code or foreman"
                      value={draft.search} onChange={(e) => setDraft({ ...draft, search: e.target.value })}
                      onKeyDown={(e) => { if (e.key === 'Enter') run(); }} />
                  </span>
                ),
              },
            ]}
          />
          {picking && <TagPicker tags={tagList.data || []} value={draft.tags} onChange={(tags) => setDraft({ ...draft, tags })} onClose={() => setPicking(false)} />}
        </div>
      </div>
      {(applied.tags.length > 0 || applied.search.trim()) && (
        <p className="small muted dash-applied">
          Showing {applied.tags.length ? `jobs tagged ${tagNames(applied.tags).join(', ')}` : 'all jobs'}{applied.search.trim() ? ` matching "${applied.search.trim()}"` : ''}.{' '}
          <button type="button" className="hj-link-btn" onClick={() => { const c = { tags: [], search: '', view: draft.view }; setDraft(c); setApplied(c); setRunKey((n) => n + 1); }}>Clear filters</button>
        </p>
      )}
      <nav className="dash-jump" aria-label="Dashboard sections">
        <a href="#needs-attention" onClick={jump('needs-attention')}>Needs attention</a>
        <a href="#jobs" onClick={jump('jobs')}>Hours and quantities by job</a>
        <a href="#activity" onClick={jump('activity')}>Recent activity</a>
      </nav>
      <ErrorNote error={sched.error || open.error || week.error || unmatched.error || activity.error || tagList.error || tagJobsLoad.error} />

      <div className="stats">
        <Stat label="No card today" value={missingToday.length} bad={missingToday.length > 0} to="/reports/schedule-vs-cards" />
        <Stat label="No card yesterday" value={missingYest.length} bad={missingYest.length > 0} to="/reports/schedule-vs-cards" />
        <Stat label="Waiting for approval" value={submitted.length} to="/cards?status=submitted" />
        <Stat label="Rejected" value={rejected.length} bad={rejected.length > 0} to="/cards?status=rejected" />
        <Stat label="Drafts older than yesterday" value={oldDrafts.length} bad={oldDrafts.length > 0} to="/cards?status=draft" />
        <Stat label={`Labor hours since ${niceDate(wk)}`} value={n2(wkLabor)} />
        <Stat label="Equipment hours" value={n2(wkEquip)} />
        <Stat label="Jobs with cards this week" value={wkJobs} onClick={jump('jobs')} />
      </div>

      <h2 className="dash-section" id="needs-attention">Needs attention</h2>
      <div className="two-col">
        <section className="panel">
          <h2>Scheduled with no card</h2>
          {sched.loading ? <Spinner /> : (
            <>
              <NoCardGroup id="today" title="Today" date={d} rows={missingToday} schedLink={schedLink} />
              <NoCardGroup id="yesterday" title="Yesterday" date={yest} rows={missingYest} schedLink={schedLink} />
            </>
          )}
        </section>

        <section className="panel">
          <h2>Waiting for approval</h2>
          <CardRows list={submitted} empty="Nothing waiting." />
        </section>

        <section className="panel">
          <h2>Rejected, waiting on the foreman</h2>
          <CardRows list={rejected} empty="No rejected cards." showReason />
        </section>

        <section className="panel">
          <h2>Old drafts</h2>
          <CardRows list={oldDrafts} empty="No drafts older than yesterday." />
        </section>

        {(unmatched.data || []).length > 0 && (
          <section className="panel">
            <h2>Schedule jobs to confirm</h2>
            <p className="small muted">{unmatched.data.length} crew schedule job name{unmatched.data.length === 1 ? '' : 's'} not tied to a job number yet. Until they are, the no-card check can't tell which job a crew was on.</p>
            <Link className="btn small" to={schedLink()}>Confirm schedule jobs</Link>
          </section>
        )}

      </div>

      <h2 className="dash-section" id="jobs">Hours and quantities by job</h2>
      <JobView weekStart={wk} tagJobs={tagJobs} search={applied.search} view={applied.view} runKey={runKey} />

      <h2 className="dash-section" id="activity">Recent activity</h2>
      <section className="panel">
        {(activity.data || []).length === 0 ? <p className="muted">Nothing yet.</p> : (
          <ul className="list">
            {activity.data.map((a) => (
              <li key={a.id}>
                <div className="small">{describe(a)}
                  <div className="muted">{niceTime(a.at)} · {a.actor || 'system'}{a.card_id ? <> · <CardRef id={a.card_id} card={a.card} text="card" /></> : ''}</div></div>
              </li>
            ))}
          </ul>
        )}
        <Link to="/activity" className="small">All activity</Link>
      </section>
    </div>
  );
}

// A schedule part with no job number yet (not "not a job").
const unmatched = (j) => !j.job_number && j.match_state !== 'not_a_job';

// One day of "scheduled with no card". The open/closed choice is remembered on this device.
function NoCardGroup({ id, title, date, rows, schedLink }) {
  const key = `dash.nocard.${id}`;
  const [open, setOpen] = useState(() => localStorage.getItem(key) !== 'closed');
  const toggle = () => { localStorage.setItem(key, open ? 'closed' : 'open'); setOpen(!open); };
  const needMatch = rows.filter((r) => (r.scheduled_job_list || []).some(unmatched)).length;
  return (
    <div className="nocard-group">
      <button className="group-head" aria-expanded={open} onClick={toggle}>
        <span className="caret">{open ? '▾' : '▸'}</span>
        <b>{title}</b> <span className="muted small">{niceDate(date)}</span>
        <span className={`count ${rows.length ? 'bad' : ''}`}>{rows.length}</span>
        {needMatch > 0 && <span className="tag warn">{needMatch} need a job match</span>}
      </button>
      {open && (rows.length === 0 ? <p className="muted small group-empty">Every scheduled foreman has a card.</p> : (
        <ul className="list">
          {rows.map((r) => {
            const parts = r.scheduled_job_list || [];
            const bad = parts.filter(unmatched);
            return (
              <li key={`${r.work_date}-${r.foreman_key}`} className={bad.length ? 'unmatched-row' : ''}>
                <div>
                  <b>{r.foreman_name}</b>{r.superintendent_code ? <span className="muted small"> · {r.superintendent_code}</span> : null}
                  <div className="sched-parts">
                    {parts.length === 0 ? <span className="small muted">{r.scheduled_jobs}</span> : parts.map((j, i) => (
                      unmatched(j)
                        ? <Link key={i} className="sched-part unmatched" to={schedLink(j.text)} title="No job number for this schedule name. Match it in Schedule jobs.">⚠ {j.text} · match job</Link>
                        : <span key={i} className="sched-part" title={j.text}>{j.job_number || j.text}</span>
                    ))}
                  </div>
                </div>
                <Link className="btn small" to={`/new?date=${r.work_date}&foreman=${encodeURIComponent(r.foreman_key)}${r.scheduled_job_numbers?.length === 1 ? `&job=${r.scheduled_job_numbers[0]}` : ''}`}>Start card</Link>
              </li>
            );
          })}
        </ul>
      ))}
    </div>
  );
}

// Scroll to a dashboard section without changing the route.
const jump = (id) => (e) => {
  e.preventDefault();
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
};

function Stat({ label, value, bad, to, onClick }) {
  const body = <><b>{value}</b><span>{label}</span></>;
  if (onClick) return <a href="#jobs" onClick={onClick} className="stat">{body}</a>;
  return to ? <Link to={to} className={`stat${bad ? ' bad' : ''}`}>{body}</Link> : <div className="stat">{body}</div>;
}

function CardRows({ list, empty, showReason }) {
  if (!list) return <Spinner />;
  if (list.length === 0) return <p className="muted">{empty}</p>;
  return (
    <ul className="list">
      {list.slice(0, 15).map((c) => (
        <li key={c.id}>
          <Link to={`/card/${c.id}`}>
            <b>{c.job_number}</b> {c.job_name} <span className="muted small">· {niceDate(c.work_date)} · {c.foreman_name} · {n2(c.labor_hours)} h</span>
            {showReason && c.reject_reason && <div className="small">{c.reject_reason}</div>}
            {c.signoffs_no > 0 && <div className="small danger-text">{c.signoffs_no} sign-off "no" answer{c.signoffs_no === 1 ? '' : 's'}</div>}
          </Link>
          <Status value={c.status} />
        </li>
      ))}
      {list.length > 15 && <li className="muted small">and {list.length - 15} more</li>}
    </ul>
  );
}
