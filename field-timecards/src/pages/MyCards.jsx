import { Link } from 'react-router-dom';
import { db, must } from '../lib/supabase.js';
import { useSession } from '../lib/session.jsx';
import { today, addDays, niceDate } from '../lib/dates.js';
import { useLoad, ErrorNote } from '../components/ui.jsx';
import StatusIcon from '../components/hj/StatusIcon.jsx';
import { STATUS_LINE } from '../lib/timecards.js';

// A foreman's scheduled jobs for today and tomorrow, and cards that need fixing.
// Shown under the Time Cards landing; the card list itself is the pinned list.
export function MySchedule() {
  const { profile } = useSession();
  const d = today();

  const sched = useLoad(async () => {
    let q = db.from('v_schedule').select('*').gte('work_date', d).lte('work_date', addDays(d, 1)).not('job_number', 'is', null);
    if (profile.foreman_viewpoint_key) q = q.eq('foreman_viewpoint_key', profile.foreman_viewpoint_key);
    else q = q.ilike('foreman_name', profile.display_name);
    return must(await q.order('work_date'));
  }, [profile.email]);

  const cards = useLoad(async () => must(await db.from('time_card')
    .select('id,job_number,job_name,work_date,shift,status,reject_reason,updated_at')
    .eq('foreman_email', profile.email)
    .gte('work_date', addDays(d, -45))
    .order('work_date', { ascending: false })
    .order('job_number')), [profile.email]);

  const mine = cards.data || [];
  const needs = mine.filter((c) => c.status === 'draft' || c.status === 'rejected');

  return (
    <>
      <ErrorNote error={cards.error || sched.error} />
      {(sched.data || []).length > 0 && (
        <section className="tc-panel">
          <div className="tc-bar">On the schedule</div>
          <ul className="list tc-panel-body">
            {sched.data.map((s) => {
              const existing = mine.find((c) => c.job_number === s.job_number && c.work_date === s.work_date);
              return (
                <li key={s.schedule_entry_id} className="row-between">
                  <div>
                    <b>{s.job_number}</b> {s.job_name}
                    <div className="muted small">{niceDate(s.work_date)}{s.was_rained_out ? ' · rained out' : ''}{s.note ? ` · ${s.note}` : ''}</div>
                  </div>
                  {existing
                    ? <Link className="btn small" to={`/card/${existing.id}`}>Open</Link>
                    : <Link className="btn small primary" to={`/new?job=${encodeURIComponent(s.job_number)}&date=${s.work_date}`}>Start card</Link>}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {needs.length > 0 && (
        <section className="tc-panel attention">
          <div className="tc-bar">Needs your attention</div>
          <ul className="list tc-panel-body">
            {needs.map((c) => (
              <li key={c.id}>
                <Link to={`/card/${c.id}`} className="row-between link-row">
                  <div>
                    <b>{niceDate(c.work_date)}</b>{c.shift > 1 ? ` · shift ${c.shift}` : ''}
                    <div className="small">{c.job_number} {c.job_name}</div>
                    {c.status === 'rejected' && c.reject_reason && <div className="small error-text">Rejected: {c.reject_reason}</div>}
                  </div>
                  <span className="nowrap"><StatusIcon status={c.status} /> {STATUS_LINE[c.status]}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
