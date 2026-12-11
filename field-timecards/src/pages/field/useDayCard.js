import { useCallback, useEffect, useState } from 'react';
import { db, friendly } from '../../lib/supabase.js';
import { useSession } from '../../lib/session.jsx';
import { loadCard } from '../../lib/cards.js';
import { PAYROLL_LOCK_KEY, isLocked, lockBlocks } from '../../lib/payrollLock.js';
import { createCardRow } from '../timecards/useCreateCard.js';
import { loadRefs, cardEditable } from '../CardEdit.jsx';
import { useField } from '../../components/field/context.js';

/*
 * The time card(s) behind a Field App page: the cards for the picked job and day that belong
 * to the foreman (me, or the one the office picked), one per shift.
 * withFull: also load the whole card and its pick lists (grid, materials).
 */
export function useDayCard({ withFull = false, foreman = null, shift: wantShift = null } = {}) {
  const { profile, isOffice, isAdmin, settings } = useSession();
  const f = useField();
  const owner = foreman || { email: profile?.email, name: profile?.display_name };
  const [cards, setCards] = useState(null);
  const [full, setFull] = useState(null);
  const [refs, setRefs] = useState(null);
  const [err, setErr] = useState('');
  const [shift, setShift] = useState(wantShift);
  const job = f.job?.job_number || '';

  const reload = useCallback(async () => {
    if (!job || !owner.email) { setCards([]); setFull(null); return; }
    setErr('');
    const { data, error } = await db.from('time_card').select('*')
      .eq('job_number', job).eq('work_date', f.date).eq('foreman_email', owner.email).order('shift');
    if (error) { setErr(friendly(error)); setCards([]); return; }
    const list = data || [];
    setCards(list);
    const pick = list.find((c) => c.shift === shift) || list[0] || null;
    if (withFull && pick) {
      try {
        const [loaded, r] = await Promise.all([loadCard(pick.id), refs && refs.job === job ? refs : loadRefs(job).then((x) => ({ ...x, job }))]);
        setFull(loaded); setRefs(r);
      } catch (e) { setErr(friendly(e)); }
    } else setFull(null);
  }, [job, f.date, owner.email, shift, withFull, f.refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { reload(); }, [reload]);

  const card = (cards || []).find((c) => c.shift === shift) || (cards || [])[0] || null;
  const mine = card && card.foreman_email === profile?.email;
  // locked: visual hint. blocked: the lock stops this user (never an admin; the database lets admins override).
  const locked = card ? isLocked(settings?.[PAYROLL_LOCK_KEY], card.work_date) : false;
  const blocked = card ? lockBlocks(settings?.[PAYROLL_LOCK_KEY], card.work_date, { isAdmin }) : false;
  const editable = Boolean(card) && cardEditable(card, { isOffice, mine }) && !blocked;

  // Start the day's card (Start from Scratch's insert). Returns the new id.
  const create = useCallback(async (s = 1) => {
    const id = await createCardRow({
      job: f.job, date: f.date, owner, linkSelf: owner.email === profile?.email, profile, lock: settings?.[PAYROLL_LOCK_KEY], shift: s, isAdmin,
    });
    setShift(s);
    await reload();
    return id;
  }, [f.job, f.date, owner.email, profile, settings, reload]); // eslint-disable-line react-hooks/exhaustive-deps

  return { cards, card, full, refs, err, setErr, reload, create, editable, locked, blocked, shift: card?.shift || shift || 1, setShift, owner, job: f.job, date: f.date };
}
