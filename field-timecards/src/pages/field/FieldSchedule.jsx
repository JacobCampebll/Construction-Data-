import { useMemo, useState } from 'react';
import { db } from '../../lib/supabase.js';
import { useSession } from '../../lib/session.jsx';
import { today, addDays } from '../../lib/dates.js';
import { readSource, readSourceAll } from '../../lib/allenData.js';
import { scheduleWeek, scheduleEntries, entriesForJob, groupSchedule, matchText, foremanKeyOf } from '../../lib/allenLinks.js';
import { monthDay, badgeParts } from '../../lib/fieldApp.js';
import { useField } from '../../components/field/context.js';
import FieldPageHeader from '../../components/field/FieldPageHeader.jsx';
import { Seg } from './FieldRequestsCommon.jsx';
import { useAllenRead, AllenBody } from './FieldAllenCommon.jsx';

/*
 * Crew Schedule (Field App): Allen's 2026SCHDL crew schedule for this week or next, by day.
 * This job or all jobs; the signed-in foreman's own rows first. Read only.
 */
export default function FieldSchedule() {
  const f = useField();
  const { profile, weekStart = 1 } = useSession() || {};
  const [scope, setScope] = useState(f.job ? 'job' : 'all');
  const [which, setWhich] = useState('this');
  const [tick, setTick] = useState(0);
  const t = today();
  const week = scheduleWeek(which === 'next' ? addDays(t, 7) : t, weekStart);
  const jobNo = scope === 'job' ? f.job?.job_number || null : null;
  const myKey = foremanKeyOf(profile?.display_name);
  const res = useAllenRead(() => readSourceAll(db, 'crew_schedule_jobs', (q) => q
    .select('crew_schedule_id,work_date,foreman_name,foreman_key,superintendent_code,line_no,crew_job_text,ord,job_number,job_name,match_state')
    .gte('work_date', week.from).lte('work_date', week.to).order('work_date').order('foreman_name').order('line_no')), [week.from, tick, f.refreshKey]);
  const loaded = useAllenRead(() => readSource(db, 'crew_schedule', (q) => q.select('report_date').order('report_date', { ascending: false }).limit(1)), [tick, f.refreshKey]);
  const days = useMemo(() => groupSchedule(entriesForJob(scheduleEntries(res?.rows || []), jobNo), { myKey }), [res, jobNo, myKey]);
  const reportDate = loaded?.rows?.[0]?.report_date;
  const shownRes = res && res.state === 'ok' && !days.length ? { ...res, state: 'empty' } : res;

  return (
    <div className="fa-page fa-allen fa-schedule">
      <FieldPageHeader title="Crew Schedule" actions={[
        { key: 'refresh', label: 'Refresh', icon: 'refresh', onClick: () => { setTick((x) => x + 1); f.refresh(); } },
      ]} />
      <div className="fa-seg-row fa-req-filters">
        <span className="fa-req-context" data-testid="job-context">{jobNo ? `Job ${jobNo}` : 'All Jobs'}</span>
        {f.job && <Seg label="Jobs" value={scope} onChange={setScope} options={[['job', 'This Job'], ['all', 'All Jobs']]} />}
        <Seg label="Week" value={which} onChange={setWhich} options={[['this', 'This Week'], ['next', 'Next Week']]} />
      </div>
      <div className="fa-body">
        <p className="fa-muted fa-allen-src">{`${monthDay(week.from)} – ${monthDay(week.to)}`}{reportDate ? ` · Schedule loaded ${monthDay(reportDate)}` : ''}</p>
        <AllenBody res={shownRes} empty={jobNo ? 'No crews scheduled on this job' : 'No crews scheduled'}>
          {days.map((d) => (
            <section key={d.date} className="fa-allen-day" aria-label={`${badgeParts(d.date, t).word} ${monthDay(d.date)}`}>
              <h2 className="fa-allen-dayhead">{badgeParts(d.date, t).word} · {monthDay(d.date)}</h2>
              <ul className="fa-list fa-allen-list">
                {d.foremen.map((fm) => (
                  <li key={fm.key} className={`fa-row fa-allen-row${fm.mine ? ' mine' : ''}`}>
                    <span className="fa-req-main">
                      <span className="fa-req-title"><b>{fm.foreman_name}</b>
                        {fm.mine && <span className="fa-req-chip s-open">You</span>}
                        {fm.superintendent_code && <span className="fa-muted">Supt. {fm.superintendent_code}</span>}
                      </span>
                      {fm.entries.map((e) => (
                        <span key={e.id} className="fa-allen-entry">
                          <span className="fa-req-desc">{e.crew_text}</span>
                          {e.parts.map((p) => (
                            <span key={p.ord} className="fa-allen-job">
                              {p.job_number ? `${p.job_number} ${p.job_name}`.trim() : p.text}
                              <span className={`fa-req-chip m-${p.match_state}`}>{matchText(p.match_state)}</span>
                            </span>
                          ))}
                        </span>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </AllenBody>
      </div>
    </div>
  );
}
