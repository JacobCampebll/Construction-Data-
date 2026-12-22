import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { db, must, friendly } from '../../lib/supabase.js';
import { useSession } from '../../lib/session.jsx';
import { today as todayFn } from '../../lib/dates.js';
import { callFn } from '../../lib/files.js';
import { MEETING_TYPES, empName } from '../../lib/safety.js';
import { meetingAttendance, MEETING_DOC_CATEGORY, meetingDocNote, docMeetingId } from '../../lib/safetyData.js';
import { meetingRow, meetingAgenda, attendeeSignatures, legacySignatureUpdates, sendStatus, newAttendees, longDate } from '../../lib/fieldSafety.js';
import { loadTimecardCrew, crewToAdd, crewRows, crewMessage, PULL_CREW_LABEL } from '../../lib/meetingCrew.js';
import * as queue from '../../lib/fieldQueue.js';
import { ErrorNote } from '../../components/ui.jsx';
import Icon from '../../components/hj/Icon.jsx';
import SelectJobModal from '../../components/hj/SelectJobModal.jsx';
import { useField } from '../../components/field/context.js';
import FieldPageHeader from '../../components/field/FieldPageHeader.jsx';
import FieldSheet from '../../components/field/FieldSheet.jsx';
import FieldMenu from '../../components/field/FieldMenu.jsx';
import DatePopover from '../../components/field/DatePopover.jsx';
import EmployeePickerModal from '../../components/field/EmployeePickerModal.jsx';
import { Segmented } from './FieldPhotos.jsx';
import { jobLine } from './FieldMeetings.jsx';
import { soft, loadCrew, uploadFieldFile } from './safetyCommon.js';

const TABS = [['agenda', 'Agenda & Attendees'], ['notes', 'Notes, Photos & Attachments']];
const sameEmail = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();
const dateChip = (d, today) => `${d === today ? 'Today, ' : ''}${longDate(d)}`;

/*
 * Meeting Details (HeavyJob): date and job chips, then Agenda & Attendees (subjects with a
 * covered check, + Add Subject, Hold Meeting, + Add Attendees) and Notes, Photos & Attachments.
 * A new meeting is written on its first save (status open). The subjects are saved in the agenda
 * column (the first one also in topic), signatures on the attendee rows (signature_path), and
 * Review and Send sets status completed once someone attended. Older meetings that packed the
 * agenda and signatures into notes are still read, and their signatures move to the rows.
 */
