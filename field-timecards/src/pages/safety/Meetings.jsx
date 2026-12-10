import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { db, must, friendly } from '../../lib/supabase.js';
import { today, niceDate, niceTime } from '../../lib/dates.js';
import { useLoad, ErrorNote, JobPicker } from '../../components/ui.jsx';
import { Spinner } from '../../components/hj/Feedback.jsx';
import HistoryFilters, { useHistoryFilters, HISTORY_PRESETS } from '../../components/hj/HistoryFilters.jsx';
import HistoryTable from '../../components/hj/HistoryTable.jsx';
import { useCrumbTail } from '../../components/hj/Breadcrumb.jsx';
import { empName } from '../../lib/safety.js';
import { filterHistory, recorderName, shortDate } from '../../lib/safetyData.js';
import { SafetyPage, useEmployees, useRecorders, useJobs, sameEmail, blank, filterLine } from './common.jsx';

// /safety/meetings: Meeting History (TACCon keeps New Meeting; HCSS creates them on the phone).
export default function Meetings() {
  const nav = useNavigate();
  const [adding, setAdding] = useState(false);
  const f = useHistoryFilters({ defaultPreset: 'last7' });
  const v = f.value;
  const list = useLoad(async () => {
    let q = db.from('safety_meeting').select('*').order('meeting_date', { ascending: false }).limit(2000);
    if (v.from) q = q.gte('meeting_date', v.from);
    if (v.to) q = q.lte('meeting_date', v.to);
    return must(await q);
  }, [v.from, v.to]);
  const ids = (list.data || []).map((m) => m.id);
  const att = useLoad(async () => (ids.length
    ? must(await db.from('safety_meeting_attendee').select('meeting_id,signed_at').in('meeting_id', ids)) : []), [ids.join(',')]);
  const rec = useRecorders();
  const jobs = useJobs((list.data || []).map((m) => m.job_number));
  const counts = useMemo(() => {
    const c = {};
    for (const a of att.data || []) c[a.meeting_id] = (c[a.meeting_id] || 0) + 1;
    return c;
  }, [att.data]);
  const rows = filterHistory(list.data || [], v, { date: (m) => m.meeting_date, job: (m) => m.job_number || '', recorder: (m) => m.created_by });

  const cols = [
    { key: 'meeting_date', label: 'Date', render: (r) => shortDate(r.meeting_date), csv: (r) => shortDate(r.meeting_date) },
    { key: 'job', label: 'Job', get: (r) => jobs.text(r.job_number) },
    { key: 'topic', label: 'Topic', render: (r) => <Link to={`/safety/meetings/${r.id}`}>{r.topic}</Link>, get: (r) => r.topic },
    { key: 'leader', label: 'Leader' },
    { key: 'attendees', label: 'Attendees', num: true, get: (r) => counts[r.id] || 0 },
    { key: 'recorder', label: 'Recorder', get: (r) => recorderName(r.created_by, rec.names) },
  ];
  return (
    <SafetyPage title="Meeting History">
      <HistoryFilters dateLabel="Meeting Date Range" value={v} defaults={f.defaults} onApply={f.apply}
        basic={[{ key: 'jobs', label: 'Jobs', options: jobs.options }, { key: 'recorders', label: 'Recorders', options: rec.options }]} />
      {adding && <MeetingForm job={v.jobs.length === 1 ? { job_number: v.jobs[0] } : null} onDone={(id) => { setAdding(false); list.reload(); if (id) nav(`/safety/meetings/${id}`); }} />}
      <ErrorNote error={list.error || att.error} />
      <HistoryTable
        title="Meeting History" fileName="meetings" subtitle={filterLine(v, HISTORY_PRESETS)}
        columns={cols} rows={rows} loading={list.loading} initialSort={{ key: 'meeting_date', dir: 'desc' }}
        toolbar={!adding && <button type="button" className="btn hj-btn run" onClick={() => setAdding(true)}>New Meeting</button>}
      />
    </SafetyPage>
  );
}

export function MeetingForm({ job, onDone }) {
  const [f, setF] = useState({ meeting_date: today(), topic: '', leader: '', notes: '' });
  const [pick, setPick] = useState(job);
  const [err, setErr] = useState('');
  async function save(e) {
    e.preventDefault();
    if (!f.topic.trim()) { setErr('Give the meeting a topic.'); return; }
    const { data, error } = await db.from('safety_meeting').insert({
      meeting_date: f.meeting_date, topic: f.topic.trim(), leader: blank(f.leader), notes: blank(f.notes), job_number: pick?.job_number || null,
    }).select('id').single();
    if (error) setErr(friendly(error)); else onDone(data?.id);
  }
  return (
    <form className="panel stack sf-form" onSubmit={save} aria-label="New Meeting">
      <h2>New Meeting</h2>
      <div className="sf-row">
        <label>Date <input type="date" value={f.meeting_date} onChange={(e) => setF({ ...f, meeting_date: e.target.value })} /></label>
        <label className="grow">Job <JobPicker value={pick} onChange={setPick} placeholder="Job (optional)" /></label>
      </div>
      <label>Topic <input value={f.topic} placeholder="Toolbox talk" onChange={(e) => setF({ ...f, topic: e.target.value })} /></label>
      <label>Led by <input value={f.leader} onChange={(e) => setF({ ...f, leader: e.target.value })} /></label>
      <label>Notes <textarea rows={3} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></label>
      <ErrorNote error={err} />
      <div className="actions"><button className="btn primary">Save and add attendees</button><button type="button" className="btn" onClick={() => onDone(null)}>Cancel</button></div>
    </form>
  );
}

