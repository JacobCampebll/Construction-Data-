import { useMemo, useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { db, must, friendly } from '../lib/supabase.js';
import { useMyCapabilities } from '../lib/capabilities.js';
import { today, niceDate, niceTime } from '../lib/dates.js';
import { useLoad, ErrorNote, JobPicker } from '../components/ui.jsx';
import DataGrid from '../components/hj/DataGrid.jsx';
import { Spinner } from '../components/hj/Feedback.jsx';
import { safeUrl } from '../lib/integrations.js';
import {
  OBSERVATION_KINDS, INCIDENT_TYPES, SEVERITIES, INCIDENT_STATUS, CERT_KINDS, CERT_STATE_TEXT,
  label, incidentActions, canEditIncident, validateIncident, certState, empName,
} from '../lib/safety.js';

export const SAFETY_TABS = [
  ['observations', 'Observations'],
  ['meetings', 'Toolbox Talks'],
  ['incidents', 'Incidents'],
  ['certs', 'Certifications'],
  ['sds', 'SDS Library'],
];

const sameEmail = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();
const blank = (v) => (String(v ?? '').trim() || null);

function useEmployees() {
  return useLoad(async () => must(await db.from('employee')
    .select('id,employee_no,first_name,last_name').eq('active', true).order('last_name').order('first_name').limit(5000)), []);
}

function Select({ value, onChange, options, ...p }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} {...p}>
      {options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
    </select>
  );
}

