import { useState } from 'react';
import { useSession } from '../../lib/session.jsx';
import { initials } from '../../lib/people.js';
import { today as todayFn } from '../../lib/dates.js';
import SelectJobModal from '../hj/SelectJobModal.jsx';
import DateBadge from './DateBadge.jsx';
import DatePopover from './DatePopover.jsx';
import { useField } from './context.js';

/*
 * Work Plan info band: date badge (tap to change day) · job name, number and Change Job ·
 * avatar and name. Foremen pick from their own jobs (Show all jobs widens the list).
 */
export default function FieldInfoHeader() {
  const { profile } = useSession();
  const f = useField();
  const [picking, setPicking] = useState(false);
  const [allJobs, setAllJobs] = useState(false);
  const [dating, setDating] = useState(false);
  const name = profile?.display_name || profile?.email || '';
  const t = todayFn();
  const only = !allJobs && f.myJobs && f.myJobs.length ? f.myJobs : null;
  return (
    <section className="fa-info" aria-label="Job and day">
      <div className="fa-info-left"><DateBadge date={f.date} today={t} size="lg" onClick={() => setDating(true)} /></div>
      <div className="fa-info-job">
        {f.job ? (<>
          <div className="fa-job-name">{String(f.job.job_name || '').toUpperCase()}</div>
          <div className="fa-job-no">{f.job.job_number}</div>
        </>) : <div className="fa-job-no">No job picked</div>}
        <button type="button" className="fa-link" onClick={() => setPicking(true)}>{f.job ? 'Change Job' : 'Select Job'}</button>
      </div>
      <div className="fa-info-me">
        <span className="fa-avatar" aria-hidden="true">{initials(name)}</span>
        <b className="fa-me-name">{name}</b>
      </div>
      {picking && (
        <SelectJobModal
          value={f.job?.job_number} only={only}
          footLeft={only ? <button type="button" className="hj-link-btn" onClick={() => setAllJobs(true)}>Show all jobs</button> : null}
          onPick={(j) => { f.setJob(j); setPicking(false); }} onClose={() => setPicking(false)}
        />
      )}
      {dating && <DatePopover date={f.date} today={t} onPick={f.setDate} onClose={() => setDating(false)} />}
    </section>
  );
}
