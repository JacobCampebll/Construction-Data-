import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { db, must, friendly } from '../../lib/supabase.js';
import { useSession } from '../../lib/session.jsx';
import { useMyCapabilities } from '../../lib/capabilities.js';
import { today as todayFn } from '../../lib/dates.js';
import { INCIDENT_TYPES, SEVERITIES, canEditIncident, label, empName } from '../../lib/safety.js';
import { MAX_ATTACHMENT } from '../../lib/safetySchedule.js';
import { loadWeather, weatherKind } from '../../lib/weather.js';
import {
  INCIDENT_FORM_TYPES, incidentFormType, US_STATES, blankIncident, incidentToForm, incidentRow, validateFieldIncident,
} from '../../lib/fieldSafety.js';
import * as queue from '../../lib/fieldQueue.js';
import { ErrorNote } from '../../components/ui.jsx';
import Icon from '../../components/hj/Icon.jsx';
import DateBadge from '../../components/field/DateBadge.jsx';
import SelectJobModal from '../../components/hj/SelectJobModal.jsx';
import { useField } from '../../components/field/context.js';
import FieldPageHeader from '../../components/field/FieldPageHeader.jsx';
import FieldSheet from '../../components/field/FieldSheet.jsx';
import PickSheet, { Selector } from '../../components/field/PickSheet.jsx';
import { loadEmployeeLibrary } from '../../components/field/EmployeePickerModal.jsx';
import { AnswerInput } from '../safety/forms.jsx';
import { IncidentDetail } from '../safety/Incidents.jsx';
import { Segmented } from './FieldPhotos.jsx';
import { jobLine } from './FieldMeetings.jsx';
import { soft, uploadFieldFile, toLocalInput, newId } from './safetyCommon.js';

