import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { db, friendly } from '../../lib/supabase.js';
import { today, addDays, niceDate } from '../../lib/dates.js';
import { toCsv, download } from '../../lib/csv.js';
import { ErrorNote } from '../../components/ui.jsx';
import { Spinner } from '../../components/hj/Feedback.jsx';
import { ReportPage } from './panel.jsx';

export default function ScheduleVsCards({ title = 'Schedule vs Cards' }) {
  return (
    <ReportPage title={title} summary={false}>
      <CardStatus />
    </ReportPage>
  );
}

// Every foreman on the crew schedule, by day, with the cards entered for that day.
function CardStatus() {
  const [from, setFrom] = useState(addDays(today(), -6));
  const [to, setTo] = useState(today());
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [sup, setSup] = useState('');
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    setRows(null); setErr('');
    db.from('v_schedule_status').select('*').gte('work_date', from).lte('work_date', to)
      .order('work_date', { ascending: false }).order('foreman_name')
      .then(({ data, error }) => { if (error) setErr(friendly(error)); setRows(data || []); });
  }, [from, to]);

  const sups = useMemo(() => [...new Set((rows || []).map((r) => r.superintendent_code).filter(Boolean))].sort(), [rows]);
  const shown = (rows || []).filter((r) => (!onlyMissing || r.card_count === 0) && (!sup || r.superintendent_code === sup));
  const missing = (rows || []).filter((r) => r.card_count === 0 && r.work_date <= today()).length;
  const byDate = shown.reduce((m, r) => ((m[r.work_date] ||= []).push(r), m), {});

  function state(r) {
    if (r.card_count === 0) return r.work_date > today() ? ['Scheduled', 'tag'] : ['No card', 'tag bad-tag'];
    if (r.rejected_count) return ['Rejected', 'tag bad-tag'];
    if (r.draft_count) return ['Draft', 'tag warn'];
    if (r.submitted_count) return ['Submitted', 'tag'];
    return ['Approved', 'tag ok-tag'];
  }

  function csv() {
    download(`card_status_${from}_${to}.csv`, toCsv(shown, [
      { label: 'Date', key: 'work_date' }, { label: 'Foreman', key: 'foreman_name' }, { label: 'Superintendent', key: 'superintendent_code' },
      { label: 'Scheduled jobs', key: 'scheduled_jobs' },
      { label: 'Scheduled job numbers', get: (r) => r.scheduled_job_numbers.join('; ') }, { label: 'Status', get: (r) => state(r)[0] }, { label: 'Cards', key: 'card_count' },
      { label: 'Card jobs', get: (r) => r.cards.map((c) => `${c.job_number} (${c.status}${c.on_schedule === false ? ', other job' : ''})`).join('; ') },
    ]));
  }

  return (
    <section className="stack">
      <div className="filter-row">
        <label>From<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>To<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <label>Superintendent
          <select value={sup} onChange={(e) => setSup(e.target.value)}>
            <option value="">All</option>
            {sups.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} /> Only scheduled with no card</label>
        <button className="btn small" disabled={!shown.length} onClick={csv}>CSV</button>
      </div>
      <p className="small muted">From the crew schedule (latest report for each day), with job numbers from the MMR. <b>?</b> = matched by name, not confirmed; match names in Setup → Schedule jobs. {rows && <b className={missing ? 'error-text' : 'ok'}>{missing} scheduled foreman-day{missing === 1 ? '' : 's'} with no card so far.</b>}</p>
      <ErrorNote error={err} />
      {rows === null ? <Spinner /> : shown.length === 0 ? <p className="muted">Nothing on the crew schedule for these filters.</p> : (
        <div className="grid-scroll">
          <table className="data">
            <thead><tr><th>Foreman</th><th>Supt</th><th>Scheduled</th><th>Status</th><th>Cards</th><th /></tr></thead>
            {Object.entries(byDate).map(([d, list]) => (
              <tbody key={d}>
                <tr className="group-row"><th colSpan={6}>{niceDate(d)}</th></tr>
                {list.map((r) => {
                  const [label, cls] = state(r);
                  return (
                    <tr key={d + r.foreman_key}>
                      <td>{r.foreman_name}</td>
                      <td>{r.superintendent_code}</td>
                      <td className="small">{r.scheduled_job_list.map((j, i) => (
                        <div key={i}>
                          {j.job_number ? <><b>{j.job_number}</b> {j.job_name || j.text}</> : <span>{j.text}{j.match_state === 'not_a_job' ? '' : <span className="tag warn" title="No job number yet. Match it in Setup → Schedule jobs.">no job #</span>}</span>}
                          {j.match_state === 'suggested' && <span className="muted" title="Matched by name; not confirmed yet"> ?</span>}
                        </div>
                      ))}</td>
                      <td><span className={cls}>{label}</span></td>
                      <td className="small">{r.cards.map((c) => <div key={c.id}><Link to={`/card/${c.id}`}>{c.job_number}</Link> <span className="muted">{c.status.replace(/_/g, ' ')}</span>{c.on_schedule === false && <span className="tag warn" title="This card's job is not on the crew schedule for this day">other job</span>}</div>)}</td>
                      <td>{r.card_count === 0 && <Link className="btn small" to={`/new?date=${d}&foreman=${encodeURIComponent(r.foreman_key)}`}>Start card</Link>}</td>
                    </tr>
                  );
                })}
              </tbody>
            ))}
          </table>
        </div>
      )}
    </section>
  );
}
