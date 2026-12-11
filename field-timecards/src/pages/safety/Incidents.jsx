import { useState } from 'react';
import { db, must, friendly } from '../../lib/supabase.js';
import { niceTime } from '../../lib/dates.js';
import { useLoad, ErrorNote, JobPicker } from '../../components/ui.jsx';
import HistoryFilters, { useHistoryFilters, HISTORY_PRESETS } from '../../components/hj/HistoryFilters.jsx';
import HistoryTable from '../../components/hj/HistoryTable.jsx';
import {
  INCIDENT_TYPES, SEVERITIES, INCIDENT_STATUS, label, incidentActions, canEditIncident, validateIncident, empName,
} from '../../lib/safety.js';
import { filterHistory, recorderName, shortDate, shortTime } from '../../lib/safetyData.js';
import { detailLines } from '../../lib/fieldSafety.js';
import { SafetyPage, Select, useEmployees, useRecorders, useJobs, sameEmail, blank, filterLine } from './common.jsx';

const ADVANCED = [
  { key: 'types', label: 'Type', options: INCIDENT_TYPES },
  { key: 'severity', label: 'Severity', options: SEVERITIES },
  { key: 'statuses', label: 'Status', options: Object.entries(INCIDENT_STATUS) },
];

// /safety/incidents: TACCon's incident reports in the HCSS history chrome. The report,
// lock and collaborate rules are unchanged.
export default function Incidents({ me }) {
  const [sel, setSel] = useState(null);
  const [adding, setAdding] = useState(false);
  const f = useHistoryFilters({ defaultPreset: 'last30', advanced: ADVANCED });
  const v = f.value;
  const list = useLoad(async () => must(await db.from('safety_incident').select('*').order('occurred_at', { ascending: false }).limit(2000)), []);
  const collabs = useLoad(async () => must(await db.from('safety_incident_collaborator').select('*')), [list.data]);
  const rec = useRecorders();
  const jobs = useJobs((list.data || []).map((i) => i.job_number));
  const current = (list.data || []).find((i) => i.id === sel);
  if (current) {
    return (
      <SafetyPage title="Incidents">
        <IncidentDetail inc={current} me={me} collaborators={(collabs.data || []).filter((c) => c.incident_id === current.id)}
          onBack={() => setSel(null)} onChange={() => { list.reload(); }} />
      </SafetyPage>
    );
  }
  const rows = filterHistory(list.data || [], v, { date: (r) => r.occurred_at, job: (r) => r.job_number || '', recorder: (r) => r.created_by })
    .filter((r) => (!v.types.length || v.types.includes(r.incident_type)) && (!v.severity.length || v.severity.includes(r.severity))
      && (!v.statuses.length || v.statuses.includes(r.status)));
  const cols = [
    { key: 'occurred_at', label: 'Date', render: (r) => <span className="sf-dt">{shortDate(r.occurred_at)}<small>{shortTime(r.occurred_at)}</small></span>, csv: (r) => niceTime(r.occurred_at) },
    { key: 'incident_type', label: 'Type', render: (r) => <button type="button" className="hj-link-btn" onClick={() => setSel(r.id)}>{label(INCIDENT_TYPES, r.incident_type)}</button>, get: (r) => label(INCIDENT_TYPES, r.incident_type) },
    { key: 'severity', label: 'Severity', get: (r) => label(SEVERITIES, r.severity) },
    { key: 'job', label: 'Job', get: (r) => jobs.text(r.job_number) },
    { key: 'location', label: 'Location' },
    { key: 'status', label: 'Status', render: (r) => <span className={`tag sf-st-${r.status}`}>{INCIDENT_STATUS[r.status]}</span>, get: (r) => INCIDENT_STATUS[r.status] },
    { key: 'recorder', label: 'Recorder', get: (r) => recorderName(r.created_by, rec.names) },
  ];
  return (
    <SafetyPage title="Incidents">
      <HistoryFilters dateLabel="Incident Date Range" value={v} defaults={f.defaults} onApply={f.apply} advanced={ADVANCED}
        basic={[{ key: 'jobs', label: 'Jobs', options: jobs.options }, { key: 'recorders', label: 'Recorders', options: rec.options }]} />
      {!adding && <div className="actions compact"><button className="btn primary" onClick={() => setAdding(true)}>Report an incident</button></div>}
      <p className="small muted">You see incidents you reported or were added to. Office and safety see all of them.</p>
      {adding && <IncidentForm job={v.jobs.length === 1 ? { job_number: v.jobs[0] } : null} onDone={(id) => { setAdding(false); list.reload(); if (id) setSel(id); }} />}
      <ErrorNote error={list.error} />
      <HistoryTable title="Incidents" fileName="incidents" subtitle={filterLine(v, HISTORY_PRESETS)} columns={cols} rows={rows}
        loading={list.loading} initialSort={{ key: 'occurred_at', dir: 'desc' }} />
    </SafetyPage>
  );
}

const nowLocal = () => {
  const d = new Date(); d.setSeconds(0, 0);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

export function IncidentForm({ job, onDone }) {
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

export function IncidentDetail({ inc, me, collaborators, onBack, onChange }) {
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
      <FieldDetails details={inc.details} photos={inc.photo_paths} />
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


// Read-only: what the Field App (iPad) saved in the report's details (address, contacts, forms …).
export function FieldDetails({ details, photos }) {
  const lines = detailLines(details);
  if (!lines.length && !photos?.length) return null;
  return (
    <section className="sf-field-details" aria-label="Field details">
      <h3>Field details</h3>
      <dl className="sf-kv-list">
        {lines.map(([k, v]) => <div key={k} className="sf-kv"><dt>{k}:</dt> <dd>{v}</dd></div>)}
        {photos?.length > 0 && <div className="sf-kv"><dt>Photos:</dt> <dd>{photos.length}</dd></div>}
      </dl>
    </section>
  );
}