export default function FieldMeetingDetail() {
  const f = useField();
  const nav = useNavigate();
  const { id: param } = useParams();
  const [sp] = useSearchParams();
  const { profile, isOffice } = useSession();
  const today = todayFn();
  const fresh = param === 'new';
  const [mid, setMid] = useState(fresh ? null : param);
  const [meeting, setMeeting] = useState(fresh ? {} : null);
  const [date, setDate] = useState(sp.get('date') || f.date || today);
  const [job, setJob] = useState(f.job?.job_number || null);
  const [items, setItems] = useState(() => {
    const type = sp.get('type') || '';
    return (sp.get('subjects') || '').split('|').filter(Boolean).map((s) => ({ covered: false, type, subject: s }));
  });
  const [text, setText] = useState('');
  // Signature paths found in old packed notes (FB-SIG), by attendee id; moved to the rows on load.
  const [legacySigs, setLegacySigs] = useState({});
  const [att, setAtt] = useState([]);
  const [tab, setTab] = useState('agenda');
  const [sheet, setSheet] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const creating = useRef(null);
  const made = useRef(null);

  // Load a saved meeting once (later changes are kept in this screen).
  useEffect(() => {
    if (fresh || param === made.current) return undefined;
    let live = true;
    (async () => {
      const { data, error } = await db.from('safety_meeting').select('*').eq('id', param).maybeSingle();
      if (!live) return;
      if (error || !data) { setMeeting(false); return; }
      const a = meetingAgenda(data);
      setMeeting(data); setDate(data.meeting_date); setJob(data.job_number || null); setItems(a.items); setText(a.text); setLegacySigs(a.sigs || {});
    })();
    return () => { live = false; };
  }, [param]); // eslint-disable-line react-hooks/exhaustive-deps

  // Only the newest load wins (a reload after adding people can cross an older one).
  const loads = useRef(0);
  async function loadAtt(id = mid) {
    const n = ++loads.current;
    if (!id) { setAtt([]); return; }
    const rows = await soft(db.from('safety_meeting_attendee').select('*').eq('meeting_id', id).order('name'));
    if (n === loads.current) setAtt(rows);
  }
  // Old meetings: copy signature paths from the notes onto the attendee rows (once).
  useEffect(() => {
    const ups = legacySignatureUpdates(att, legacySigs);
    if (!ups.length || !canEditNow()) return;
    setAtt((l) => l.map((x) => ({ ...x, signature_path: x.signature_path || legacySigs[x.id] || null })));
    for (const u of ups) db.from('safety_meeting_attendee').update({ signature_path: u.signature_path }).eq('id', u.id).then(() => {}, () => {});
  }, [att, legacySigs]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { loadAtt(); }, [mid, f.refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (meeting === null) return <div className="fa-page"><FieldPageHeader back={{ label: 'Back', to: '/field/meetings' }} title="Meeting Details" /><p className="fa-muted fa-pad">Loading…</p></div>;
  if (meeting === false) return <div className="fa-page"><FieldPageHeader back={{ label: 'Back', to: '/field/meetings' }} title="Meeting Details" /><p className="fa-muted fa-pad">This meeting was not found.</p></div>;

  const canEdit = !mid || isOffice || sameEmail(meeting.created_by, profile?.email);
  function canEditNow() { return Boolean(meeting) && (!mid || isOffice || sameEmail(meeting.created_by, profile?.email)); }
  // topic = the first subject, agenda = every subject, notes = the free text only.
  const rowOf = (next = {}) => meetingRow({
    date: next.date ?? date,
    job: next.job !== undefined ? next.job : job,
    items: next.items ?? items,
    text: next.text ?? text,
  });

  // Write the meeting: insert the first time (the existing insert), update after that.
  async function persist(next = {}) {
    setErr('');
    const row = rowOf(next);
    try {
      if (mid) { must(await db.from('safety_meeting').update(row).eq('id', mid)); return mid; }
      if (!creating.current) {
        creating.current = (async () => {
          const data = must(await db.from('safety_meeting').insert({ ...row, status: 'open' }).select('id').single());
          made.current = data.id;
          setMid(data.id); setMeeting({ ...row, status: 'open', id: data.id, created_by: profile?.email });
          nav(`/field/meetings/${data.id}`, { replace: true });
          return data.id;
        })();
        return await creating.current;
      }
      // Saved again while the first insert was on its way: update the new row.
      const id = await creating.current;
      must(await db.from('safety_meeting').update(row).eq('id', id));
      return id;
    } catch (e) {
      creating.current = null;
      if (mid && queue.isNetworkError(e)) {
        queue.enqueue({ kind: 'meeting', job: job || '', date, payload: { id: mid, row } });
        f.notify('Saved on this iPad — will send when online');
        return mid;
      }
      setErr(friendly(e));
      return null;
    }
  }

  const changeItems = (next) => { setItems(next); persist({ items: next }); };
  const changeDate = (d) => { setDate(d); if (mid) persist({ date: d }); };
  const changeJob = (j) => { const n = j?.job_number || null; setJob(n); if (mid) persist({ job: n }); };

  async function cancelMeeting() {
    if (!mid || !window.confirm('Cancel this meeting?')) return;
    if (await setStatus(mid, 'cancelled')) { f.notify('Meeting cancelled'); nav('/field/meetings'); }
  }

  async function addPeople(people) {
    const add = newAttendees(att, people);
    if (!add.length) { f.notify('Everyone is already on the meeting'); return; }
    const id = await persist();
    if (!id) return;
    try {
      must(await db.from('safety_meeting_attendee').insert(add.map((e) => ({ meeting_id: id, employee_id: e.id, name: empName(e), signed_at: null }))));
      f.notify(`Added ${add.length} attendee${add.length === 1 ? '' : 's'}`);
    } catch (e) { setErr(friendly(e)); }
    await loadAtt(id);
  }
  async function pullCrew() {
    const crew = await loadCrew(job, date);
    if (!crew.length) { f.notify('No crew on this job\'s time cards for the day'); return; }
    await addPeople(crew);
  }
  // Pull Crew from Today's Timecard: reads the crew, then adds only the people not listed yet.
  async function pullTimecard() {
    if (busy) return;
    if (!job) { f.notify('Pick a job for this meeting first.'); return; }
    setBusy(true); setErr('');
    try {
      const crew = await loadTimecardCrew(db, job, date);
      const isToday = date === today;
      if (!crew.length) { f.notify(crewMessage({ found: 0 })); return; }
      const id = await persist();
      if (!id) return;
      const now = must(await db.from('safety_meeting_attendee').select('id,employee_id,name').eq('meeting_id', id));
      const add = crewToAdd(now || [], crew);
      if (add.length) must(await db.from('safety_meeting_attendee').insert(crewRows(id, add)));
      f.notify(crewMessage({ found: crew.length, added: add.length, isToday }));
      await loadAtt(id);
    } catch (e) { setErr(friendly(e)); } finally { setBusy(false); }
  }
  async function addVisitor() {
    const name = (window.prompt('Visitor name') || '').trim();
    if (!name) return;
    const id = await persist();
    if (!id) return;
    try { must(await db.from('safety_meeting_attendee').insert({ meeting_id: id, employee_id: null, name, signed_at: null })); } catch (e) { setErr(friendly(e)); }
    await loadAtt(id);
  }
  async function setAttended(a, on) {
    const row = { signed_at: on ? new Date().toISOString() : null };
    setAtt((l) => l.map((x) => (x.id === a.id ? { ...x, ...row } : x)));
    try { must(await db.from('safety_meeting_attendee').update(row).eq('id', a.id)); } catch (e) {
      if (queue.isNetworkError(e)) queue.enqueue({ kind: 'attendee', job: job || '', date, payload: { id: a.id, row } });
      else { setErr(friendly(e)); loadAtt(); }
    }
  }
  async function removeAtt(a) {
    try { must(await db.from('safety_meeting_attendee').delete().eq('id', a.id)); } catch (e) { setErr(friendly(e)); }
    loadAtt();
  }
  async function saveSig(a, blob) {
    try {
      const path = await uploadFieldFile(`meetings/${mid}`, new File([blob], `${a.id}.png`, { type: 'image/png' }));
      setAtt((l) => l.map((x) => (x.id === a.id ? { ...x, signature_path: path } : x)));
      must(await db.from('safety_meeting_attendee').update({ signature_path: path }).eq('id', a.id));
    } catch { f.notify('The signature could not be stored. Attendance is kept.'); }
    if (!a.signed_at) setAttended(a, true);
  }
  // Status transitions: completed when someone attended (else it stays open); cancelled from the menu.
  async function setStatus(id, status) {
    try { must(await db.from('safety_meeting').update({ status }).eq('id', id)); setMeeting((m) => ({ ...m, status })); return true; } catch (e) {
      if (queue.isNetworkError(e)) { queue.enqueue({ kind: 'meeting', job: job || '', date, payload: { id, row: { status } } }); return true; }
      setErr(friendly(e)); return false;
    }
  }
  async function send() {
    setBusy(true);
    const id = await persist();
    const ok = id ? await setStatus(id, sendStatus(att)) : false;
    setBusy(false);
    if (!id || !ok) return;
    f.notify('Meeting sent');
    nav('/field/meetings');
  }

  const a = meetingAttendance(att);
  const sigOf = attendeeSignatures(att, legacySigs);
  const crewLabel = (x) => (x.employee_id ? 'Employee' : 'Visitor');
  return (
    <div className="fa-page fa-meeting">
      <FieldPageHeader back={{ label: 'Back', to: '/field/meetings' }} title="Meeting Details"
        actions={[
          canEdit && mid && meeting.status !== 'cancelled' && { key: 'cancel', label: 'Cancel Meeting', icon: 'x', onClick: cancelMeeting },
          canEdit && { key: 'review', label: 'Review and Send', icon: 'plane', onClick: () => setSheet('review') },
        ]} />
      {meeting.status === 'cancelled' && <p className="fa-note" role="status">This meeting was cancelled.</p>}
      <div className="fa-body">
        <div className="fa-chip-row">
          <button type="button" className="fa-chip-btn" disabled={!canEdit} onClick={() => setSheet('date')} aria-label={`Meeting Date: ${dateChip(date, today)}`}>
            <small>Meeting Date</small><b>{dateChip(date, today)}</b>
          </button>
          <button type="button" className="fa-chip-btn" disabled={!canEdit} onClick={() => setSheet('job')} aria-label={`Job: ${jobLine(job, f)}`}>
            <small>Job</small><b>{jobLine(job, f)}</b>
          </button>
        </div>
        <div className="fa-seg-row"><Segmented label="Meeting sections" options={TABS} value={tab} onChange={setTab} /></div>
        <ErrorNote error={err} />
        {tab === 'agenda' ? (
          <>
            <section className="fa-msec" aria-label="Meeting agenda">
              <div className="fa-msec-head">
                <h2 className="fa-section-label">MEETING AGENDA</h2>
                {canEdit && <button type="button" className="fa-link" onClick={() => setSheet('subject')}><Icon name="plus" size={16} /> Add Subject</button>}
                <span className="fa-grow" />
                <button type="button" className="fa-link" disabled={!att.length} onClick={() => setSheet('hold')}>Hold Meeting <Icon name="right" size={16} /></button>
              </div>
              {!items.length ? <p className="fa-muted">No subjects yet</p> : (
                <ul className="fa-list fa-agenda">
                  {items.map((it, i) => (
                    <li key={`${it.subject}-${i}`} className="fa-row">
                      <button type="button" role="checkbox" aria-checked={it.covered} aria-label={`Covered: ${it.subject || it.type}`} disabled={!canEdit}
                        className={`fa-round-check${it.covered ? ' on' : ''}`} onClick={() => changeItems(items.map((x, j) => (j === i ? { ...x, covered: !x.covered } : x)))}>
                        {it.covered && <Icon name="check" size={16} />}
                      </button>
                      <span className="fa-row-label"><b>{it.subject || it.type}</b><span className="fa-muted">{it.type || 'Meeting'}{it.subject ? ` (${it.subject})` : ''}</span></span>
                      {canEdit && <button type="button" className="fa-icon-btn" aria-label={`Remove ${it.subject || it.type}`} onClick={() => changeItems(items.filter((_, j) => j !== i))}><Icon name="trash" size={18} /></button>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className="fa-msec" aria-label="Meeting attendees">
              <div className="fa-msec-head">
                <h2 className="fa-section-label">MEETING ATTENDEES</h2>
                {canEdit && (
                  <FieldMenu trigger={<><Icon name="plus" size={16} /> Add Attendees</>} ariaLabel="Add Attendees" buttonClass="fa-link" align="left" items={[
                    { key: 'crew', label: 'Pull In Crew', icon: 'users', onClick: pullCrew },
                    { key: 'pick', label: 'Select Employees', icon: 'user', onClick: () => setSheet('employees') },
                    { key: 'visitor', label: 'Add Visitor', icon: 'pluscircle', onClick: addVisitor },
                  ]} />
                )}
                <span className="fa-grow" />
                <span className="fa-muted">{att.length} attendee{att.length === 1 ? '' : 's'}</span>
              </div>
              {canEdit && <button type="button" className="fa-btn fa-pull-crew" disabled={busy} onClick={pullTimecard}><Icon name="users" size={18} /> {PULL_CREW_LABEL}</button>}
              {!att.length ? <p className="fa-muted">No attendees yet</p> : (
                <ul className="fa-list" aria-label="Attendees">
                  {att.map((x) => (
                    <li key={x.id} className="fa-row">
                      <span className="fa-row-label"><b>{x.name}</b><span className="fa-muted">{crewLabel(x)}{sigOf[x.id] ? ' · Signed' : ''}</span></span>
                      {x.signed_at ? <span className="fa-ok"><Icon name="check" size={16} /> Attended</span>
                        : canEdit ? <button type="button" className="fa-link" onClick={() => setAttended(x, true)}>Mark attended</button> : <span className="fa-muted">Not signed</span>}
                      {canEdit && <button type="button" className="fa-icon-btn" aria-label={`Remove ${x.name}`} onClick={() => removeAtt(x)}><Icon name="trash" size={18} /></button>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        ) : (
          <NotesTab id={mid} job={job} text={text} canEdit={canEdit} onText={setText} onSave={(v) => persist({ text: v })} notify={f.notify} ensure={persist} />
        )}
      </div>
      {sheet === 'date' && <DatePopover date={date} today={today} allowFuture onPick={changeDate} onClose={() => setSheet(null)} />}
      {sheet === 'job' && <SelectJobModal only={f.myJobs?.length ? f.myJobs : null} onPick={(j) => { changeJob(j); setSheet(null); }} onClose={() => setSheet(null)} />}
      {sheet === 'subject' && <SubjectSheet onClose={() => setSheet(null)} onAdd={(it) => { changeItems([...items, it]); setSheet(null); }} />}
      {sheet === 'employees' && <CrewPicker job={job} date={date} onClose={() => setSheet(null)} onDone={(list) => { setSheet(null); addPeople(list); }} />}
      {sheet === 'hold' && <HoldMeeting att={att} onAttend={setAttended} onSign={saveSig} canSign={!!mid} onClose={() => setSheet(null)} />}
      {sheet === 'review' && (
        <FieldSheet title="Review and Send" onClose={() => setSheet(null)} actions={<button type="button" className="fa-link" disabled={busy} onClick={send}>Send</button>}>
          <div className="fa-group">
            <div className="fa-group-row"><span>Meeting Date</span><b>{longDate(date)}</b></div>
            <div className="fa-group-row"><span>Job</span><b>{jobLine(job, f)}</b></div>
            <div className="fa-group-row"><span>Subjects</span><b>{items.length ? items.map((i) => i.subject || i.type).join(', ') : '—'}</b></div>
            <div className="fa-group-row"><span>Attendees</span><b>{att.length}</b></div>
            <div className="fa-group-row"><span>Attendance</span><b data-testid="attendance">{a.pct == null ? '—' : `${a.pct}%`}</b></div>
          </div>
          <button type="button" className="fa-btn primary fa-wide" disabled={busy} onClick={send}><Icon name="plane" size={18} /> Send</button>
        </FieldSheet>
      )}
    </div>
  );
}

function SubjectSheet({ onAdd, onClose }) {
  const [type, setType] = useState(MEETING_TYPES[0]);
  const [subject, setSubject] = useState('');
  return (
    <FieldSheet title="Add Subject" onClose={onClose} actions={<button type="button" className="fa-link" disabled={!subject.trim()} onClick={() => onAdd({ covered: false, type, subject: subject.trim() })}>Add</button>}>
      <div className="fa-group">
        <label className="fa-group-col"><span>Meeting Type</span>
          <select value={type} onChange={(e) => setType(e.target.value)}>{MEETING_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}</select>
        </label>
        <label className="fa-group-col"><span>Subject</span>
          <input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Caught between" />
        </label>
      </div>
    </FieldSheet>
  );
}

function CrewPicker({ job, date, onDone, onClose }) {
  const [crew, setCrew] = useState(null);
  useEffect(() => { let live = true; loadCrew(job, date).then((c) => live && setCrew(c)); return () => { live = false; }; }, [job, date]);
  return <EmployeePickerModal crew={crew} onDone={onDone} onClose={onClose} />;
}

/*
 * Hold Meeting: the sign-in roll, full screen. A big Attended toggle per person and an optional
 * finger signature (kept in the field photo bucket when storage allows; the path is saved on the
 * attendee row, safety_meeting_attendee.signature_path).
 */
function HoldMeeting({ att, onAttend, onSign, canSign, onClose }) {
  const [signing, setSigning] = useState(null);
  return (
    <FieldSheet title="Hold Meeting" onClose={onClose} side="center" className="fa-hold">
      <ul className="fa-list" aria-label="Sign-in roll">
        {att.map((x) => (
          <li key={x.id} className="fa-row fa-hold-row">
            <span className="fa-row-label"><b>{x.name}</b></span>
            {canSign && <button type="button" className="fa-btn" onClick={() => setSigning(x)}><Icon name="pencil" size={16} /> Sign</button>}
            <button type="button" className={`fa-btn fa-attend${x.signed_at ? ' primary' : ''}`} aria-pressed={!!x.signed_at} aria-label={`Attended: ${x.name}`}
              onClick={() => onAttend(x, !x.signed_at)}>{x.signed_at && <Icon name="check" size={16} />} Attended</button>
          </li>
        ))}
      </ul>
      {signing && <SignaturePad name={signing.name} onClose={() => setSigning(null)} onSave={(blob) => { onSign(signing, blob); setSigning(null); }} />}
    </FieldSheet>
  );
}

function SignaturePad({ name, onSave, onClose }) {
  const ref = useRef();
  const drawing = useRef(false);
  const ctx = () => ref.current?.getContext?.('2d') || null;
  const pt = (e) => { const r = ref.current.getBoundingClientRect(); const p = e.touches ? e.touches[0] : e; return [p.clientX - r.left, p.clientY - r.top]; };
  const down = (e) => { const c = ctx(); if (!c) return; drawing.current = true; c.lineWidth = 3; c.lineCap = 'round'; c.beginPath(); c.moveTo(...pt(e)); };
  const move = (e) => { const c = ctx(); if (!drawing.current || !c) return; c.lineTo(...pt(e)); c.stroke(); };
  const up = () => { drawing.current = false; };
  const save = () => {
    if (!ref.current?.toBlob) { onClose(); return; }
    ref.current.toBlob((b) => (b ? onSave(b) : onClose()), 'image/png');
  };
  return (
    <FieldSheet title={`Signature: ${name}`} onClose={onClose} side="bottom" actions={<button type="button" className="fa-link" onClick={save}>Save</button>}>
      <canvas ref={ref} width={600} height={200} className="fa-sig" aria-label="Signature pad"
        onMouseDown={down} onMouseMove={move} onMouseUp={up} onMouseLeave={up} onTouchStart={down} onTouchMove={move} onTouchEnd={up} />
    </FieldSheet>
  );
}

/*
 * Notes, Photos & Attachments: the free notes (above the agenda block), and the meeting's
 * documents through the same docs service the desktop meeting page uses.
 */
function NotesTab({ id, job, text, canEdit, onText, onSave, notify, ensure }) {
  const [docs, setDocs] = useState(null);
  const [busy, setBusy] = useState('');
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    if (!id || !job) { setDocs([]); return undefined; }
    (async () => {
      const rows = (await soft(db.from('job_doc').select('id,job_number,name,category,note,content_type,created_at').eq('category', MEETING_DOC_CATEGORY).eq('job_number', job).limit(2000)))
        .filter((d) => docMeetingId(d.note) === id);
      let urls = {};
      if (rows.length) {
        try { const r = await callFn('docs', 'GET', `?job_number=${encodeURIComponent(job)}`, undefined, { timeout: 15000 }); urls = Object.fromEntries((r.docs || []).map((d) => [d.id, d.url])); } catch { /* names only */ }
      }
      if (live) setDocs(rows.map((d) => ({ ...d, url: urls[d.id] || '' })));
    })();
    return () => { live = false; };
  }, [id, job, tick]);
  async function upload(files) {
    if (!job) { notify('Pick a job to add photos and attachments.'); return; }
    const mid = await ensure();
    if (!mid) return;
    for (const [i, file] of files.entries()) {
      setBusy(`Uploading ${i + 1} of ${files.length}`);
      try {
        const r = await callFn('docs', 'POST', '', { job_number: job, file_name: file.name, name: file.name, category: MEETING_DOC_CATEGORY, note: meetingDocNote(mid), content_type: file.type || null, size: file.size });
        const { error } = await db.storage.from(r.bucket).uploadToSignedUrl(r.path, r.token, file, { contentType: file.type || 'application/octet-stream' });
        if (error) { await callFn('docs', 'DELETE', `?id=${r.doc.id}`).catch(() => {}); throw error; }
      } catch (e) { notify(`${file.name}: ${friendly(e)}`); break; }
    }
    setBusy(''); setTick((n) => n + 1);
  }
  const isImg = (d) => /^image\//.test(d.content_type || '') || /\.(jpe?g|png|heic|gif|webp)$/i.test(d.name || '');
  const photos = (docs || []).filter(isImg);
  const files = (docs || []).filter((d) => !isImg(d));
  const picker = (lbl, accept) => canEdit && (
    <label className="fa-link fa-file-btn"><Icon name="plus" size={16} /> {lbl}
      <input type="file" accept={accept} multiple hidden aria-label={lbl} onChange={(e) => { const l = [...e.target.files]; e.target.value = ''; if (l.length) upload(l); }} />
    </label>
  );
  return (
    <>
      <section className="fa-msec" aria-label="Notes">
        <h2 className="fa-section-label">NOTES</h2>
        <textarea className="fa-notes-box" rows={5} aria-label="Meeting notes" value={text} disabled={!canEdit} onChange={(e) => onText(e.target.value)} onBlur={(e) => onSave(e.target.value)} />
      </section>
      <section className="fa-msec" aria-label="Photos">
        <div className="fa-msec-head"><h2 className="fa-section-label">PHOTOS</h2>{picker('Add Photos', 'image/*')}</div>
        {!photos.length ? <p className="fa-muted">No photos</p> : (
          <ul className="fa-photo-grid">{photos.map((d) => <li key={d.id}><a className="fa-thumb" href={d.url || undefined} target="_blank" rel="noreferrer" aria-label={d.name}>{d.url ? <img src={d.url} alt="" /> : <Icon name="photo" size={32} />}</a></li>)}</ul>
        )}
      </section>
      <section className="fa-msec" aria-label="Attachments">
        <div className="fa-msec-head"><h2 className="fa-section-label">ATTACHMENTS</h2>{picker('Add Attachments', 'application/pdf,image/*')}</div>
        {docs === null ? <p className="fa-muted">Loading…</p> : !files.length ? <p className="fa-muted">No attachments</p> : (
          <ul className="fa-list" aria-label="Attachment list">{files.map((d) => <li key={d.id}><a className="fa-row" href={d.url || undefined} target="_blank" rel="noreferrer"><Icon name="paperclip" size={18} /><span className="fa-row-label">{d.name}</span></a></li>)}</ul>
        )}
        {busy && <p className="fa-muted">{busy}</p>}
      </section>
    </>
  );
}

