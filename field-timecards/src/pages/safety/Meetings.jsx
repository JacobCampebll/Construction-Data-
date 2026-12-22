import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { db, must, friendly } from '../../lib/supabase.js';
import { today, niceDate, niceTime } from '../../lib/dates.js';
import { callFn } from '../../lib/files.js';
import { useLoad, ErrorNote, JobPicker, PdfReady } from '../../components/ui.jsx';
import { Spinner } from '../../components/hj/Feedback.jsx';
import Icon from '../../components/hj/Icon.jsx';
import HistoryFilters, { useHistoryFilters, HISTORY_PRESETS } from '../../components/hj/HistoryFilters.jsx';
import HistoryTable from '../../components/hj/HistoryTable.jsx';
import { useCrumbTail } from '../../components/hj/Breadcrumb.jsx';
import { loadTimecardCrew, crewToAdd, crewRows, crewMessage, PULL_CREW_LABEL } from '../../lib/meetingCrew.js';
import { empName, parseTopic, joinTopic, meetingTypes } from '../../lib/safety.js';
import { meetingAgenda, meetingState, attendeeSignatures } from '../../lib/fieldSafety.js';
import {
  filterHistory, recorderName, shortDate, shortTime, meetingAttendance, attendanceText,
  docsByMeeting, meetingDocNote, filterMeetings, MEETING_DOC_CATEGORY,
} from '../../lib/safetyData.js';
import { SafetyPage, useEmployees, useRecorders, useJobs, sameEmail, blank, filterLine, employeeOptions } from './common.jsx';

// ---------------------------------------------------------------------------
// Data for the meeting report (list, detail page and PDF)
// ---------------------------------------------------------------------------

// job_doc rows for meetings on these jobs. A database or user without access shows none.
async function loadMeetingDocs(jobs) {
  const list = [...new Set((jobs || []).filter(Boolean))];
  if (!list.length) return [];
  const { data, error } = await db.from('job_doc').select('id,job_number,name,category,note,created_at')
    .eq('category', MEETING_DOC_CATEGORY).in('job_number', list).limit(5000);
  return error ? [] : data || [];
}

// The same documents with signed links, from the docs service. Without it, names only.
async function signedDocs(jobNumber, docs) {
  if (!jobNumber || !docs?.length) return docs || [];
  try {
    const r = await callFn('docs', 'GET', `?job_number=${encodeURIComponent(jobNumber)}`, undefined, { timeout: 15000 });
    const byId = Object.fromEntries((r.docs || []).map((d) => [d.id, d]));
    return docs.map((d) => ({ ...d, url: byId[d.id]?.url || '' }));
  } catch {
    return docs;
  }
}

// "1234: JANE SMITH" from app_user.employee_id, else the display name.
async function recorderCodes(emails) {
  const list = [...new Set((emails || []).filter(Boolean).map((e) => e.toLowerCase()))];
  if (!list.length) return {};
  const { data: users } = await db.from('app_user').select('email,display_name,employee_id').in('email', list);
  const ids = [...new Set((users || []).map((u) => u.employee_id).filter(Boolean))];
  const { data: emps } = ids.length ? await db.from('employee').select('id,employee_no').in('id', ids) : { data: [] };
  const no = Object.fromEntries((emps || []).map((e) => [e.id, e.employee_no]));
  const out = {};
  for (const u of users || []) {
    const name = String(u.display_name || u.email).toUpperCase();
    out[String(u.email).toLowerCase()] = no[u.employee_id] ? `${no[u.employee_id]}: ${name}` : name;
  }
  return out;
}

