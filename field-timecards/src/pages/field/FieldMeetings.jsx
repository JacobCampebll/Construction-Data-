import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { db } from '../../lib/supabase.js';
import { useSession } from '../../lib/session.jsx';
import { today as todayFn, addDays } from '../../lib/dates.js';
import { parseTopic } from '../../lib/safety.js';
import { meetingBuckets, cardDate } from '../../lib/fieldSafety.js';
import Icon from '../../components/hj/Icon.jsx';
import { useField } from '../../components/field/context.js';
import FieldPageHeader from '../../components/field/FieldPageHeader.jsx';
import { Segmented } from './FieldPhotos.jsx';
import { soft, loadSchedule } from './safetyCommon.js';

const SEGS = [['open', 'Open'], ['scheduled', 'Scheduled'], ['completed', 'Completed']];

// "100800 (ALLENCO TRUCKING)" or "No job selected".
export function jobLine(jobNo, f) {
  if (!jobNo) return 'No job selected';
  const name = f.job?.job_number === jobNo ? f.job.job_name : '';
  return name ? `${jobNo} (${String(name).toUpperCase()})` : jobNo;
}

/*
 * One meeting card (HeavyJob): calendar tile, bold date line, subject, job, "type (subject)".
 * tone: 'bad' (overdue, red) | 'primary' (upcoming, green) | ''.
 */
export function MeetingCard({ date, today, days, subject, type, job, tone = '', onOpen, onEdit, f }) {
  return (
    <li className={`fa-mcard${tone ? ` ${tone}` : ''}`}>
      <button type="button" className="fa-mcard-btn" onClick={onOpen}>
        <span className="fa-mcard-icon" aria-hidden="true"><Icon name="calendar" size={22} /></span>
        <span className="fa-mcard-main">
          <b className="fa-mcard-date">{cardDate(date, today)}{days != null ? ` (${days} day${days === 1 ? '' : 's'})` : ''}</b>
          <span className="fa-mcard-subject">{subject || 'Safety meeting'}</span>
          <span className="fa-mcard-line"><Icon name="tag" size={14} /> {jobLine(job, f)}</span>
          <span className="fa-mcard-line"><Icon name="user" size={14} /> {type || 'Meeting'}{subject ? ` (${subject})` : ''}</span>
        </span>
        <Icon name="right" size={18} />
      </button>
      {onEdit && <button type="button" className="fa-link fa-mcard-edit" onClick={onEdit}>Edit</button>}
    </li>
  );
}

/*
 * Meetings (HeavyJob): Open (overdue scheduled meetings from the last 14 days and open meetings),
 * Scheduled (the next 7 days, plus meetings saved as scheduled) and Completed. The state is
 * safety_meeting.status; a meeting with no status (saved before the column) or still open reads
 * as completed once someone signed in. Cancelled meetings are not listed.
 */
export default function FieldMeetings() {
  const f = useField();
  const nav = useNavigate();
  const { profile } = useSession();
  const today = todayFn();
  const [seg, setSeg] = useState('open');
  const [tick, setTick] = useState(0);
  const [data, setData] = useState(null);
  const jobNo = f.job?.job_number || '';
  const email = profile?.email || '';

  useEffect(() => {
    let live = true;
    (async () => {
      let q = db.from('safety_meeting').select('*').gte('meeting_date', addDays(today, -90)).order('meeting_date', { ascending: false }).limit(500);
      if (jobNo) q = q.or(`job_number.eq.${jobNo},created_by.eq."${email}"`);
      const [meetings, held, events] = await Promise.all([
        soft(q),
        soft(db.from('safety_meeting').select('id,meeting_date,job_number,topic,status').gte('meeting_date', addDays(today, -14)).lte('meeting_date', addDays(today, 7)).limit(2000)),
        loadSchedule(),
      ]);
      const ids = meetings.map((m) => m.id);
      const attendees = ids.length ? await soft(db.from('safety_meeting_attendee').select('meeting_id,signed_at').in('meeting_id', ids)) : [];
      if (live) setData({ meetings, held, events, attendees });
    })();
    return () => { live = false; };
  }, [jobNo, email, today, tick, f.refreshKey]);

  const b = data ? meetingBuckets({ ...data, today, job: jobNo }) : null;
  const fromEvent = (o) => {
    const q = new URLSearchParams({ date: o.on });
    if (o.meeting_type) q.set('type', o.meeting_type);
    if (o.subjects?.length) q.set('subjects', o.subjects.join('|'));
    nav(`/field/meetings/new?${q}`);
  };
  const evCard = (o, tone, days) => (
    <MeetingCard key={`${o.id}-${o.on}`} f={f} date={o.on} today={today} days={days} tone={tone} job={o.schedule_for === 'jobs' ? (o.targets || [])[0] : ''}
      subject={(o.subjects || []).join(', ')} type={o.meeting_type} onOpen={() => fromEvent(o)} />
  );
  const mCard = (m, edit) => {
    const p = parseTopic(m.topic);
    return <MeetingCard key={m.id} f={f} date={m.meeting_date} today={today} job={m.job_number} subject={p.subject} type={p.type}
      onOpen={() => nav(`/field/meetings/${m.id}`)} onEdit={edit ? () => nav(`/field/meetings/${m.id}`) : null} />;
  };

  return (
    <div className="fa-page fa-meetings">
      <FieldPageHeader title="Meetings" actions={[{ key: 'refresh', label: 'Refresh', icon: 'refresh', onClick: () => { setTick((n) => n + 1); f.refresh(); } }]} />
      <div className="fa-seg-row">
        <Segmented label="Meetings" options={SEGS} value={seg} onChange={setSeg} />
      </div>
      <div className="fa-body">
        <div className="fa-list-tools">
          <button type="button" className="fa-link" onClick={() => nav('/field/meetings/new')}><Icon name="plus" size={16} /> Add Meeting</button>
        </div>
        {!b ? <p className="fa-muted">Loading…</p> : seg === 'open' ? (
          <>
            <Group title="OVERDUE LAST 14 DAYS" empty="No overdue meetings">{b.overdue.map((o) => evCard(o, 'bad', o.days))}</Group>
            <Group title="IN PROGRESS" empty="No meetings in progress">{b.inProgress.map((m) => mCard(m, true))}</Group>
          </>
        ) : seg === 'scheduled' ? (
          <Group title="UPCOMING SCHEDULED MEETINGS (NEXT 7 DAYS)" empty="No scheduled meetings">{[...b.scheduled.map((o) => evCard(o, 'primary')), ...b.scheduledMeetings.map((m) => mCard(m, true))]}</Group>
        ) : (
          <Group title="COMPLETED" empty="No completed meetings">{b.completed.map((m) => mCard(m, false))}</Group>
        )}
      </div>
    </div>
  );
}

export function Group({ title, empty, children }) {
  const list = [children].flat().filter(Boolean);
  return (
    <section className="fa-mgroup" aria-label={title}>
      <h2 className="fa-section-label">{title}</h2>
      {list.length ? <ul className="fa-mcards">{list}</ul> : <p className="fa-muted fa-mgroup-empty">{empty}</p>}
    </section>
  );
}
