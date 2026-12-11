import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { WorkspaceCtx } from './context.js';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { db, must, friendly } from '../../lib/supabase.js';
import { fetchAllPages } from '../../lib/jobsData.js';
import { useSession } from '../../lib/session.jsx';
import { loadForemenLabeled, whereForeman } from '../../lib/foremen.js';
import { addDays, today as todayFn } from '../../lib/dates.js';
import {
  allowedStatuses, reviewedFilter, defaultListFilter, filterFromQuery, sortOrder, maxResults,
} from '../../lib/timecards.js';
import PinnedList from './PinnedList.jsx';
import SplitLayout from './SplitLayout.jsx';
import { filterSections } from './filters.jsx';
export { SplitLayout };
import Landing from './Landing.jsx';
import { DiaryNotesPanel } from '../DiaryNotes.jsx';
import CardEdit from '../CardEdit.jsx';
import CardList from '../CardList.jsx';
import { MySchedule } from '../MyCards.jsx';

export { useWorkspace } from './context.js';

const PIN_KEY = 'hj.cards.pinned';
const HIDDEN_KEY = 'hj.cards.hidden';
const SCOPE_KEY = 'hj.cards.scope';

function useStoredFlag(key, fallback) {
  const [v, setV] = useState(() => {
    try { const s = localStorage.getItem(key); return s == null ? fallback : s === '1'; } catch { return fallback; }
  });
  const set = (next) => { setV(next); try { localStorage.setItem(key, next ? '1' : '0'); } catch { /* private mode */ } };
  return [v, set];
}

// Which list the workspace shows: the route says, otherwise the last one used.
function useScope(routeScope, isOffice) {
  if (!isOffice) return 'mine';
  if (routeScope) {
    try { sessionStorage.setItem(SCOPE_KEY, routeScope); } catch { /* private mode */ }
    return routeScope;
  }
  try { return sessionStorage.getItem(SCOPE_KEY) || 'all'; } catch { return 'all'; }
}

// Jobs → Active: jobs on the Monday Morning Report, scheduled in the last 90 days,
// or test jobs. Loaded once per page load; null when it cannot be read (then no job filter).
let activeJobsCache = null;
async function activeJobs() {
  if (!activeJobsCache) {
    const since = addDays(todayFn(), -90);
    activeJobsCache = fetchAllPages(() => db.from('v_jobs').select('job_number')
      .or(`on_monday_report.is.true,is_test.is.true,last_scheduled.gte.${since}`).order('job_number'))
      .then((rows) => rows.map((j) => j.job_number), () => null);
  }
  const got = await activeJobsCache;
  if (got === null) activeJobsCache = null;
  return got;
}

// Job numbers the Jobs section allows, or null for no job filter.
async function jobNumbersFor(f) {
  if (f.jobs === 'custom') return f.job ? [f.job.job_number] : null;
  if (f.jobs === 'tags') {
    if (!f.tags?.length) return null;
    const rows = must(await db.from('job_tag').select('job_number').in('tag_id', f.tags));
    return [...new Set(rows.map((r) => r.job_number))];
  }
  if (f.jobs === 'active') return activeJobs();
  return null;
}

// Long job lists go past the URL limit; those are applied after the fetch instead.
const MAX_IN = 300;

export async function fetchCards(f, scope, profile, foremen, { withHours = false } = {}) {
  const st = allowedStatuses(f.status, f.rejected !== false);
  if (!st.length) return [];
  const max = maxResults(f.max);
  const jobs = await jobNumbersFor(f);
  if (jobs && !jobs.length) return [];
  const cols = 'id,job_number,job_name,work_date,shift,foreman_name,foreman_email,status,reject_reason,accounting_reviewed_at,submitted_at,approved_by';
  let q = db.from('time_card').select(withHours ? `${cols},card_hours(hours,card_employee_id)` : cols).in('status', st);
  for (const [col, asc] of sortOrder(f.sort)) q = q.order(col, { ascending: asc });
  const post = jobs && jobs.length > MAX_IN ? new Set(jobs) : null;
  q = q.limit(post ? Math.max(max * 3, 500) : max);
  if (f.date?.from) q = q.gte('work_date', f.date.from);
  if (f.date?.to) q = q.lte('work_date', f.date.to);
  if (scope === 'mine') q = q.eq('foreman_email', profile.email);
  if (jobs && !post) q = q.in('job_number', jobs);
  const rev = reviewedFilter(f.status);
  if (rev === 'yes') q = q.not('accounting_reviewed_at', 'is', null);
  if (rev === 'no') q = q.is('accounting_reviewed_at', null);
  if (scope !== 'mine' && f.foremen === 'custom' && f.foreman) q = whereForeman(q, foremen.find((x) => x.foreman_key === f.foreman));
  const rows = must(await q);
  return post ? rows.filter((r) => post.has(r.job_number)).slice(0, max) : rows;
}