// Everything meetingReportPdf needs, for a list of meetings.
export async function meetingReports(meetings, { attendees, docs, jobText = (n) => n } = {}) {
  const ids = meetings.map((m) => m.id);
  const att = attendees || (ids.length ? must(await db.from('safety_meeting_attendee').select('*').in('meeting_id', ids)) : []);
  const allDocs = docs || await loadMeetingDocs(meetings.map((m) => m.job_number));
  const byMeeting = docsByMeeting(allDocs);
  const empIds = [...new Set(att.map((a) => a.employee_id).filter(Boolean))];
  const { data: emps } = empIds.length ? await db.from('employee').select('id,employee_no').in('id', empIds) : { data: [] };
  const code = Object.fromEntries((emps || []).map((e) => [e.id, e.employee_no]));
  const recs = await recorderCodes(meetings.map((m) => m.created_by)).catch(() => ({}));
  const out = [];
  for (const m of meetings) {
    const { type, subject } = parseTopic(m.topic);
    const list = att.filter((a) => a.meeting_id === m.id).sort((a, b) => String(a.name).localeCompare(String(b.name)));
    out.push({
      meeting: m,
      job: m.job_number ? jobText(m.job_number) : 'Company-wide',
      recorder: recs[String(m.created_by || '').toLowerCase()] || String(m.created_by || '').toUpperCase(),
      type: type || 'Meeting',
      subject,
      attendees: list.map((a) => ({
        code: a.employee_id ? code[a.employee_id] || '' : '', name: a.name, employee: !!a.employee_id,
        onsite: true, attended: !!a.signed_at, signed_at: a.signed_at,
      })),
      // eslint-disable-next-line no-await-in-loop
      docs: await signedDocs(m.job_number, byMeeting[m.id] || []),
    });
  }
  return out;
}

async function meetingsPdf(meetings, opts, extra) {
  const { meetingReportPdf } = await import('../../lib/pdf.js');
  return meetingReportPdf(await meetingReports(meetings, extra), opts);
}

// ---------------------------------------------------------------------------
// /safety/meetings: Meeting History
// ---------------------------------------------------------------------------
export function AttendanceCell({ a }) {
  return (
    <span className="sf-attend">
      <span className="sf-pill">{attendanceText(a)}</span>
      <b>{a.employeesSigned} of {a.employees} employees</b>
      <span className="muted">{a.visitorsSigned} of {a.visitors} visitors</span>
    </span>
  );
}

const viewField = {
  key: 'view', type: 'custom', keys: ['onsite', 'attended'],
  render: (d, set) => {
    const off = !d.employees?.length;
    return (
      <fieldset className="sf-view-opts" disabled={off}>
        <legend><b>View:</b> For the selected Employees, ONLY include meetings where:</legend>
        <label className="hj-radio"><input type="checkbox" checked={!!d.onsite} onChange={(e) => set('onsite', e.target.checked ? '1' : '')} />they were onsite</label>
        <label className="hj-radio"><input type="checkbox" checked={!!d.attended} onChange={(e) => set('attended', e.target.checked ? '1' : '')} />they attended</label>
      </fieldset>
    );
  },
};

