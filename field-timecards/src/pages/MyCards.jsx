import { Link, useNavigate } from 'react-router-dom';
import { db, must } from '../lib/supabase.js';
import { useSession } from '../lib/session.jsx';
import { today, addDays, niceDate } from '../lib/dates.js';
import { Status, useLoad, ErrorNote } from '../components/ui.jsx';
import { Spinner } from '../components/hj/Feedback.jsx';

export default function MyCards() {
  const { profile } = useSession();
  const nav = useNavigate();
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
    <div className="page">
      <div className="page-head">
        <h1>My time cards</h1>
        <button className="btn primary" onClick={() => nav('/new')}>+ New card</button>
      </div>

      {(sched.data || []).length > 0 && (
        <section className="panel">
          <h2>On the schedule</h2>
          <ul className="list">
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
        <section className="panel attention">
          <h2>Needs your attention</h2>
          <CardRows rows={needs} />
        </section>
      )}

      <section className="panel">
        <h2>Last 45 days</h2>
        <ErrorNote error={cards.error || sched.error} />
        {cards.loading ? <Spinner /> : mine.length === 0 ? <p className="muted">No cards yet. Start one with “New card”.</p> : <CardRows rows={mine} />}
      </section>
    </div>
  );
}

function CardRows({ rows }) {
  return (
    <ul className="list">
      {rows.map((c) => (
        <li key={c.id}>
          <Link to={`/card/${c.id}`} className="row-between link-row">
            <div>
              <b>{niceDate(c.work_date)}</b>{c.shift > 1 ? ` · shift ${c.shift}` : ''}
              <div className="small">{c.job_number} {c.job_name}</div>
              {c.status === 'rejected' && c.reject_reason && <div className="small error-text">Rejected: {c.reject_reason}</div>}
            </div>
            <Status value={c.status} />
          </Link>
        </li>
      ))}
    </ul>
  );
}