export default function TimeCards({ scope: routeScope }) {
  const { id } = useParams();
  const loc = useLocation();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const { profile, isOffice, weekStart } = useSession();
  const scope = useScope(routeScope, isOffice);
  const [pinned, setPinned] = useStoredFlag(PIN_KEY, true);
  const [hidden, setHidden] = useStoredFlag(HIDDEN_KEY, false);
  const [view, setView] = useState('list');
  const initialFilter = () => filterFromQuery(params, defaultListFilter(scope, todayFn(), weekStart));
  const [filter, setFilter] = useState(initialFilter);
  const [foremen, setForemen] = useState([]);
  const [tags, setTags] = useState([]);
  const [state, setState] = useState({ cards: null, loading: true, error: '' });
  const [tick, setTick] = useState(0);
  const refreshList = useCallback(() => setTick((t) => t + 1), []);

  const isNew = loc.pathname === '/new';
  const table = !id && !isNew && isOffice && params.get('view') === 'table';

  const lastScope = useRef(scope);
  useEffect(() => {
    if (lastScope.current !== scope) { lastScope.current = scope; setFilter(defaultListFilter(scope, todayFn(), weekStart)); }
  }, [scope]); // eslint-disable-line react-hooks/exhaustive-deps
  // A ?status= deep link (Dashboard) seeds the filter.
  const wanted = params.get('status');
  useEffect(() => { if (wanted) setFilter(initialFilter()); }, [wanted]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (isOffice) loadForemenLabeled().then(setForemen, () => {}); }, [isOffice]);
  useEffect(() => {
    db.from('tag').select('id,name').eq('active', true).in('applies_to', ['any', 'job']).order('name')
      .then(({ data }) => setTags(data || []), () => {});
  }, []);
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: s.cards === null, error: '' }));
    fetchCards(filter, scope, profile, foremen, { withHours: table }).then(
      (cards) => live && setState({ cards, loading: false, error: '' }),
      (e) => live && setState({ cards: [], loading: false, error: friendly(e) }),
    );
    return () => { live = false; };
  }, [filter, scope, profile.email, foremen, tick, table]);

  // A card opened from elsewhere (or just created) that the list does not show yet.
  useEffect(() => {
    if (id && state.cards && !state.cards.some((c) => c.id === id)) refreshList();
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const sections = useMemo(() => filterSections({ isOffice, foremen, tags }), [isOffice, foremen, tags]);

  let left;
  if (id) left = <CardEdit key={id} />;
  else if (table) left = <CardList cards={state.cards} loading={state.loading} error={state.error} filter={filter} onRefresh={refreshList} />;
  else {
    const mode = isNew ? (params.get('mode') === 'copy' ? 'copy' : 'scratch') : null;
    left = <Landing initialMode={mode}>{scope === 'mine' && <><DiaryNotesPanel /><MySchedule /></>}</Landing>;
  }

  return (
    <WorkspaceCtx.Provider value={{ refreshList }}>
      <div className="page tc-page">
        <SplitLayout
          pinned={pinned}
          hidden={hidden}
          onShow={() => setHidden(false)}
          phoneFocus={Boolean(id || isNew || table)}
          left={left}
          right={(
            <PinnedList
              cards={state.cards}
              loading={state.loading}
              error={state.error}
              selectedId={id}
              view={view}
              onView={setView}
              onRefresh={refreshList}
              pinned={pinned}
              onUnpin={() => { setPinned(false); setHidden(false); }}
              onPin={() => { setPinned(true); setHidden(false); }}
              onHide={() => setHidden(true)}
              filterSections={sections}
              filterValue={filter}
              onApplyFilter={setFilter}
              isOffice={isOffice}
              sort={filter.sort || 'date'}
              scope={scope}
              onScope={isOffice ? (s) => nav(s === 'mine' ? '/mine' : '/cards') : undefined}
              weekStart={weekStart}
            />
          )}
        />
      </div>
    </WorkspaceCtx.Provider>
  );
}