export default function Meetings() {
  const nav = useNavigate();
  const [adding, setAdding] = useState(false);
  const [pdf, setPdf] = useState(null);
  const [err, setErr] = useState('');
  const emps = useEmployees();
  const all = useLoad(async () => {
    const { data, error } = await db.from('safety_meeting').select('topic').limit(5000);
    return error ? [] : data || [];
  }, []);
  const topics = useMemo(() => [...new Set((all.data || []).map((m) => m.topic).filter(Boolean))].sort(), [all.data]);
  const subjects = useMemo(() => [...new Set(topics.map((t) => parseTopic(t).subject).filter(Boolean))].sort(), [topics]);
  const types = useMemo(() => meetingTypes(all.data || []), [all.data]);
  const advanced = useMemo(() => [
    { key: 'topics', label: 'Topics', options: topics.map((t) => [t, t]) },
    { key: 'subjects', label: 'Subjects', options: subjects.map((t) => [t, t]) },
    { key: 'type', label: 'Type', type: 'select', options: types.map((t) => [t, t]) },
    { key: 'employees', label: 'Employees', options: employeeOptions(emps.data || []) },
    viewField,
  ], [topics, subjects, types, emps.data]);
  const f = useHistoryFilters({ defaultPreset: 'last7', advanced });
  const v = f.value;
  const list = useLoad(async () => {
    let q = db.from('safety_meeting').select('*').order('meeting_date', { ascending: false }).limit(2000);
    if (v.from) q = q.gte('meeting_date', v.from);
    if (v.to) q = q.lte('meeting_date', v.to);
    return must(await q);
  }, [v.from, v.to]);
  const ids = (list.data || []).map((m) => m.id);
  const att = useLoad(async () => (ids.length
    ? must(await db.from('safety_meeting_attendee').select('meeting_id,employee_id,signed_at').in('meeting_id', ids)) : []), [ids.join(',')]);
  const docs = useLoad(() => loadMeetingDocs((list.data || []).map((m) => m.job_number)), [ids.join(',')]);
  const rec = useRecorders();
  const jobs = useJobs((list.data || []).map((m) => m.job_number));
  const attendance = useMemo(() => {
    const by = {};
    for (const a of att.data || []) (by[a.meeting_id] ||= []).push(a);
    return Object.fromEntries(ids.map((id) => [id, meetingAttendance(by[id] || [])]));
  }, [att.data, ids.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const docMap = useMemo(() => docsByMeeting(docs.data || []), [docs.data]);
  const rows = filterMeetings(
    filterHistory(list.data || [], v, { date: (m) => m.meeting_date, job: (m) => m.job_number || '', recorder: (m) => m.created_by }),
    att.data || [], v, parseTopic,
  );

  async function openOne(m) {
    setErr('');
    try {
      const { showPdf } = await import('../../lib/pdf.js');
      setPdf(showPdf(await meetingsPdf([m], {}, { jobText: jobs.text }), 'Meetings.pdf'));
    } catch (e) { setErr(friendly(e)); }
  }
  async function openDoc(m, d) {
    setErr('');
    const [s] = await signedDocs(m.job_number, [d]);
    if (s?.url) window.open(s.url, '_blank', 'noopener');
    else setErr('This document could not be opened. Try again from the meeting page.');
  }

  const cols = [
    {
      key: 'meeting_date', label: 'Meeting Date', get: (r) => `${r.meeting_date} ${r.created_at || ''}`,
      render: (r) => <span className="sf-dt">{shortDate(r.meeting_date)}<small>{shortTime(r.created_at)}</small></span>,
      csv: (r) => `${shortDate(r.meeting_date)} ${shortTime(r.created_at)}`.trim(),
    },
    { key: 'job', label: 'Job', get: (r) => (r.job_number ? jobs.text(r.job_number) : 'Company-wide') },
    { key: 'recorder', label: 'Recorder', get: (r) => recorderName(r.created_by, rec.names), render: (r) => <span className="sf-upper">{recorderName(r.created_by, rec.names)}</span> },
    { key: 'duration', label: 'Duration (Minutes)', sortable: false, get: () => '—' },
    {
      key: 'attendance', label: 'Attendance', get: (r) => attendance[r.id]?.pct ?? -1,
      csv: (r) => { const a = attendance[r.id] || meetingAttendance([]); return `${attendanceText(a)}; ${a.employeesSigned} of ${a.employees} employees; ${a.visitorsSigned} of ${a.visitors} visitors`; },
      render: (r) => <AttendanceCell a={attendance[r.id] || meetingAttendance([])} />,
    },
    {
      key: 'details', label: 'Meeting Details', get: (r) => r.topic,
      csv: (r) => { const p = parseTopic(r.topic); return `${p.type || 'Meeting'}: ${p.subject}`; },
      render: (r) => {
        const p = parseTopic(r.topic);
        return (
          <span className="sf-details">
            <button type="button" className="sf-under-link" onClick={() => openOne(r)}>{p.type || 'Meeting'}</button>
            <span>{p.subject}</span>
          </span>
        );
      },
    },
    { key: 'leader', label: 'Leader', hidden: true },
    {
      key: 'docs', label: '', sortable: false, get: (r) => (docMap[r.id] || []).length,
      render: (r) => <DocClip docs={docMap[r.id] || []} onOpen={(d) => openDoc(r, d)} />,
    },
  ];
  return (
    <SafetyPage title="Meeting History">
      <HistoryFilters dateLabel="Meeting Date Range" value={v} defaults={f.defaults} onApply={f.apply} advanced={advanced}
        basic={[{ key: 'jobs', label: 'Jobs', options: jobs.options }, { key: 'recorders', label: 'Recorders', options: rec.options }]} />
      {adding && <MeetingForm job={v.jobs.length === 1 ? { job_number: v.jobs[0] } : null} onDone={(id) => { setAdding(false); list.reload(); if (id) nav(`/safety/meetings/${id}`); }} />}
      <ErrorNote error={list.error || att.error || err} />
      <PdfReady pdf={pdf} onClose={() => setPdf(null)} />
      <HistoryTable
        title="Meeting History" fileName="Meetings" subtitle={filterLine(v, HISTORY_PRESETS)}
        columns={cols} rows={rows} loading={list.loading} initialSort={{ key: 'meeting_date', dir: 'desc' }} chooser
        makePdf={(picked, o) => meetingsPdf(picked, o, { jobText: jobs.text })}
        pdfOptions={[{ key: 'attendance', label: 'Attendance' }, { key: 'documents', label: 'Documents' }, { key: 'signatures', label: 'Signatures' }]}
        onRowClick={(r) => nav(`/safety/meetings/${r.id}`)}
        toolbar={!adding && <button type="button" className="btn hj-btn run" onClick={() => setAdding(true)}>New Meeting</button>}
      />
    </SafetyPage>
  );
}

// 📎 on a meeting with documents: one opens it, several open a short menu.
function DocClip({ docs, onOpen }) {
  const [open, setOpen] = useState(false);
  if (!docs.length) return null;
  if (docs.length === 1) {
    return <button type="button" className="sf-clip" aria-label={`Open ${docs[0].name}`} title={docs[0].name} onClick={() => onOpen(docs[0])}><Icon name="paperclip" size={13} /></button>;
  }
  return (
    <span className="hj-chooser">
      <button type="button" className="sf-clip" aria-label={`${docs.length} documents`} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="paperclip" size={13} /><small>{docs.length}</small>
      </button>
      {open && (
        <span className="hj-chooser-menu right" role="menu">
          {docs.map((d) => <button key={d.id} type="button" role="menuitem" className="hj-link-btn" onClick={() => { setOpen(false); onOpen(d); }}>{d.name}</button>)}
        </span>
      )}
    </span>
  );
}

export function MeetingForm({ job, onDone }) {
  const [f, setF] = useState({ meeting_date: today(), type: '', subject: '', leader: '', notes: '' });
  const [pick, setPick] = useState(job);
  const [err, setErr] = useState('');
  async function save(e) {
    e.preventDefault();
    if (!f.subject.trim()) { setErr('Give the meeting a subject.'); return; }
    const { data, error } = await db.from('safety_meeting').insert({
      meeting_date: f.meeting_date, topic: joinTopic(f.type, f.subject), leader: blank(f.leader), notes: blank(f.notes), job_number: pick?.job_number || null,
      status: 'open', agenda: [{ type: f.type || '', subject: f.subject.trim(), covered: false }],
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
      <div className="sf-row">
        <label>Meeting Type
          <select aria-label="Meeting Type" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
            <option value="">Toolbox talk</option>
            {meetingTypes([]).map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        <label className="grow">Subject <input aria-label="Subject" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></label>
      </div>
      <label>Led by <input value={f.leader} onChange={(e) => setF({ ...f, leader: e.target.value })} /></label>
      <label>Notes <textarea rows={3} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></label>
      <ErrorNote error={err} />
      <div className="actions"><button className="btn primary">Save and add attendees</button><button type="button" className="btn" onClick={() => onDone(null)}>Cancel</button></div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// /safety/meetings/:id, laid out like the Safety Meeting Report
// ---------------------------------------------------------------------------
export function MeetingPage({ me }) {
  const { id } = useParams();
  const nav = useNavigate();
  const m = useLoad(async () => must(await db.from('safety_meeting').select('*').eq('id', id).maybeSingle()), [id]);
  const p = parseTopic(m.data?.topic);
  useCrumbTail(m.data ? p.subject || p.type || 'Meeting' : '');
  if (m.loading) return <Spinner />;
  if (!m.data) return <SafetyPage title="Meeting History"><ErrorNote error={m.error || 'This meeting was not found.'} /><Link to="/safety/meetings">← All meetings</Link></SafetyPage>;
  return (
    <SafetyPage title="Meeting History">
      <MeetingDetail meeting={m.data} me={me} onBack={() => nav('/safety/meetings')} onChange={m.reload} />
    </SafetyPage>
  );
}

const KV = ({ k, children }) => <div className="sf-kv"><span>{k}:</span><b>{children || '—'}</b></div>;

export function MeetingDetail({ meeting, me, onBack, onChange }) {
  const emps = useEmployees();
  const rec = useRecorders();
  const jobs = useJobs([meeting.job_number]);
  const [who, setWho] = useState('');
  const [name, setName] = useState('');
  const [attended, setAttended] = useState(true);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [pdf, setPdf] = useState(null);
  const [pulling, setPulling] = useState(false);
  const [crewNote, setCrewNote] = useState('');
  const fileRef = useRef();
  const att = useLoad(async () => must(await db.from('safety_meeting_attendee').select('*').eq('meeting_id', meeting.id).order('name')), [meeting.id]);
  const docs = useLoad(async () => (docsByMeeting(await loadMeetingDocs([meeting.job_number]))[meeting.id] || []), [meeting.id]);
  const canEdit = me.isOffice || sameEmail(meeting.created_by, me.email);
  const run = async (p) => { setErr(''); const { error } = await p; if (error) setErr(friendly(error)); else att.reload(); };
  const { type, subject } = parseTopic(meeting.topic);
  const code = Object.fromEntries((emps.data || []).map((e) => [e.id, e.employee_no]));
  const rows = att.data || [];
  const a = meetingAttendance(rows);
  // Agenda / free notes from the agenda column (older meetings: the packed notes block).
  const agenda = meetingAgenda(meeting);
  const state = meetingState(meeting, rows.some((r) => r.signed_at));
  const sigs = attendeeSignatures(rows, agenda.sigs);

  function add(e) {
    e.preventDefault();
    const emp = (emps.data || []).find((x) => x.id === who);
    const nm = emp ? empName(emp) : name.trim();
    if (!nm) { setErr('Pick an employee or type a name.'); return; }
    setWho(''); setName('');
    run(db.from('safety_meeting_attendee').insert({
      meeting_id: meeting.id, employee_id: emp?.id || null, name: nm, signed_at: attended ? new Date().toISOString() : null,
    }));
  }
  // Reads the job's time cards for the meeting date and adds the people not listed yet, unsigned.
  async function pullTimecard() {
    if (pulling) return;
    setErr(''); setCrewNote('');
    if (!meeting.job_number) { setCrewNote('This meeting has no job, so there is no timecard to pull from.'); return; }
    setPulling(true);
    try {
      const crew = await loadTimecardCrew(db, meeting.job_number, meeting.meeting_date);
      const now = crew.length ? must(await db.from('safety_meeting_attendee').select('id,employee_id,name').eq('meeting_id', meeting.id)) : [];
      const more = crewToAdd(now || [], crew);
      if (more.length) { must(await db.from('safety_meeting_attendee').insert(crewRows(meeting.id, more))); att.reload(); }
      setCrewNote(crewMessage({ found: crew.length, added: more.length, isToday: meeting.meeting_date === today() }));
    } catch (e) { setErr(friendly(e)); }
    setPulling(false);
  }
  async function removeMeeting() {
    if (!window.confirm('Delete this meeting and its sign-in list?')) return;
    const { error } = await db.from('safety_meeting').delete().eq('id', meeting.id);
    if (error) setErr(friendly(error)); else { onChange(); onBack(); }
  }
  async function upload(files) {
    setErr('');
    for (const [i, file] of [...files].entries()) {
      setBusy(`Uploading ${i + 1} of ${files.length}: ${file.name}`);
      try {
        // eslint-disable-next-line no-await-in-loop
        const r = await callFn('docs', 'POST', '', {
          job_number: meeting.job_number, file_name: file.name, name: file.name, category: MEETING_DOC_CATEGORY,
          note: meetingDocNote(meeting.id), content_type: file.type || null, size: file.size,
        });
        // eslint-disable-next-line no-await-in-loop
        const { error } = await db.storage.from(r.bucket).uploadToSignedUrl(r.path, r.token, file, { contentType: file.type || 'application/octet-stream' });
        if (error) {
          // eslint-disable-next-line no-await-in-loop
          await callFn('docs', 'DELETE', `?id=${r.doc.id}`).catch(() => {});
          throw error;
        }
      } catch (e2) { setErr(`${file.name}: ${friendly(e2)}`); break; }
    }
    setBusy('');
    if (fileRef.current) fileRef.current.value = '';
    docs.reload();
  }
  async function openDoc(d) {
    setErr('');
    const [s] = await signedDocs(meeting.job_number, [d]);
    if (s?.url) window.open(s.url, '_blank', 'noopener'); else setErr('This document could not be opened.');
  }
  async function downloadPdf() {
    setErr('');
    try {
      const { showPdf } = await import('../../lib/pdf.js');
      setPdf(showPdf(await meetingsPdf([meeting], {}, { attendees: rows, docs: docs.data || [], jobText: jobs.text }), 'Meetings.pdf'));
    } catch (e) { setErr(friendly(e)); }
  }

  return (
    <section className="panel sf-meeting" aria-label="Meeting">
      <div className="sf-item-head">
        <button type="button" className="hj-link-btn" onClick={onBack}>← All meetings</button>
        <span className="hj-grow" />
        <button type="button" className="btn hj-btn run" onClick={downloadPdf}><Icon name="download" size={12} /> Download PDF</button>
      </div>
      <PdfReady pdf={pdf} onClose={() => setPdf(null)} />
      <h2>{subject || 'Meeting'}</h2>
      <div className="sf-kv-grid">
        <div>
          <KV k="Meeting Date">{niceDate(meeting.meeting_date)}</KV>
          <KV k="Job">{meeting.job_number ? jobs.text(meeting.job_number) : 'Company-wide'}</KV>
          <KV k="Recorder">{recorderName(meeting.created_by, rec.names)}</KV>
          <KV k="Duration">—</KV>
          <KV k="Total training hours">—</KV>
          <KV k="Meeting Type">{type || 'Meeting'}</KV>
          {meeting.leader && <KV k="Led by">{meeting.leader}</KV>}
        </div>
        <div>
          <KV k="Created Date">{meeting.created_at ? niceTime(meeting.created_at) : ''}</KV>
          <KV k="Meeting Sent">—</KV>
          <KV k="Meeting Received">—</KV>
          <KV k="Scheduled For">{niceDate(meeting.meeting_date)}</KV>
          <KV k="Status">{state.charAt(0).toUpperCase() + state.slice(1)}</KV>
        </div>
      </div>
      {agenda.items.length > 1 && (
        <ul className="sf-agenda" aria-label="Agenda">
          {agenda.items.map((it, i) => <li key={`${it.subject}-${i}`}>{it.covered ? '✔ ' : ''}{joinTopic(it.type, it.subject)}</li>)}
        </ul>
      )}
      {agenda.text && <p className="sf-body">{agenda.text}</p>}

      <h3 className="sf-report-head">ATTENDANCE</h3>
      <p className="small">Employees: {a.pct == null ? '—' : `${a.pct}%`} ({a.employees} on site, {a.employeesSigned} attended) · Visitors: {a.visitors}</p>
      {canEdit && (
        <div className="sf-pull-crew">
          <button type="button" className="btn hj-btn outline" disabled={pulling} onClick={pullTimecard}><Icon name="users" size={12} /> {PULL_CREW_LABEL}</button>
          {crewNote && <span className="small" role="status">{crewNote}</span>}
        </div>
      )}
      {att.loading ? <Spinner /> : (
        <table className="sf-report-table">
          <thead><tr><th>Code</th><th>Name</th><th>On-site</th><th>Attended</th>{canEdit && <th aria-label="Actions" />}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.employee_id ? code[r.employee_id] || '' : ''}</td>
                <td>{r.name}</td>
                <td className="center"><span className="sf-ok" aria-label="On-site">✔</span></td>
                <td className="center">
                  {r.signed_at ? <span className="sf-ok" aria-label="Attended">✔</span>
                    : canEdit ? <button type="button" className="hj-link-btn" onClick={() => run(db.from('safety_meeting_attendee').update({ signed_at: new Date().toISOString() }).eq('id', r.id))}>Mark attended</button> : ''}
                </td>
                {canEdit && <td><button type="button" className="hj-link-btn" onClick={() => run(db.from('safety_meeting_attendee').delete().eq('id', r.id))}>Remove</button></td>}
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={canEdit ? 5 : 4} className="muted">No one signed in yet.</td></tr>}
          </tbody>
        </table>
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
          <label className="check"><input type="checkbox" checked={attended} onChange={(e) => setAttended(e.target.checked)} /> Attended</label>
          <button className="btn primary">Add</button>
        </form>
      )}

      <h3 className="sf-report-head">DOCUMENTS</h3>
      {docs.loading ? <Spinner /> : !(docs.data || []).length ? <p className="muted small">No documents.</p> : (
        <ul className="sf-doc-list">
          {docs.data.map((d) => <li key={d.id}><Icon name="paperclip" size={12} /> <button type="button" className="sf-under-link" onClick={() => openDoc(d)}>{d.name}</button></li>)}
        </ul>
      )}
      {canEdit && (meeting.job_number ? (
        <label className="sf-attach">
          <span className="btn hj-btn outline"><Icon name="paperclip" size={12} /> Attach document</span>
          <input ref={fileRef} type="file" multiple className="sr-only" aria-label="Attach document" disabled={!!busy} onChange={(e) => e.target.files.length && upload(e.target.files)} />
        </label>
      ) : <p className="small muted">Pick a job to attach documents.</p>)}
      {busy && <p className="small">{busy}</p>}

      <h3 className="sf-report-head">SIGNATURES</h3>
      {!rows.some((r) => r.signed_at) ? <p className="muted small">No signatures yet.</p> : (
        <ul className="sf-sign-list">
          {rows.filter((r) => r.signed_at).map((r) => <li key={r.id}>{r.name} — signed {niceTime(r.signed_at)}{sigs[r.id] ? ' (signature on file)' : ''}</li>)}
        </ul>
      )}

      <ErrorNote error={err || att.error || emps.error} />
      {canEdit && <div className="actions"><button type="button" className="btn danger" onClick={removeMeeting}>Delete meeting</button></div>}
    </section>
  );
}
