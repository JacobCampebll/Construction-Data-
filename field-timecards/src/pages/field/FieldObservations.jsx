import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { db } from '../../lib/supabase.js';
import { OBSERVATION_KINDS, label } from '../../lib/safety.js';
import { splitObservation, shortDate, shortTime } from '../../lib/safetyData.js';
import { useField } from '../../components/field/context.js';
import FieldPageHeader from '../../components/field/FieldPageHeader.jsx';
import Icon from '../../components/hj/Icon.jsx';
import { QuickObservation } from '../safety/Observations.jsx';
import { soft } from './safetyCommon.js';

const FORM_ID = 'fa-observation-form';

/*
 * Observations (Field App): the existing quick observation form with the job being worked on
 * (or the job from a scanned QR, ?job=), Send in the header, and the job's recent observations.
 */
export default function FieldObservations() {
  const f = useField();
  const [sp] = useSearchParams();
  const [recent, setRecent] = useState(null);
  const [tick, setTick] = useState(0);
  const jobNo = sp.get('job') || f.job?.job_number || '';
  const start = jobNo ? { job_number: jobNo, job_name: f.job?.job_number === jobNo ? f.job.job_name : '' } : null;
  useEffect(() => {
    let live = true;
    if (!jobNo) { setRecent([]); return undefined; }
    soft(db.from('safety_observation').select('*').eq('job_number', jobNo).order('observed_at', { ascending: false }).limit(20)).then((r) => live && setRecent(r));
    return () => { live = false; };
  }, [jobNo, tick, f.refreshKey]);
  return (
    <div className="fa-page fa-observations">
      <FieldPageHeader title="Observations" actions={[{ key: 'send', node: <button type="submit" form={FORM_ID} className="fa-action"><Icon name="plane" size={18} /><span>Send</span></button> }]} />
      <div className="fa-body">
        <QuickObservation key={jobNo} job={start} bare formId={FORM_ID} onAll={() => document.getElementById('fa-recent-obs')?.scrollIntoView?.()} onSent={() => setTick((n) => n + 1)} />
        <section id="fa-recent-obs" className="fa-msec" aria-label="Recent observations">
          <h2 className="fa-section-label">RECENT OBSERVATIONS{jobNo ? ` (${jobNo})` : ''}</h2>
          {recent === null ? <p className="fa-muted">Loading…</p> : !recent.length ? <p className="fa-muted">No observations yet</p> : (
            <ul className="fa-list">
              {recent.map((o) => (
                <li key={o.id} className="fa-row">
                  <span className="fa-row-label"><b>{label(OBSERVATION_KINDS, o.kind)}</b><span>{splitObservation(o.body).text}</span>
                    <span className="fa-muted">{shortDate(o.observed_at || o.created_at)} {shortTime(o.observed_at || o.created_at)}</span></span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
