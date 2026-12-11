import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { db, must, rpc, friendly } from '../../lib/supabase.js';
import { useSession } from '../../lib/session.jsx';
import { today, addDays } from '../../lib/dates.js';
import { loadForemenLabeled, whereForeman } from '../../lib/foremen.js';
import { lockBlocks, LOCK_MESSAGE, PAYROLL_LOCK_KEY } from '../../lib/payrollLock.js';

/*
 * Shared state and actions for creating a time card from the Time Cards landing
 * (Start from Scratch and Copy Previous). Deep links (?job=, ?date=, ?foreman=) seed it.
 *
 * foreman: '' = me; otherwise a foreman_key (office only).
 */
export function useCreateCard(params) {
  const { profile, isOffice, isAdmin, settings } = useSession();
  const lock = settings?.[PAYROLL_LOCK_KEY];
  const nav = useNavigate();
  const [foreman, setForeman] = useState(params?.get('foreman') || '');
  const [foremen, setForemen] = useState([]);
  const [myNo, setMyNo] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (isOffice) loadForemenLabeled().then(setForemen, (e) => setErr(friendly(e)));
    if (profile.employee_id) {
      db.from('employee').select('employee_no').eq('id', profile.employee_id).maybeSingle()
        .then(({ data }) => setMyNo(data?.employee_no || ''), () => {});
    }
  }, [isOffice, profile.employee_id]);

  const picked = foremen.find((f) => f.foreman_key === foreman) || null;
  const owner = picked
    ? { email: picked.email || null, name: picked.foreman_name }
    : { email: profile.email, name: profile.display_name };
  const meLabel = myNo ? `${myNo}: ${profile.display_name}` : profile.display_name;
  // Crew schedule key for the chosen foreman (the schedule stores names in capitals).
  const schedKey = picked ? picked.foreman_key : String(profile.display_name || '').trim().toUpperCase();

  async function run(fn) {
    setErr(''); setBusy(true);
    try {
      const id = await fn();
      nav(`/card/${id}`, { replace: true });
    } catch (e) {
      setErr(friendly(e));
      setBusy(false);
    }
  }

  // Start from Scratch: a draft for the job and date, owned by the chosen foreman.
  const create = ({ job, date }) => run(() => createCardRow({ job, date, owner, linkSelf: !picked, profile, lock, isAdmin }));

  // Copy Previous: always to today, as the card's title says.
  const copy = ({ source, withHours }) => run(async () => {
    if (!source) throw new Error('Pick a card to copy.');
    if (lockBlocks(lock, today(), { isAdmin })) throw new Error(LOCK_MESSAGE);
    return rpc('copy_card', { p_source: source, p_work_date: today(), p_include_hours: Boolean(withHours) });
  });

  return { profile, isOffice, foreman, setForeman, foremen, picked, owner, meLabel, schedKey, busy, err, create, copy };
}

/*
 * Start from Scratch's insert, shared with the Field App: a shift 1 draft for the job and date,
 * owned by owner ({ email, name }); with linkSelf the foreman goes on their own crew when
 * their login is linked to an employee. Returns the new card id.
 */
export async function createCardRow({ job, date, owner, linkSelf = true, profile, lock, shift = 1, isAdmin = profile?.role === 'admin' }) {
  if (!job) throw new Error('Pick a job.');
  // The database refuses a card on a payroll-locked date for non-admins; admins override.
  if (lockBlocks(lock, date, { isAdmin })) throw new Error(LOCK_MESSAGE);
  const card = must(await db.from('time_card').insert({
    job_number: job.job_number, job_name: job.job_name, work_date: date, shift,
    foreman_email: owner.email, foreman_name: owner.name,
  }).select('id').single());
  if (linkSelf && profile?.employee_id) {
    const { data: emp } = await db.from('employee').select('id,pay_class_id').eq('id', profile.employee_id).maybeSingle();
    if (emp) await db.from('card_employee').insert({ card_id: card.id, employee_id: emp.id, pay_class_id: emp.pay_class_id });
  }
  return card.id;
}

// The chosen foreman's cards from the last 60 days, newest first, for Copy Previous.
export function useRecentCards(picked, email, ready = true) {
  const [recent, setRecent] = useState(null);
  const key = picked ? picked.foreman_key : email;
  useEffect(() => {
    if (!ready) return undefined;
    let live = true;
    setRecent(null);
    const t = today();
    let q = db.from('time_card').select('id,job_number,job_name,work_date,shift,status');
    q = picked ? whereForeman(q, picked) : q.eq('foreman_email', email);
    q.lt('work_date', addDays(t, 1)).gte('work_date', addDays(t, -60))
      .order('work_date', { ascending: false }).limit(15)
      .then(({ data }) => { if (live) setRecent(data || []); }, () => { if (live) setRecent([]); });
    return () => { live = false; };
  }, [key, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  return recent;
}

// What the crew schedule has this foreman on for the date, with job numbers when known.
export function usePlanned(schedKey, date) {
  const [planned, setPlanned] = useState([]);
  useEffect(() => {
    let live = true;
    db.from('v_crew_schedule_jobs').select('crew_job_text,job_number,job_name,match_state,line_no,ord')
      .eq('work_date', date).eq('foreman_key', schedKey).order('line_no').order('ord')
      .then(({ data }) => { if (live) setPlanned(data || []); }, () => {});
    return () => { live = false; };
  }, [schedKey, date]);
  return planned;
}
