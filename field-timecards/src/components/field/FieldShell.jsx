import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { db } from '../../lib/supabase.js';
import { useSession } from '../../lib/session.jsx';
import { today as todayFn, addDays } from '../../lib/dates.js';
import * as queue from '../../lib/fieldQueue.js';
import { resetMmrJobs } from '../ui.jsx';
import { resetAllJobs } from '../hj/SelectJobModal.jsx';
import { resetWeatherCache } from '../../lib/weather.js';
import { QUEUE_HANDLERS } from '../../pages/field/queueHandlers.js';
import { FieldCtx } from './context.js';
import FieldSettings, { readStartView } from './FieldSettings.jsx';
import RefreshModal from './RefreshModal.jsx';
import './field.css';

export const JOB_KEY = 'taccon.field.job';
export const DATE_KEY = 'taccon.field.date';

function readJob() {
  try { const j = JSON.parse(localStorage.getItem(JOB_KEY) || 'null'); return j?.job_number ? j : null; } catch { return null; }
}
// The picked day lasts for the session and resets to today each new day.
function readDate(t) {
  try {
    const v = JSON.parse(sessionStorage.getItem(DATE_KEY) || 'null');
    if (v?.date && v.on === t) return v.date;
  } catch { /* none */ }
  return t;
}

// landscape (iPad sideways) | portrait (iPad upright) | phone
export function layoutOf(win = globalThis.window) {
  const mm = (q) => Boolean(win?.matchMedia?.(q)?.matches);
  if (mm('(max-width: 767px)')) return 'phone';
  if (mm('(max-width: 1023px)') || mm('(orientation: portrait) and (max-width: 1100px)')) return 'portrait';
  return 'landscape';
}

/*
 * The Field App frame: full height, touch sizes, no sidebar. Holds the shared job / day,
 * the unsent queue and refresh for every /field page.
 */
export default function FieldShell({ children }) {
  const { profile, isOffice } = useSession();
  const t = todayFn();
  const [job, setJobState] = useState(readJob);
  const [date, setDateState] = useState(() => readDate(t));
  const [items, setItems] = useState(() => queue.list());
  const [refreshedAt, setRefreshedAt] = useState(() => Date.now());
  const [refreshKey, setRefreshKey] = useState(0);
  const [view, setView] = useState(readStartView);
  const [layout, setLayout] = useState(() => layoutOf());
  const [myJobs, setMyJobs] = useState(null);
  const [toast, setToast] = useState('');
  const [sheet, setSheet] = useState(null);
  const toastTimer = useRef();

  const notify = useCallback((text) => {
    setToast(text);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 3500);
  }, []);
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const setJob = useCallback((j) => {
    const v = j ? { job_number: j.job_number, job_name: j.job_name || '' } : null;
    setJobState(v);
    try { if (v) localStorage.setItem(JOB_KEY, JSON.stringify(v)); else localStorage.removeItem(JOB_KEY); } catch { /* private mode */ }
  }, []);
  const setDate = useCallback((d) => {
    setDateState(d);
    try { sessionStorage.setItem(DATE_KEY, JSON.stringify({ date: d, on: todayFn() })); } catch { /* private mode */ }
  }, []);

  useEffect(() => queue.subscribe(() => setItems(queue.list())), []);

  const flush = useCallback(async () => {
    if (!queue.list().length) return { sent: 0, failed: 0, total: 0 };
    const res = await queue.flush(db, QUEUE_HANDLERS, ({ sent, total }) => notify(`Sent ${sent} of ${total}`));
    notify(res.failed ? `Sent ${res.sent} of ${res.total}. ${res.failed} still waiting.` : `Sent ${res.sent} of ${res.total}`);
    setRefreshKey((k) => k + 1);
    return res;
  }, [notify]);

  const refresh = useCallback(async (mode = 'changes') => {
    if (mode === 'full') { resetMmrJobs(); resetAllJobs(); resetWeatherCache(); }
    if (queue.list().length && globalThis.navigator?.onLine !== false) await flush();
    setRefreshKey((k) => k + 1);
    setRefreshedAt(Date.now());
  }, [flush]);

  // Send what waited as soon as the iPad is back online.
  useEffect(() => {
    const on = () => { if (queue.list().length) flush(); };
    window.addEventListener('online', on);
    return () => window.removeEventListener('online', on);
  }, [flush]);

  useEffect(() => {
    const on = () => setLayout(layoutOf());
    window.addEventListener('resize', on);
    window.addEventListener('orientationchange', on);
    return () => { window.removeEventListener('resize', on); window.removeEventListener('orientationchange', on); };
  }, []);

  // The foreman's jobs: on their cards in the last 90 days, plus the crew schedule.
  // Default job (none saved): the job on their newest card.
  useEffect(() => {
    if (!profile?.email) return undefined;
    let live = true;
    (async () => {
      const cards = await db.from('time_card').select('job_number,job_name,work_date').eq('foreman_email', profile.email)
        .gte('work_date', addDays(t, -90)).order('work_date', { ascending: false }).limit(500);
      const rows = cards.data || [];
      if (!live) return;
      if (!readJob() && rows[0]) setJob(rows[0]);
      if (isOffice) { setMyJobs(null); return; }
      const sched = await db.from('v_crew_schedule_jobs').select('job_number')
        .eq('foreman_key', String(profile.display_name || '').trim().toUpperCase()).gte('work_date', addDays(t, -14));
      if (!live) return;
      const nums = [...new Set([...rows.map((r) => r.job_number), ...((sched.data || []).map((r) => r.job_number))].filter(Boolean))];
      setMyJobs(nums);
    })().catch(() => {});
    return () => { live = false; };
  }, [profile?.email]); // eslint-disable-line react-hooks/exhaustive-deps

  const value = useMemo(() => ({
    job, setJob, date, setDate, queue: items, refreshedAt, refreshKey, refresh, flush, notify, view, setView, layout, myJobs,
    openSettings: () => setSheet('settings'), openRefresh: () => setSheet('refresh'),
  }), [job, setJob, date, setDate, items, refreshedAt, refreshKey, refresh, flush, notify, view, layout, myJobs]);

  return (
    <FieldCtx.Provider value={value}>
      <div className="fa-app" data-layout={layout}>
        {children}
        {toast && <div className="fa-toast" role="status">{toast}</div>}
        {sheet === 'settings' && <FieldSettings onClose={() => setSheet(null)} />}
        {sheet === 'refresh' && <RefreshModal onRefresh={refresh} onClose={() => setSheet(null)} />}
      </div>
    </FieldCtx.Provider>
  );
}