// ---------------------------------------------------------------------------
// Observations: anyone posts; comments under each.
// ---------------------------------------------------------------------------
function ObservationsTab({ job, me }) {
  const [form, setForm] = useState({ kind: 'observation', body: '' });
  const [err, setErr] = useState('');
  const [open, setOpen] = useState(null);
  const list = useLoad(async () => {
    let q = db.from('safety_observation').select('*').order('observed_at', { ascending: false }).limit(200);
    if (job) q = q.eq('job_number', job.job_number);
    return must(await q);
  }, [job?.job_number]);
  const ids = (list.data || []).map((o) => o.id);
  const comments = useLoad(async () => (ids.length
    ? must(await db.from('safety_observation_comment').select('*').in('observation_id', ids).order('created_at'))
    : []), [ids.join(',')]);

  async function post(e) {
    e.preventDefault();
    setErr('');
    if (!form.body.trim()) { setErr('Write what you saw.'); return; }
    const { error } = await db.from('safety_observation').insert({ kind: form.kind, body: form.body.trim(), job_number: job?.job_number || null });
    if (error) { setErr(friendly(error)); return; }
    setForm({ kind: form.kind, body: '' });
    list.reload();
  }
  async function remove(o) {
    if (!window.confirm('Delete this observation?')) return;
    const { error } = await db.from('safety_observation').delete().eq('id', o.id);
    if (error) setErr(friendly(error)); else list.reload();
  }

  return (
    <>
      <form className="panel stack sf-form" onSubmit={post} aria-label="New observation">
        <h2>New observation{job ? ` · ${job.job_number}` : ''}</h2>
        <div className="sf-row">
          <label>Kind <Select value={form.kind} onChange={(kind) => setForm({ ...form, kind })} options={OBSERVATION_KINDS} aria-label="Kind" /></label>
        </div>
        <label>What did you see?
          <textarea rows={3} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
        </label>
        {!job && <p className="small muted">Pick a job above to tie it to a job, or post it company-wide.</p>}
        <div className="actions"><button className="btn primary">Post observation</button></div>
      </form>
      <ErrorNote error={err || list.error || comments.error} />
      {list.loading ? <Spinner /> : !list.data?.length ? <p className="muted">No observations yet.</p> : (
        <ul className="sf-feed">
          {list.data.map((o) => {
            const mine = (comments.data || []).filter((c) => c.observation_id === o.id);
            const canDel = me.isOffice || me.isSafety || sameEmail(o.created_by, me.email);
            return (
              <li key={o.id} className="panel sf-item">
                <div className="sf-item-head">
                  <span className={`tag sf-kind-${o.kind}`}>{label(OBSERVATION_KINDS, o.kind)}</span>
                  {o.job_number && <b>{o.job_number}</b>}
                  <span className="small muted">{o.created_by} · {niceTime(o.observed_at)}</span>
                  {canDel && <button type="button" className="hj-link-btn sf-del" onClick={() => remove(o)}>Delete</button>}
                </div>
                <p className="sf-body">{o.body}</p>
                <button type="button" className="hj-link-btn" onClick={() => setOpen(open === o.id ? null : o.id)}>
                  {mine.length ? `${mine.length} comment${mine.length > 1 ? 's' : ''}` : 'Comment'}
                </button>
                {open === o.id && <Comments obs={o} rows={mine} me={me} onChange={comments.reload} />}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

function Comments({ obs, rows, me, onChange }) {
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  async function add(e) {
    e.preventDefault();
    if (!text.trim()) return;
    const { error } = await db.from('safety_observation_comment').insert({ observation_id: obs.id, body: text.trim() });
    if (error) setErr(friendly(error)); else { setText(''); onChange(); }
  }
  async function remove(c) {
    const { error } = await db.from('safety_observation_comment').delete().eq('id', c.id);
    if (error) setErr(friendly(error)); else onChange();
  }
  return (
    <div className="sf-comments">
      {rows.map((c) => (
        <p key={c.id} className="small"><b>{c.created_by}</b> <span className="muted">{niceTime(c.created_at)}</span><br />{c.body}
          {(me.isOffice || sameEmail(c.created_by, me.email)) && <> <button type="button" className="hj-link-btn" onClick={() => remove(c)}>Delete</button></>}
        </p>
      ))}
      <form className="sf-row" onSubmit={add}>
        <input aria-label="Comment" placeholder="Add a comment" value={text} onChange={(e) => setText(e.target.value)} className="grow" />
        <button className="btn">Add</button>
      </form>
      <ErrorNote error={err} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Toolbox talks (safety meetings) with attendees.
// ---------------------------------------------------------------------------
function MeetingsTab({ job, me }) {
  const [sel, setSel] = useState(null);
  const [adding, setAdding] = useState(false);
  const list = useLoad(async () => {
    let q = db.from('safety_meeting').select('*').order('meeting_date', { ascending: false }).limit(200);
    if (job) q = q.eq('job_number', job.job_number);
    return must(await q);
  }, [job?.job_number]);
  const current = (list.data || []).find((m) => m.id === sel);
  if (current) return <MeetingDetail meeting={current} me={me} onBack={() => setSel(null)} onChange={list.reload} />;
  const cols = [
    { key: 'meeting_date', label: 'Date', render: (r) => niceDate(r.meeting_date) },
    { key: 'topic', label: 'Topic', render: (r) => <button type="button" className="hj-link-btn" onClick={() => setSel(r.id)}>{r.topic}</button>, get: (r) => r.topic },
    { key: 'job_number', label: 'Job' },
    { key: 'leader', label: 'Leader' },
    { key: 'created_by', label: 'Entered by' },
  ];
  return (
    <>
      <div className="actions compact">
        {!adding && <button className="btn primary" onClick={() => setAdding(true)}>New toolbox talk</button>}
      </div>
      {adding && <MeetingForm job={job} onDone={(id) => { setAdding(false); list.reload(); if (id) setSel(id); }} />}
      <ErrorNote error={list.error} />
      {list.loading ? <Spinner /> : <DataGrid columns={cols} rows={list.data || []} rowKey="id" exportName="toolbox_talks" emptyText="No toolbox talks yet" />}
    </>
  );
}

function MeetingForm({ job, onDone }) {
  const [f, setF] = useState({ meeting_date: today(), topic: '', leader: '', notes: '' });
  const [pick, setPick] = useState(job);
  const [err, setErr] = useState('');
  async function save(e) {
    e.preventDefault();
    if (!f.topic.trim()) { setErr('Give the talk a topic.'); return; }
    const { data, error } = await db.from('safety_meeting').insert({
      meeting_date: f.meeting_date, topic: f.topic.trim(), leader: blank(f.leader), notes: blank(f.notes), job_number: pick?.job_number || null,
    }).select('id').single();
    if (error) setErr(friendly(error)); else onDone(data?.id);
  }
  return (
    <form className="panel stack sf-form" onSubmit={save} aria-label="New toolbox talk">
      <h2>New toolbox talk</h2>
      <div className="sf-row">
        <label>Date <input type="date" value={f.meeting_date} onChange={(e) => setF({ ...f, meeting_date: e.target.value })} /></label>
        <label className="grow">Job <JobPicker value={pick} onChange={setPick} placeholder="Job (optional)" /></label>
      </div>
      <label>Topic <input value={f.topic} onChange={(e) => setF({ ...f, topic: e.target.value })} /></label>
      <label>Led by <input value={f.leader} onChange={(e) => setF({ ...f, leader: e.target.value })} /></label>
      <label>Notes <textarea rows={3} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></label>
      <ErrorNote error={err} />
      <div className="actions"><button className="btn primary">Save and add attendees</button><button type="button" className="btn" onClick={() => onDone(null)}>Cancel</button></div>
    </form>
  );
}

function MeetingDetail({ meeting, me, onBack, onChange }) {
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
    if (!window.confirm('Delete this toolbox talk and its sign-in list?')) return;
    const { error } = await db.from('safety_meeting').delete().eq('id', meeting.id);
    if (error) setErr(friendly(error)); else { onChange(); onBack(); }
  }
  const rows = att.data || [];
  return (
    <section className="panel" aria-label="Toolbox talk">
      <button type="button" className="hj-link-btn" onClick={onBack}>← All toolbox talks</button>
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
      {canEdit && <div className="actions"><button type="button" className="btn danger" onClick={removeMeeting}>Delete toolbox talk</button></div>}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Incidents: report, review, lock and close (safety), collaborators.
// ---------------------------------------------------------------------------
function IncidentsTab({ job, me }) {
  const [sel, setSel] = useState(null);
  const [adding, setAdding] = useState(false);
  const list = useLoad(async () => {
    let q = db.from('safety_incident').select('*').order('occurred_at', { ascending: false }).limit(300);
    if (job) q = q.eq('job_number', job.job_number);
    return must(await q);
  }, [job?.job_number]);
  const collabs = useLoad(async () => must(await db.from('safety_incident_collaborator').select('*')), [list.data]);
  const current = (list.data || []).find((i) => i.id === sel);
  if (current) {
    return <IncidentDetail inc={current} me={me} collaborators={(collabs.data || []).filter((c) => c.incident_id === current.id)}
      onBack={() => setSel(null)} onChange={() => { list.reload(); }} />;
  }
  const cols = [
    { key: 'occurred_at', label: 'When', render: (r) => niceTime(r.occurred_at), get: (r) => r.occurred_at },
    { key: 'incident_type', label: 'Type', render: (r) => <button type="button" className="hj-link-btn" onClick={() => setSel(r.id)}>{label(INCIDENT_TYPES, r.incident_type)}</button>, get: (r) => label(INCIDENT_TYPES, r.incident_type) },
    { key: 'severity', label: 'Severity', get: (r) => label(SEVERITIES, r.severity) },
    { key: 'job_number', label: 'Job' },
    { key: 'location', label: 'Location' },
    { key: 'status', label: 'Status', render: (r) => <span className={`tag sf-st-${r.status}`}>{INCIDENT_STATUS[r.status]}</span>, get: (r) => INCIDENT_STATUS[r.status] },
    { key: 'created_by', label: 'Reported by' },
  ];
  return (
    <>
      <div className="actions compact">
        {!adding && <button className="btn primary" onClick={() => setAdding(true)}>Report an incident</button>}
      </div>
      <p className="small muted">You see incidents you reported or were added to. Office and safety see all of them.</p>
      {adding && <IncidentForm job={job} onDone={(id) => { setAdding(false); list.reload(); if (id) setSel(id); }} />}
      <ErrorNote error={list.error} />
      {list.loading ? <Spinner /> : <DataGrid columns={cols} rows={list.data || []} rowKey="id" exportName="incidents" emptyText="No incidents" />}
    </>
  );
}

const nowLocal = () => {
  const d = new Date(); d.setSeconds(0, 0);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

function IncidentForm({ job, onDone }) {
  const emps = useEmployees();
  const [pick, setPick] = useState(job);
  const [f, setF] = useState({ occurred_at: nowLocal(), incident_type: 'near_miss', severity: 'minor', location: '', description: '', injured_employee_id: '' });
  const [err, setErr] = useState('');
  async function save(e) {
    e.preventDefault();
    const errs = validateIncident(f);
    if (errs.length) { setErr(errs.join(' ')); return; }
    const { data, error } = await db.from('safety_incident').insert({
      occurred_at: new Date(f.occurred_at).toISOString(),
      incident_type: f.incident_type,
      severity: f.severity,
      location: blank(f.location),
      description: f.description.trim(),
      injured_employee_id: f.injured_employee_id || null,
      job_number: pick?.job_number || null,
    }).select('id').single();
    if (error) setErr(friendly(error)); else onDone(data?.id);
  }
  return (
    <form className="panel stack sf-form" onSubmit={save} aria-label="Report an incident">
      <h2>Report an incident</h2>
      <div className="sf-row">
        <label>When <input type="datetime-local" value={f.occurred_at} onChange={(e) => setF({ ...f, occurred_at: e.target.value })} /></label>
        <label>Type <Select value={f.incident_type} onChange={(v) => setF({ ...f, incident_type: v })} options={INCIDENT_TYPES} aria-label="Type" /></label>
        <label>Severity <Select value={f.severity} onChange={(v) => setF({ ...f, severity: v })} options={SEVERITIES} aria-label="Severity" /></label>
      </div>
      <div className="sf-row">
        <label className="grow">Job <JobPicker value={pick} onChange={setPick} placeholder="Job (optional)" /></label>
        <label className="grow">Where on the job <input value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} /></label>
      </div>
      {f.incident_type === 'injury' && (
        <label>Injured employee
          <select value={f.injured_employee_id} onChange={(e) => setF({ ...f, injured_employee_id: e.target.value })}>
            <option value="">Not an employee / unknown</option>
            {(emps.data || []).map((x) => <option key={x.id} value={x.id}>{empName(x)}</option>)}
          </select>
        </label>
      )}
      <label>What happened <textarea rows={4} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
      <ErrorNote error={err} />
      <div className="actions"><button className="btn primary">Submit report</button><button type="button" className="btn" onClick={() => onDone(null)}>Cancel</button></div>
    </form>
  );
}

function IncidentDetail({ inc, me, collaborators, onBack, onChange }) {
  const canLock = me.isSafety || me.isAdmin;
  const canEdit = canEditIncident(inc, { email: me.email, isAdmin: me.isAdmin, isSafety: me.isSafety, collaborators });
  const [edit, setEdit] = useState(null);
  const [err, setErr] = useState('');
  const [collab, setCollab] = useState({ email: '', can_edit: false });
  const [extra, setExtra] = useState([]);
  const people = [...collaborators, ...extra.filter((x) => !collaborators.some((c) => sameEmail(c.email, x.email)))];
  const run = async (p, after) => { setErr(''); const { error } = await p; if (error) setErr(friendly(error)); else { after?.(); onChange(); } };

  return (
    <section className="panel" aria-label="Incident">
      <button type="button" className="hj-link-btn" onClick={onBack}>← All incidents</button>
      <div className="sf-item-head">
        <h2>{label(INCIDENT_TYPES, inc.incident_type)} · {label(SEVERITIES, inc.severity)}</h2>
        <span className={`tag sf-st-${inc.status}`}>{INCIDENT_STATUS[inc.status]}</span>
      </div>
      <p className="small muted">{niceTime(inc.occurred_at)}{inc.job_number ? ` · Job ${inc.job_number}` : ''}{inc.location ? ` · ${inc.location}` : ''} · Reported by {inc.created_by}
        {inc.locked_by ? ` · Locked by ${inc.locked_by} ${niceTime(inc.locked_at)}` : ''}</p>
      {edit ? (
        <div className="stack">
          <div className="sf-row">
            <label>Severity <Select value={edit.severity} onChange={(v) => setEdit({ ...edit, severity: v })} options={SEVERITIES} aria-label="Severity" /></label>
            <label className="grow">Where on the job <input value={edit.location || ''} onChange={(e) => setEdit({ ...edit, location: e.target.value })} /></label>
          </div>
          <label>What happened <textarea rows={5} value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></label>
          <div className="actions">
            <button className="btn primary" onClick={() => {
              if (!edit.description.trim()) { setErr('Describe what happened.'); return; }
              run(db.from('safety_incident').update({ severity: edit.severity, location: blank(edit.location), description: edit.description.trim() }).eq('id', inc.id), () => setEdit(null));
            }}>Save</button>
            <button className="btn" onClick={() => setEdit(null)}>Cancel</button>
          </div>
        </div>
      ) : (
        <>
          <p className="sf-body">{inc.description}</p>
          <div className="actions">
            {canEdit && <button className="btn" onClick={() => setEdit({ severity: inc.severity, location: inc.location, description: inc.description })}>Edit</button>}
            {incidentActions(inc.status, { canLock, canEdit }).map(([to, text]) => (
              <button key={text} className="btn" onClick={() => run(db.from('safety_incident').update({ status: to }).eq('id', inc.id))}>{text}</button>
            ))}
          </div>
          {!canEdit && <p className="small muted">{inc.status === 'locked' || inc.status === 'closed' ? 'This report is locked. Only safety can change it now.' : 'You can read this report but not change it.'}</p>}
        </>
      )}
      <h3>People on this report</h3>
      {!people.length ? <p className="small muted">Only the reporter, office and safety can see it.</p> : (
        <ul className="sf-attendees">
          {people.map((c) => (
            <li key={c.email}><b>{c.email}</b> <span className="tag">{c.can_edit ? 'Can edit' : 'Can read'}</span>
              {canEdit && <button type="button" className="hj-link-btn" onClick={() => run(
                db.from('safety_incident_collaborator').delete().eq('incident_id', inc.id).eq('email', c.email),
                () => setExtra(extra.filter((x) => x.email !== c.email)),
              )}>Remove</button>}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <form className="sf-row" aria-label="Add a person" onSubmit={(e) => {
          e.preventDefault();
          const email = collab.email.trim().toLowerCase();
          if (!email) return;
          run(db.from('safety_incident_collaborator').insert({ incident_id: inc.id, email, can_edit: collab.can_edit, added_by: me.email }),
            () => { setExtra([...extra, { incident_id: inc.id, email, can_edit: collab.can_edit }]); setCollab({ email: '', can_edit: false }); });
        }}>
          <label className="grow">Add a person (their TACCon email)
            <input type="email" value={collab.email} onChange={(e) => setCollab({ ...collab, email: e.target.value })} />
          </label>
          <label className="check"><input type="checkbox" checked={collab.can_edit} onChange={(e) => setCollab({ ...collab, can_edit: e.target.checked })} /> Can edit</label>
          <button className="btn">Add</button>
        </form>
      )}
      <ErrorNote error={err} />
    </section>
  );
}

// ---------------------------------------------------------------------------
// Certifications and training per employee.
// ---------------------------------------------------------------------------
function CertsTab({ me }) {
  const emps = useEmployees();
  const [show, setShow] = useState('all');
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState('');
  const canWrite = me.isOffice || me.isSafety;
  const list = useLoad(async () => must(await db.from('employee_cert').select('*').order('expires_on', { ascending: true, nullsFirst: false }).limit(5000)), []);
  const byId = useMemo(() => Object.fromEntries((emps.data || []).map((e) => [e.id, e])), [emps.data]);
  const day = today();
  const rows = (list.data || [])
    .map((c) => ({ ...c, employee: empName(byId[c.employee_id]) || '(inactive employee)', state: certState(c.expires_on, day) }))
    .filter((c) => show === 'all' || (show === 'due' && (c.state === 'expired' || c.state === 'soon')));
  const cols = [
    { key: 'employee', label: 'Employee' },
    { key: 'kind', label: 'Kind', get: (r) => label(CERT_KINDS, r.kind) },
    { key: 'name', label: 'Name' },
    { key: 'number', label: 'Number' },
    { key: 'issuer', label: 'Issued by' },
    { key: 'issued_on', label: 'Issued', render: (r) => (r.issued_on ? niceDate(r.issued_on) : '') },
    { key: 'expires_on', label: 'Expires', render: (r) => (r.expires_on ? niceDate(r.expires_on) : '') },
    { key: 'state', label: 'Status', render: (r) => <span className={`tag sf-cert-${r.state}`}>{CERT_STATE_TEXT[r.state]}</span>, get: (r) => CERT_STATE_TEXT[r.state] },
    ...(canWrite ? [{ key: 'del', label: '', render: (r) => <button type="button" className="hj-link-btn" onClick={async () => {
      if (!window.confirm(`Delete ${r.name} for ${r.employee}?`)) return;
      const { error } = await db.from('employee_cert').delete().eq('id', r.id);
      if (error) setErr(friendly(error)); else list.reload();
    }}>Delete</button>, get: () => '' }] : []),
  ];
  return (
    <>
      <div className="actions compact">
        <label className="sf-inline">Show <Select value={show} onChange={setShow} options={[['all', 'All'], ['due', 'Expired or due in 30 days']]} aria-label="Show" /></label>
        {canWrite && !adding && <button className="btn primary" onClick={() => setAdding(true)}>Add certification</button>}
      </div>
      {adding && <CertForm emps={emps.data || []} onDone={() => { setAdding(false); list.reload(); }} />}
      <ErrorNote error={err || list.error || emps.error} />
      {list.loading ? <Spinner /> : <DataGrid columns={cols} rows={rows} rowKey="id" exportName="certifications" emptyText="No certifications" />}
      {!canWrite && <p className="small muted">Office and safety add certifications.</p>}
    </>
  );
}

function CertForm({ emps, onDone }) {
  const [f, setF] = useState({ employee_id: '', kind: 'cert', name: '', number: '', issuer: '', issued_on: '', expires_on: '' });
  const [err, setErr] = useState('');
  async function save(e) {
    e.preventDefault();
    if (!f.employee_id || !f.name.trim()) { setErr('Pick an employee and name the certification.'); return; }
    if (f.issued_on && f.expires_on && f.expires_on < f.issued_on) { setErr('It expires before it was issued.'); return; }
    const { error } = await db.from('employee_cert').insert({
      employee_id: f.employee_id, kind: f.kind, name: f.name.trim(), number: blank(f.number), issuer: blank(f.issuer),
      issued_on: f.issued_on || null, expires_on: f.expires_on || null,
    });
    if (error) setErr(friendly(error)); else onDone();
  }
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="panel stack sf-form" onSubmit={save} aria-label="Add certification">
      <h2>Add certification</h2>
      <div className="sf-row">
        <label className="grow">Employee
          <select value={f.employee_id} onChange={set('employee_id')}>
            <option value="">Pick an employee…</option>
            {emps.map((x) => <option key={x.id} value={x.id}>{empName(x)}{x.employee_no ? ` (${x.employee_no})` : ''}</option>)}
          </select>
        </label>
        <label>Kind <Select value={f.kind} onChange={(v) => setF({ ...f, kind: v })} options={CERT_KINDS} aria-label="Kind" /></label>
      </div>
      <div className="sf-row">
        <label className="grow">Name <input value={f.name} onChange={set('name')} placeholder="OSHA 10, CDL Class A, flagger…" /></label>
        <label>Number <input value={f.number} onChange={set('number')} /></label>
        <label>Issued by <input value={f.issuer} onChange={set('issuer')} /></label>
      </div>
      <div className="sf-row">
        <label>Issued <input type="date" value={f.issued_on} onChange={set('issued_on')} /></label>
        <label>Expires <input type="date" value={f.expires_on} onChange={set('expires_on')} /></label>
      </div>
      <ErrorNote error={err} />
      <div className="actions"><button className="btn primary">Save</button><button type="button" className="btn" onClick={onDone}>Cancel</button></div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// SDS (safety data sheet) library.
// ---------------------------------------------------------------------------
function SdsTab({ me }) {
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState('');
  const canWrite = me.isOffice || me.isSafety;
  const list = useLoad(async () => must(await db.from('msds_item').select('*').eq('active', true).order('product_name').limit(5000)), []);
  const s = q.trim().toLowerCase();
  const rows = (list.data || []).filter((r) => !s || `${r.product_name} ${r.manufacturer || ''}`.toLowerCase().includes(s));
  const cols = [
    { key: 'product_name', label: 'Product' },
    { key: 'manufacturer', label: 'Manufacturer' },
    { key: 'revision_date', label: 'Revised', render: (r) => (r.revision_date ? niceDate(r.revision_date) : '') },
    { key: 'url', label: 'Sheet', render: (r) => (safeUrl(r.url) ? <a href={safeUrl(r.url)} target="_blank" rel="noopener noreferrer">Open SDS</a> : <span className="muted">No link</span>), get: (r) => r.url || '' },
    ...(canWrite ? [{ key: 'off', label: '', render: (r) => <button type="button" className="hj-link-btn" onClick={async () => {
      const { error } = await db.from('msds_item').update({ active: false }).eq('id', r.id);
      if (error) setErr(friendly(error)); else list.reload();
    }}>Remove</button>, get: () => '' }] : []),
  ];
  return (
    <>
      <div className="actions compact">
        <input aria-label="Search SDS" placeholder="Search product or manufacturer" value={q} onChange={(e) => setQ(e.target.value)} />
        {canWrite && !adding && <button className="btn primary" onClick={() => setAdding(true)}>Add SDS</button>}
      </div>
      {adding && <SdsForm onDone={() => { setAdding(false); list.reload(); }} />}
      <ErrorNote error={err || list.error} />
      {list.loading ? <Spinner /> : <DataGrid columns={cols} rows={rows} rowKey="id" exportName="sds_library" emptyText="No safety data sheets yet" />}
    </>
  );
}

function SdsForm({ onDone }) {
  const [f, setF] = useState({ product_name: '', manufacturer: '', revision_date: '', url: '' });
  const [err, setErr] = useState('');
  async function save(e) {
    e.preventDefault();
    if (!f.product_name.trim()) { setErr('Name the product.'); return; }
    if (f.url.trim() && !safeUrl(f.url)) { setErr('The link must start with http:// or https://.'); return; }
    const { error } = await db.from('msds_item').insert({
      product_name: f.product_name.trim(), manufacturer: blank(f.manufacturer), revision_date: f.revision_date || null, url: blank(f.url),
    });
    if (error) setErr(friendly(error)); else onDone();
  }
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="panel stack sf-form" onSubmit={save} aria-label="Add SDS">
      <h2>Add safety data sheet</h2>
      <div className="sf-row">
        <label className="grow">Product <input value={f.product_name} onChange={set('product_name')} /></label>
        <label className="grow">Manufacturer <input value={f.manufacturer} onChange={set('manufacturer')} /></label>
        <label>Revised <input type="date" value={f.revision_date} onChange={set('revision_date')} /></label>
      </div>
      <label>Link to the sheet <input type="url" value={f.url} onChange={set('url')} placeholder="https://" /></label>
      <ErrorNote error={err} />
      <div className="actions"><button className="btn primary">Save</button><button type="button" className="btn" onClick={onDone}>Cancel</button></div>
    </form>
  );
}

const TAB_BODY = { observations: ObservationsTab, meetings: MeetingsTab, incidents: IncidentsTab, certs: CertsTab, sds: SdsTab };
const JOB_TABS = ['observations', 'meetings', 'incidents'];

// /safety/:tab
export default function Safety() {
  const { tab = 'observations' } = useParams();
  const [params, setParams] = useSearchParams();
  const me = useMyCapabilities();
  const Body = TAB_BODY[tab];
  if (!Body) return <Navigate to="/safety/observations" replace />;
  const jobNo = params.get('job') || '';
  const job = jobNo ? { job_number: jobNo, job_name: params.get('name') || '' } : null;
  const q = jobNo ? `?job=${encodeURIComponent(jobNo)}` : '';
  const title = SAFETY_TABS.find(([k]) => k === tab)[1];
  return (
    <div className="page sf-page">
      <div className="page-head"><h1>{title}</h1></div>
      <div className="hj-tabs" role="tablist" aria-label="Safety">
        {SAFETY_TABS.map(([k, l]) => (
          <Link key={k} role="tab" aria-selected={k === tab} className={k === tab ? 'on' : ''} to={`/safety/${k}${JOB_TABS.includes(k) ? q : ''}`}>{l}</Link>
        ))}
      </div>
      {JOB_TABS.includes(tab) && (
        <div className="live-bar" role="group" aria-label="Job">
          <label className="grow">Job
            <JobPicker value={job} onChange={(j) => setParams({ job: j.job_number, ...(j.job_name ? { name: j.job_name } : {}) })} placeholder="All jobs (pick one to filter)" />
          </label>
          {jobNo && <button type="button" className="hj-link-btn" onClick={() => setParams({})}>All jobs</button>}
        </div>
      )}
      {me.loading ? <Spinner /> : <Body key={`${tab}-${jobNo}`} job={job} me={me} />}
    </div>
  );
}