const TABS = [['details', 'Details'], ['contact', 'Contact Info'], ['forms', 'Forms']];
const whenText = (v) => (v ? new Date(v).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');

/*
 * New Incident (HeavyJob): Details, Contact Info and Forms tabs, with Notes / Photos /
 * Attachments pills along the bottom. The table's own columns hold when, type, severity, job,
 * where and what; everything else goes in its details (FB-INCIDENT, FB-INCFORMS, FB-INCFILES).
 * A saved incident opens here too: editable for its author / collaborators until it is locked,
 * always for safety; safety and admin also get the lock and collaborator actions below.
 */
export default function FieldIncidentForm() {
  const f = useField();
  const nav = useNavigate();
  const { id: param } = useParams();
  const isNew = !param || param === 'new';
  const { profile, isOffice, isAdmin } = useSession();
  const caps = useMyCapabilities();
  const [inc, setInc] = useState(isNew ? null : undefined);
  const [collabs, setCollabs] = useState([]);
  const [v, setV] = useState(() => blankIncident(''));
  const [job, setJob] = useState(isNew ? f.job : null);
  const [tab, setTab] = useState('details');
  const [pick, setPick] = useState(null);
  const [photos, setPhotos] = useState([]);
  const [files, setFiles] = useState([]);
  const [emps, setEmps] = useState([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const set = (patch) => setV((x) => ({ ...x, ...patch }));
  const setIn = (k, patch) => setV((x) => ({ ...x, [k]: { ...x[k], ...patch } }));

  useEffect(() => {
    if (isNew) return undefined;
    let live = true;
    (async () => {
      const { data } = await db.from('safety_incident').select('*').eq('id', param).maybeSingle();
      const cs = await soft(db.from('safety_incident_collaborator').select('*').eq('incident_id', param));
      if (!live) return;
      setInc(data || false); setCollabs(cs);
      if (data) { setV(incidentToForm(data, toLocalInput)); setJob(data.job_number ? { job_number: data.job_number, job_name: f.job?.job_number === data.job_number ? f.job.job_name : '' } : null); }
    })().catch(() => live && setInc(false));
    return () => { live = false; };
  }, [param, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { let live = true; loadEmployeeLibrary().then((r) => live && setEmps(r)); return () => { live = false; }; }, []);

  const head = (title, actions = []) => <FieldPageHeader back={{ label: 'Incidents', to: '/field/incidents' }} title={title} actions={actions} />;
  if (inc === undefined) return <div className="fa-page">{head('Incident')}<p className="fa-muted fa-pad">Loading…</p></div>;
  if (inc === false) return <div className="fa-page">{head('Incident')}<p className="fa-muted fa-pad">This incident was not found, or you cannot see it.</p></div>;

  const me = { email: profile?.email, isAdmin, isSafety: caps.isSafety, isOffice };
  const editable = isNew || canEditIncident(inc, { email: me.email, isAdmin, isSafety: caps.isSafety, collaborators: collabs });
  const canLock = caps.isSafety || isAdmin;
  const photoCount = (inc?.photo_paths?.length || 0) + photos.length;

  function locate() {
    if (!navigator.geolocation) { f.notify('Location is not available on this device.'); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => set({ lat: Number(p.coords.latitude.toFixed(5)), lon: Number(p.coords.longitude.toFixed(5)) }),
      () => f.notify('Location could not be read.'), { enableHighAccuracy: true, timeout: 10000 },
    );
  }
  async function weather() {
    if (v.lat == null || v.lon == null) { f.notify('Use Location first.'); return; }
    const when = v.occurred_at ? new Date(v.occurred_at) : new Date();
    const day = toLocalInput(when).slice(0, 10);
    const days = await loadWeather(v.lat, v.lon, [day], { today: todayFn() });
    const r = days?.[day]?.[when.getHours()];
    if (!r || r.temp == null) { f.notify('Weather could not be loaded.'); return; }
    set({ weather: `${Math.round(Number(r.temp))}°F ${weatherKind(r.code, r.isDay).text}` });
  }
  const addFiles = (list) => {
    const big = list.filter((x) => x.size > MAX_ATTACHMENT);
    if (big.length) f.notify(`${big.map((x) => x.name).join(', ')}: over 20 MB`);
    setFiles((l) => [...l, ...list.filter((x) => x.size <= MAX_ATTACHMENT)]);
  };

  async function send() {
    const errs = validateFieldIncident(v);
    if (errs.length) { setErr(errs.join(' ')); setTab('details'); return; }
    setBusy(true); setErr('');
    const folder = `incidents/${inc?.id || newId()}`;
    let lost = 0;
    const newPaths = [];
    for (const p of photos) { try { newPaths.push(await uploadFieldFile(folder, p)); } catch { lost += 1; } }
    const newAtt = [];
    for (const x of files) { try { newAtt.push({ name: x.name, path: await uploadFieldFile(folder, x), type: x.type || '' }); } catch { lost += 1; } }
    const row = incidentRow({ ...v, attachments: [...(v.attachments || []), ...newAtt] }, {
      job: job?.job_number, prior: inc?.details || {}, photoPaths: [...(inc?.photo_paths || []), ...newPaths],
    });
    try {
      if (inc) must(await db.from('safety_incident').update(row).eq('id', inc.id));
      else must(await db.from('safety_incident').insert(row));
      f.notify(lost ? `Incident sent. ${lost} file${lost === 1 ? '' : 's'} could not be stored.` : 'Incident sent');
      nav('/field/incidents');
    } catch (e) {
      if (queue.isNetworkError(e)) {
        queue.enqueue({ kind: 'incident', job: job?.job_number || '', date: todayFn(), payload: { id: inc?.id || null, row } });
        f.notify('Saved on this iPad — will send when online');
        nav('/field/incidents');
      } else setErr(friendly(e));
    }
    setBusy(false);
  }

  const dis = !editable;
  const field = (lbl, value, onChange, extra = {}) => (
    <label className="fa-group-col"><span>{lbl}</span><input aria-label={lbl} value={value || ''} disabled={dis} onChange={(e) => onChange(e.target.value)} {...extra} /></label>
  );
  const personBlock = (key, title, off = false) => (
    <div className="fa-group" aria-label={title} role="group">
      <div className="fa-group-head">{title}</div>
      {['name', 'phone', 'email'].map((k) => field(`${title} ${k === 'name' ? 'Name' : k === 'phone' ? 'Phone' : 'Email'}`, v[key][k], (x) => setIn(key, { [k]: x }), { disabled: dis || off, type: k === 'email' ? 'email' : k === 'phone' ? 'tel' : 'text' }))}
    </div>
  );

  return (
    <div className="fa-page fa-incident">
      {head(isNew ? 'New Incident' : label(INCIDENT_TYPES, inc.incident_type), editable ? [{ key: 'send', label: 'Send', icon: 'plane', disabled: busy, onClick: send }] : [])}
      <div className="fa-body fa-form-body fa-has-pills">
        <div className="fa-report-top">
          <DateBadge date={f.date || todayFn()} today={todayFn()} onClick={() => document.getElementById('fa-inc-when')?.focus()} />
          <div className="fa-stack">
            <Selector label="Job" prompt="Select Job" value={job ? jobLine(job.job_number, { job }) : ''} onClick={() => editable && setPick('job')} />
            <label className="fa-selector fa-time-pick">
              {v.occurred_at ? whenText(v.occurred_at) : 'When did the incident happen?*'}
              <input id="fa-inc-when" type="datetime-local" aria-label="When did the incident happen?" value={v.occurred_at} disabled={dis} max={toLocalInput()} onChange={(e) => set({ occurred_at: e.target.value })} />
            </label>
          </div>
        </div>
        <div className="fa-seg-row"><Segmented label="Incident sections" options={TABS} value={tab} onChange={setTab} /></div>
        <ErrorNote error={err} />
        {!editable && <p className="fa-note">{inc.status === 'locked' || inc.status === 'closed' ? 'This report is locked. Only safety can change it now.' : 'You can read this report but not change it.'}</p>}
        {tab === 'details' && (
          <>
            <div className="fa-group">
              <div className="fa-group-col"><span>Type*</span><Selector label="Type" prompt="What kind of incident was it?" value={label(INCIDENT_TYPES, v.incident_type)} onClick={() => editable && setPick('type')} /></div>
              <div className="fa-group-col"><span>Severity*</span><Selector label="Severity" prompt="How bad was it?" value={label(SEVERITIES, v.severity)} onClick={() => editable && setPick('severity')} /></div>
              {v.incident_type === 'injury' && (
                <label className="fa-group-col"><span>Injured employee</span>
                  <select aria-label="Injured employee" value={v.injured_employee_id} disabled={dis} onChange={(e) => set({ injured_employee_id: e.target.value })}>
                    <option value="">Not an employee / unknown</option>
                    {emps.map((x) => <option key={x.id} value={x.id}>{empName(x)}</option>)}
                  </select>
                </label>
              )}
              <label className="fa-group-col"><span>Incident Description*</span><textarea rows={4} aria-label="Incident Description" placeholder="What happened?" value={v.description} disabled={dis} onChange={(e) => set({ description: e.target.value })} /></label>
              {field('Location*', v.location, (x) => set({ location: x }), { placeholder: 'Where on the job site?', 'aria-label': 'Location' })}
            </div>
            <div className="fa-group" role="group" aria-label="Address">
              <div className="fa-group-head">Address</div>
              {field('Address 1', v.address.line1, (x) => setIn('address', { line1: x }))}
              {field('Address 2', v.address.line2, (x) => setIn('address', { line2: x }))}
              {field('City', v.address.city, (x) => setIn('address', { city: x }))}
              <label className="fa-group-col"><span>State</span>
                <select aria-label="State" value={v.address.state} disabled={dis} onChange={(e) => setIn('address', { state: e.target.value })}>
                  <option value="">State</option>{US_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
              {field('Zip Code', v.address.zip, (x) => setIn('address', { zip: x }), { inputMode: 'numeric' })}
              {field('Country', v.address.country, (x) => setIn('address', { country: x }))}
            </div>
            <div className="fa-group" role="group" aria-label="Location & Weather">
              <div className="fa-group-head">Location & Weather</div>
              <div className="fa-group-row"><span>Lat/Long</span><b>{v.lat != null ? `${v.lat}, ${v.lon}` : '—'}</b>{editable && <button type="button" className="fa-link" onClick={locate}><Icon name="mappin" size={16} /> Use Location</button>}</div>
              <div className="fa-group-row"><span>Weather</span><b>{v.weather || '—'}</b>{editable && <button type="button" className="fa-link" onClick={weather}><Icon name="partsun" size={16} /> Get Weather</button>}</div>
              <p className="fa-muted fa-group-col">Weather data by Open-Meteo.com</p>
            </div>
          </>
        )}
        {tab === 'contact' && (
          <>
            {personBlock('person_in_charge', 'Person in Charge')}
            <label className="fa-group fa-group-row"><span>Same as Person in Charge</span>
              <input type="checkbox" aria-label="Same as Person in Charge" checked={v.same_as_pic} disabled={dis}
                onChange={(e) => set(e.target.checked ? { same_as_pic: true, person_most_familiar: { ...v.person_in_charge } } : { same_as_pic: false })} />
            </label>
            {personBlock('person_most_familiar', 'Person Most Familiar', v.same_as_pic)}
          </>
        )}
        {tab === 'forms' && (
          <section aria-label="Incident forms">
            <div className="fa-msec-head">
              <h2 className="fa-section-label">INCIDENT FORMS</h2>
              <span className="fa-grow" />
              {editable && <button type="button" className="fa-link" onClick={() => setPick('form')}><Icon name="plus" size={16} /> Add Form</button>}
            </div>
            {!v.forms.length ? <p className="fa-empty">No incident forms added</p> : v.forms.map((fm, i) => (
              <IncidentSubForm key={fm.added_at || i} form={fm} isOffice={isOffice} disabled={dis}
                onChange={(answers) => set({ forms: v.forms.map((x, j) => (j === i ? { ...x, answers } : x)) })}
                onRemove={() => set({ forms: v.forms.filter((_, j) => j !== i) })} />
            ))}
          </section>
        )}
        {!isNew && canLock && (
          <div className="fa-inc-admin">
            <IncidentDetail inc={inc} me={me} collaborators={collabs} onBack={() => nav('/field/incidents')} onChange={() => setTick((n) => n + 1)} />
          </div>
        )}
      </div>
      <nav className="fa-pillbar" aria-label="Notes, photos and attachments">
        <button type="button" className="fa-pill solid" onClick={() => setPick('notes')}><Icon name="file" size={16} /> Notes{v.notes.length ? ` (${v.notes.length})` : ''}</button>
        <label className="fa-pill solid"><Icon name="camera" size={16} /> Photos{photoCount ? ` (${photoCount})` : ''}
          <input type="file" accept="image/*" capture="environment" multiple hidden aria-label="Add incident photos" disabled={dis}
            onChange={(e) => { const l = [...e.target.files]; e.target.value = ''; setPhotos((p) => [...p, ...l]); }} />
        </label>
        <label className="fa-pill solid"><Icon name="paperclip" size={16} /> Attachments{v.attachments.length + files.length ? ` (${v.attachments.length + files.length})` : ''}
          <input type="file" accept="application/pdf,image/*" multiple hidden aria-label="Add attachments" disabled={dis}
            onChange={(e) => { const l = [...e.target.files]; e.target.value = ''; addFiles(l); }} />
        </label>
      </nav>
      {pick === 'job' && <SelectJobModal only={f.myJobs?.length ? f.myJobs : null} onPick={(j) => { setJob(j); setPick(null); }} onClose={() => setPick(null)} />}
      {pick === 'type' && <PickSheet title="Type" options={INCIDENT_TYPES} value={v.incident_type} onPick={(x) => set({ incident_type: x })} onClose={() => setPick(null)} />}
      {pick === 'severity' && <PickSheet title="Severity" options={SEVERITIES} value={v.severity} onPick={(x) => set({ severity: x })} onClose={() => setPick(null)} />}
      {pick === 'form' && (
        <FieldSheet title="Add Form" closeLabel="Cancel" side="center" onClose={() => setPick(null)}>
          <ul className="fa-list" aria-label="Incident form types">
            {INCIDENT_FORM_TYPES.map((t) => (
              <li key={t.key}><button type="button" className="fa-row" onClick={() => { set({ forms: [...v.forms, { type: t.key, answers: {}, added_at: new Date().toISOString() }] }); setPick(null); }}>
                <span className="fa-row-label">{t.label}</span>
              </button></li>
            ))}
          </ul>
        </FieldSheet>
      )}
      {pick === 'notes' && <NotesSheet notes={v.notes} canAdd={editable} by={profile?.email} onAdd={(n) => set({ notes: [...v.notes, n] })} onClose={() => setPick(null)} />}
    </div>
  );
}

// One added incident form: a collapsible card with its questions and ⊖ Remove.
function IncidentSubForm({ form, isOffice, disabled, onChange, onRemove }) {
  const t = incidentFormType(form.type);
  const [open, setOpen] = useState(true);
  if (!t) return null;
  return (
    <section className="fa-group fa-subform" aria-label={t.label}>
      <div className="fa-group-row">
        <button type="button" className="fa-link" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name={open ? 'down' : 'right'} size={16} /> <b>{t.label}</b></button>
        {!disabled && <button type="button" className="fa-link danger" onClick={onRemove}><Icon name="minus" size={16} /> Remove</button>}
      </div>
      {open && t.fields.filter((x) => !x.office || isOffice).map((x) => (
        <div key={x.key} className="fa-group-col">
          <span>{x.label}</span>
          <AnswerInput f={x} value={form.answers?.[x.key]} disabled={disabled} onChange={(val) => onChange({ ...form.answers, [x.key]: val })} />
        </div>
      ))}
    </section>
  );
}

function NotesSheet({ notes, canAdd, by, onAdd, onClose }) {
  const [text, setText] = useState('');
  return (
    <FieldSheet title="Notes" onClose={onClose} actions={canAdd ? (
      <button type="button" className="fa-link" disabled={!text.trim()} onClick={() => { onAdd({ at: new Date().toISOString(), by: by || '', text: text.trim() }); setText(''); }}>Add</button>
    ) : null}>
      {canAdd && <textarea className="fa-notes-box" rows={4} aria-label="New note" value={text} onChange={(e) => setText(e.target.value)} />}
      {!notes.length ? <p className="fa-muted">No notes yet</p> : (
        <ul className="fa-list" aria-label="Notes list">
          {notes.map((n) => <li key={n.at} className="fa-row"><span className="fa-row-label">{n.text}<span className="fa-muted">{n.by} · {new Date(n.at).toLocaleString('en-US')}</span></span></li>)}
        </ul>
      )}
      <p className="fa-muted">Notes are saved when you Send.</p>
    </FieldSheet>
  );
}