// /safety/meetings/:id
export function MeetingPage({ me }) {
  const { id } = useParams();
  const nav = useNavigate();
  const m = useLoad(async () => must(await db.from('safety_meeting').select('*').eq('id', id).maybeSingle()), [id]);
  useCrumbTail(m.data?.topic);
  if (m.loading) return <Spinner />;
  if (!m.data) return <SafetyPage title="Meeting History"><ErrorNote error={m.error || 'This meeting was not found.'} /><Link to="/safety/meetings">← All meetings</Link></SafetyPage>;
  return (
    <SafetyPage title="Meeting History">
      <MeetingDetail meeting={m.data} me={me} onBack={() => nav('/safety/meetings')} onChange={m.reload} />
    </SafetyPage>
  );
}

export function MeetingDetail({ meeting, me, onBack, onChange }) {
  const emps = useEmployees();
  const [who, setWho] = useState('');
  const [name, setName] = useState('');
  const [err, setErr] = useState('');
  const att = useLoad(async () => must(await db.from('safety_meeting_attendee').select('*').eq('meeting_id', meeting.id).order('name')), [meeting.id]);
  const canEdit = me.isOffice || sameEmail(meeting.created_by, me.email);
  const run = async (p) => { setErr(''); const { error } = await p; if (error) setErr(friendly(error)); else att.reload(); };
  function add(e) {
    e.preventDefault();
    const emp = (emps.data || []).find((x) => x.id === who);
    const nm = emp ? empName(emp) : name.trim();
    if (!nm) { setErr('Pick an employee or type a name.'); return; }
    setWho(''); setName('');
    run(db.from('safety_meeting_attendee').insert({ meeting_id: meeting.id, employee_id: emp?.id || null, name: nm, signed_at: new Date().toISOString() }));
  }
  async function removeMeeting() {
    if (!window.confirm('Delete this meeting and its sign-in list?')) return;
    const { error } = await db.from('safety_meeting').delete().eq('id', meeting.id);
    if (error) setErr(friendly(error)); else { onChange(); onBack(); }
  }
  const rows = att.data || [];
  return (
    <section className="panel" aria-label="Meeting">
      <button type="button" className="hj-link-btn" onClick={onBack}>← All meetings</button>
      <h2>{meeting.topic}</h2>
      <p className="small muted">{niceDate(meeting.meeting_date)}{meeting.job_number ? ` · Job ${meeting.job_number}` : ''}{meeting.leader ? ` · Led by ${meeting.leader}` : ''} · Entered by {meeting.created_by}</p>
      {meeting.notes && <p className="sf-body">{meeting.notes}</p>}
      <h3>Attendees ({rows.length})</h3>
      {att.loading ? <Spinner /> : !rows.length ? <p className="muted">No one signed in yet.</p> : (
        <ul className="sf-attendees">
          {rows.map((a) => (
            <li key={a.id}>
              <b>{a.name}</b>{' '}
              {a.signed_at ? <span className="tag ok-tag">Signed {niceTime(a.signed_at)}</span> : <span className="tag warn">Not signed</span>}
              {canEdit && !a.signed_at && <button type="button" className="hj-link-btn" onClick={() => run(db.from('safety_meeting_attendee').update({ signed_at: new Date().toISOString() }).eq('id', a.id))}>Mark signed</button>}
              {canEdit && <button type="button" className="hj-link-btn" onClick={() => run(db.from('safety_meeting_attendee').delete().eq('id', a.id))}>Remove</button>}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <form className="sf-row" onSubmit={add} aria-label="Add attendee">
          <label className="grow">Employee
            <select value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="">Pick an employee…</option>
              {(emps.data || []).map((x) => <option key={x.id} value={x.id}>{empName(x)}{x.employee_no ? ` (${x.employee_no})` : ''}</option>)}
            </select>
          </label>
          <label className="grow">or name <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Visitor or sub" /></label>
          <button className="btn primary">Add</button>
        </form>
      )}
      <ErrorNote error={err || att.error || emps.error} />
      {canEdit && <div className="actions"><button type="button" className="btn danger" onClick={removeMeeting}>Delete meeting</button></div>}
    </section>
  );
}
