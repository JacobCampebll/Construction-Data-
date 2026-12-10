import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { WorkspaceCtx } from './context.js';
import { useLocation, useParams, useSearchParams } from 'react-router-dom';
import { db, must, friendly } from '../../lib/supabase.js';
import { useSession } from '../../lib/session.jsx';
import { loadForemen, whereForeman } from '../../lib/foremen.js';
import { allowedStatuses, defaultListFilter } from '../../lib/timecards.js';
import PinnedList from './PinnedList.jsx';
import SplitLayout from './SplitLayout.jsx';
import { filterSections } from './filters.jsx';
export { SplitLayout };
import Landing from './Landing.jsx';
import { DiaryNotesPanel } from '../DiaryNotes.jsx';
import CardEdit from '../CardEdit.jsx';
import NewCard from '../NewCard.jsx';
import CardList from '../CardList.jsx';
import { MySchedule } from '../MyCards.jsx';

export { useWorkspace } from './context.js';

const PIN_KEY = 'hj.cards.pinned';
const SCOPE_KEY = 'hj.cards.scope';

function usePinned() {
  const [pinned, setPinned] = useState(() => {
    try { return localStorage.getItem(PIN_KEY) !== '0'; } catch { return true; }
  });
  const set = (v) => { setPinned(v); try { localStorage.setItem(PIN_KEY, v ? '1' : '0'); } catch { /* private mode */ } };
  return [pinned, set];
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

async function fetchCards(f, scope, profile, foremen) {
  const st = allowedStatuses(f.status, (f.options || []).includes('rejected'));
  if (!st.length) return [];
  let q = db.from('time_card')
    .select('id,job_number,job_name,work_date,shift,foreman_name,foreman_email,status,reject_reason')
    .in('status', st)
    .order('work_date', { ascending: false }).order('foreman_name').order('job_number')
    .limit(500);
  if (f.date?.from) q = q.gte('work_date', f.date.from);
  if (f.date?.to) q = q.lte('work_date', f.date.to);
  if (scope === 'mine') q = q.eq('foreman_email', profile.email);
  if (f.jobs === 'custom' && f.job) q = q.eq('job_number', f.job.job_number);
  if (scope !== 'mine' && f.foremen === 'custom' && f.foreman) q = whereForeman(q, foremen.find((x) => x.foreman_key === f.foreman));
  return must(await q);
}

export default function TimeCards({ scope: routeScope }) {
  const { id } = useParams();
  const loc = useLocation();
  const [params] = useSearchParams();
  const { profile, isOffice, weekStart } = useSession();
  const scope = useScope(routeScope, isOffice);
  const [pinned, setPinned] = usePinned();
  const [view, setView] = useState('list');
  const [filter, setFilter] = useState(() => defaultListFilter(scope));
  const [foremen, setForemen] = useState([]);
  const [state, setState] = useState({ cards: null, loading: true, error: '' });
  const [tick, setTick] = useState(0);
  const refreshList = useCallback(() => setTick((t) => t + 1), []);

  const lastScope = useRef(scope);
  useEffect(() => {
    if (lastScope.current !== scope) { lastScope.current = scope; setFilter(defaultListFilter(scope)); }
  }, [scope]);
  useEffect(() => { if (isOffice) loadForemen().then(setForemen, () => {}); }, [isOffice]);
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: s.cards === null, error: '' }));
    fetchCards(filter, scope, profile, foremen).then(
      (cards) => live && setState({ cards, loading: false, error: '' }),
      (e) => live && setState({ cards: [], loading: false, error: friendly(e) }),
    );
    return () => { live = false; };
  }, [filter, scope, profile.email, foremen, tick]);

  // A card opened from elsewhere (or just created) that the list does not show yet.
  useEffect(() => {
    if (id && state.cards && !state.cards.some((c) => c.id === id)) refreshList();
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const isNew = loc.pathname === '/new';
  const table = !id && !isNew && isOffice && params.get('view') === 'table';
  const sections = useMemo(() => filterSections({ isOffice, foremen }), [isOffice, foremen]);
  const title = scope === 'mine' ? 'My Time Cards' : 'Time Cards';

  let left;
  if (id) left = <CardEdit key={id} />;
  else if (isNew) left = <NewCard />;
  else if (table) left = <CardList />;
  else left = <Landing>{scope === 'mine' && <><DiaryNotesPanel /><MySchedule /></>}</Landing>;

  return (
    <WorkspaceCtx.Provider value={{ refreshList }}>
      <div className="page tc-page">
        <SplitLayout
          pinned={pinned}
          onPin={() => setPinned(true)}
          phoneFocus={Boolean(id || isNew || table)}
          left={left}
          right={(
            <PinnedList
              title={title}
              cards={state.cards}
              loading={state.loading}
              error={state.error}
              selectedId={id}
              view={view}
              onView={setView}
              onRefresh={refreshList}
              onUnpin={() => setPinned(false)}
              filterSections={sections}
              filterValue={filter}
              onApplyFilter={setFilter}
              isOffice={isOffice}
              weekStart={weekStart}
            />
          )}
        />
      </div>
    </WorkspaceCtx.Provider>
  );
}
