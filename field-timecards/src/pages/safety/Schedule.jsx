import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { db, must, friendly } from '../../lib/supabase.js';
import { today as todayFn, addDays } from '../../lib/dates.js';
import { callFn } from '../../lib/files.js';
import { useLoad, ErrorNote, Modal } from '../../components/ui.jsx';
import Icon from '../../components/hj/Icon.jsx';
import { PickModal } from '../../components/hj/HistoryFilters.jsx';
import { parseTopic, meetingTypes } from '../../lib/safety.js';
import {
  weekDays, weekLabel, monthLabel, monthGrid, addMonths, md, DAY_NAMES, DAY_SHORT, repeatDates, occurrences, scheduledDone,
  MAX_ATTACHMENT, SCHEDULE_KEY,
} from '../../lib/safetySchedule.js';
import { newId } from '../../lib/safetyAlerts.js';
import { SafetyPage, useRecorders, useJobs } from './common.jsx';
import { loadPreTrips } from './preTrips.js';

const VIEW_BY = [['job', 'Job'], ['recorder', 'Recorder'], ['group', 'Group']];
const EVENTS = [['meeting', 'Meeting'], ['meeting_company', 'Meeting (company-wide)'], ['inspection', 'Inspection']];
const lower = (s) => String(s || '').toLowerCase();

// Saved schedule (a list in the settings table; admins write it).
async function loadSchedule() {
  const { data, error } = await db.from('setting').select('key,value').eq('key', SCHEDULE_KEY).maybeSingle();
  if (error) return [];
  return Array.isArray(data?.value) ? data.value : [];
}

// Groups for View By and Schedule for: job groups and employee groups with their members.
async function loadGroups() {
  const { data: groups, error } = await db.from('filter_group').select('id,name,applies_to,active').in('applies_to', ['job', 'employee']).order('name');
  if (error || !groups?.length) return [];
  const { data: items } = await db.from('filter_group_item').select('group_id,value').in('group_id', groups.map((g) => g.id));
  return groups.filter((g) => g.active !== false).map((g) => ({ ...g, values: (items || []).filter((i) => i.group_id === g.id).map((i) => i.value) }));
}

// /safety/schedule. HCSS shows no page title here.
export default function Schedule({ me }) {
  const nav = useNavigate();
  const today = todayFn();
  const [anchor, setAnchor] = useState(today);
  const [mini, setMini] = useState(today);
  const [mode, setMode] = useState('week');
  const [viewBy, setViewBy] = useState('job');
  const [picked, setPicked] = useState([]);
  const [picking, setPicking] = useState(false);
  const [adding, setAdding] = useState(false);
  const grid = mode === 'week' ? [weekDays(anchor)] : monthGrid(anchor);
  const from = grid[0][0];
  const to = grid[grid.length - 1][6];

  const meetings = useLoad(async () => must(await db.from('safety_meeting').select('id,meeting_date,job_number,topic,created_by')
    .gte('meeting_date', from).lte('meeting_date', to).limit(2000)), [from, to]);
  const forms = useLoad(async () => {
    const { data, error } = await db.from('safety_form').select('id,template_id,work_date,job_number,submitted_by,status')
      .gte('work_date', from).lte('work_date', to).neq('status', 'draft').limit(2000);
    return error ? [] : data || [];
  }, [from, to]);
  const trips = useLoad(() => loadPreTrips(from, to), [from, to]);
  const templates = useLoad(async () => {
    const { data, error } = await db.from('safety_form_template').select('id,name,active').order('name');
    return error ? [] : data || [];
  }, []);
  const saved = useLoad(loadSchedule, []);
  const groups = useLoad(loadGroups, []);
  const users = useLoad(async () => {
    const { data, error } = await db.from('app_user').select('email,employee_id').limit(2000);
    return error ? [] : data || [];
  }, []);
  const rec = useRecorders();
  const jobs = useJobs((meetings.data || []).map((m) => m.job_number));
  const tName = Object.fromEntries((templates.data || []).map((t) => [t.id, t.name]));

  // What the View By picks let through: { jobs: Set, emails: Set } or null for everything.
  const pass = useMemo(() => {
    if (!picked.length) return null;
    if (viewBy === 'job') return { jobs: new Set(picked), emails: new Set() };
    if (viewBy === 'recorder') return { jobs: new Set(), emails: new Set(picked.map(lower)) };
    const gs = (groups.data || []).filter((g) => picked.includes(g.id));
    const empEmail = Object.fromEntries((users.data || []).filter((u) => u.employee_id).map((u) => [u.employee_id, lower(u.email)]));
    return {
      jobs: new Set(gs.filter((g) => g.applies_to === 'job').flatMap((g) => g.values)),
      emails: new Set(gs.filter((g) => g.applies_to === 'employee').flatMap((g) => g.values.map((v) => empEmail[v] || lower(v)))),
    };
  }, [picked, viewBy, groups.data, users.data]);
  const ok = (job, email) => !pass || pass.jobs.has(job) || pass.emails.has(lower(email));

  const chips = {};
  const add = (day, chip) => { (chips[day] ||= []).push(chip); };
  for (const m of meetings.data || []) {
    if (ok(m.job_number, m.created_by)) add(m.meeting_date, { key: `m${m.id}`, text: `Meeting · ${m.job_number || 'Company-wide'}`, title: m.topic, to: `/safety/meetings/${m.id}` });
  }
  for (const f of forms.data || []) {
    if (ok(f.job_number, f.submitted_by)) add(f.work_date, { key: `f${f.id}`, text: `Inspection · ${tName[f.template_id] || 'Form'}`, to: `/safety/inspections/${f.id}` });
  }
  for (const p of trips.data?.trips || []) {
    if (ok(p.job_number, p.inspector)) add(p.work_date, { key: `p${p.id}`, text: 'Inspection · Pre-Trip Inspection', to: `/safety/inspections/pt-${p.id}` });
  }
  for (const ev of occurrences(saved.data || [], from, to)) {
    const targets = ev.targets || [];
    if (pass && ev.event !== 'meeting_company' && !(ev.schedule_for === 'jobs' && targets.some((t) => pass.jobs.has(t)))
      && !(ev.schedule_for === 'recorders' && targets.some((t) => pass.emails.has(lower(t))))) continue;
    const done = scheduledDone(ev, ev.on, meetings.data || [], parseTopic);
    const what = ev.event === 'inspection' ? 'Inspection' : 'Meeting';
    const detail = ev.event === 'meeting_company' ? 'Company-wide'
      : ev.event === 'inspection' ? (ev.form_ids || []).map((id) => (id === 'pretrip' ? 'Pre-Trip Inspection' : tName[id] || '')).filter(Boolean).join(', ')
        : ev.meeting_type || (ev.schedule_for === 'jobs' ? targets.join(', ') : '');
    add(ev.on, { key: `s${ev.id}${ev.on}`, text: `${what}${detail ? ` · ${detail}` : ''}`, title: (ev.subjects || []).join(', '), scheduled: true, done });
  }

  const pickOptions = viewBy === 'job' ? jobs.options : viewBy === 'recorder' ? rec.options
    : (groups.data || []).map((g) => [g.id, `${g.name} (${g.applies_to === 'job' ? 'jobs' : 'employees'})`]);
  const pickLabel = { job: 'job', recorder: 'recorder', group: 'group' }[viewBy];
  const pickedText = picked.length ? picked.map((v) => (pickOptions.find(([k]) => k === v) || [v, v])[1]).join(', ') : '';
  const move = (n) => setAnchor((a) => {
    const next = mode === 'week' ? addDays(a, 7 * n) : addMonths(a, n);
    setMini(next);
    return next;
  });
  const shownWeek = weekDays(anchor);

  return (
    <SafetyPage label="Schedule" className="sf-schedule">
      <div className="sf-sched">
        <aside className="sf-sched-side">
          <section className="panel sf-viewby" aria-label="View By">
            <h2>View By</h2>
            <div className="sf-viewby-radios" role="radiogroup" aria-label="View By">
              {VIEW_BY.map(([k, l]) => (
                <label key={k} className="hj-radio"><input type="radio" name="sf-viewby" checked={viewBy === k} onChange={() => { setViewBy(k); setPicked([]); }} />{l}</label>
              ))}
            </div>
            <button type="button" className="sf-picker-input" onClick={() => setPicking(true)} title={pickedText || undefined}>
              <span>{pickedText || `Click to select a ${pickLabel}.`}</span><Icon name="copy" size={12} />
            </button>
            {picked.length > 0 && <button type="button" className="hj-link-btn small" onClick={() => setPicked([])}>Clear</button>}
          </section>
          <MiniCalendar month={mini} today={today} week={shownWeek} onMonth={setMini} onPick={(d) => { setAnchor(d); setMini(d); }} />
        </aside>
        <section className="sf-sched-main" aria-label="Calendar">
          <div className="sf-sched-bar">
            <button type="button" className="btn hj-btn run" onClick={() => setAdding(true)}><Icon name="plus" size={12} /> New Event</button>
            <div className="sf-toggle small" role="group" aria-label="Calendar view">
              <button type="button" aria-pressed={mode === 'week'} className={mode === 'week' ? 'on' : ''} onClick={() => setMode('week')}>Week</button>
              <button type="button" aria-pressed={mode === 'month'} className={mode === 'month' ? 'on' : ''} onClick={() => setMode('month')}>Month</button>
            </div>
            <span className="hj-grow" />
            <div className="sf-range">
              <button type="button" aria-label={mode === 'week' ? 'Previous week' : 'Previous month'} onClick={() => move(-1)}>◀</button>
              <b>{mode === 'week' ? weekLabel(anchor) : monthLabel(anchor)}</b>
              <button type="button" aria-label={mode === 'week' ? 'Next week' : 'Next month'} onClick={() => move(1)}>▶</button>
            </div>
          </div>
          <ErrorNote error={meetings.error} />
          <div className={`sf-cal ${mode}`}>
            <div className="sf-cal-head">
              {grid[0].map((d, i) => <div key={d} className={d === today && mode === 'week' ? 'today' : ''}>{DAY_NAMES[i]}{mode === 'week' ? ` ${md(d)}` : ''}</div>)}
            </div>
            {grid.map((week) => (
              <div key={week[0]} className="sf-cal-row">
                {week.map((d) => {
                  const list = chips[d] || [];
                  const out = mode === 'month' && d.slice(0, 7) !== anchor.slice(0, 7);
                  const max = mode === 'month' ? 3 : 50;
                  return (
                    <div key={d} className={`sf-cal-day${d === today ? ' today' : ''}${out ? ' out' : ''}`} data-day={d}>
                      {mode === 'month' && <span className="sf-cal-num">{Number(d.slice(8))}</span>}
                      {list.slice(0, max).map((c) => (
                        <button key={c.key} type="button" title={c.title || c.text}
                          className={`sf-chip${c.scheduled ? ' scheduled' : ''}${c.done ? ' done' : ''}`}
                          onClick={() => (c.to ? nav(c.to) : undefined)} disabled={!c.to && !c.scheduled}>
                          {c.done && <span aria-label="done">✔ </span>}{c.text}{c.done ? ' · done' : ''}
                        </button>
                      ))}
                      {list.length > max && <button type="button" className="hj-link-btn small" onClick={() => { setMode('week'); setAnchor(d); setMini(d); }}>+{list.length - max} more</button>}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          <p className="small muted sf-legend"><span className="sf-chip scheduled">Scheduled</span> planned events · <span className="sf-chip">Meeting · 100200</span> recorded meetings and inspections</p>
        </section>
      </div>
      {picking && (
        <PickModal title={`Select a ${pickLabel}`} options={pickOptions} value={picked}
          onClose={() => setPicking(false)} onSave={(v) => { setPicked(v); setPicking(false); }} />
      )}
      {adding && (
        <AddEvent me={me} day={anchor} jobs={jobs} rec={rec} groups={groups.data || []} templates={templates.data || []}
          onClose={() => setAdding(false)} onSaved={() => { setAdding(false); saved.reload(); }} />
      )}
    </SafetyPage>
  );
}

function MiniCalendar({ month, today, week, onMonth, onPick }) {
  const weeks = monthGrid(month);
  return (
    <section className="panel sf-mini" aria-label="Month">
      <div className="sf-mini-head">
        <button type="button" aria-label="Previous month" onClick={() => onMonth(addMonths(month, -1))}>←</button>
        <b>{monthLabel(month)}</b>
        <button type="button" aria-label="Next month" onClick={() => onMonth(addMonths(month, 1))}>→</button>
      </div>
      <table className="sf-mini-cal">
        <thead><tr>{DAY_SHORT.map((d) => <th key={d}>{d}</th>)}</tr></thead>
        <tbody>
          {weeks.map((w) => (
            <tr key={w[0]} className={w[0] === week[0] ? 'sel' : ''}>
              {w.map((d) => (
                <td key={d} className={`${d === today ? 'today' : ''}${d.slice(0, 7) !== month.slice(0, 7) ? ' out' : ''}`.trim()}>
                  <button type="button" onClick={() => onPick(d)} aria-label={d}>{Number(d.slice(8))}</button>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Add Event: Details and Repeat. Saved in the settings list (admins only for now).
// ---------------------------------------------------------------------------
const NEVER = { freq: 'never', every: 1, days: [], ends: 'never', until: '', count: 4 };
const UNIT = { daily: 'day(s)', weekly: 'week(s)', monthly: 'month(s)' };

export function AddEvent({ me, day, jobs, rec, groups, templates, onClose, onSaved }) {
  const [f, setF] = useState({ event: 'meeting', date: day, schedule_for: 'jobs', targets: [], meeting_type: '', subjects: [], form_ids: [] });
  const [repeat, setRepeat] = useState(NEVER);
  const [tab, setTab] = useState('details');
  const [pick, setPick] = useState('');
  const [file, setFile] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const depts = useLoad(async () => {
    const { data, error } = await db.from('department').select('id,code,description').order('code');
    return error ? [] : data || [];
  }, []);
  const topics = useLoad(async () => {
    const { data, error } = await db.from('safety_meeting').select('topic').limit(5000);
    return error ? [] : data || [];
  }, []);
  const subjects = useMemo(() => [...new Set((topics.data || []).map((m) => parseTopic(m.topic).subject).filter(Boolean))].sort().map((s) => [s, s]), [topics.data]);
  const types = meetingTypes(topics.data || []);
  const scheduleFor = [['jobs', 'Job(s)'], ['recorders', 'Recorder(s)'], ['groups', 'Group(s)'], ...((depts.data || []).length ? [['units', 'Business Unit']] : [])];
  const targetOptions = { jobs: jobs.options, recorders: rec.options, groups: groups.map((g) => [g.id, g.name]), units: (depts.data || []).map((d) => [d.id, d.description || d.code]) }[f.schedule_for] || [];
  const formOptions = [...templates.filter((t) => t.active !== false).map((t) => [t.id, t.name]), ['pretrip', 'Pre-Trip Inspection']];
  const nameOf = (opts, vals) => vals.map((v) => (opts.find(([k]) => k === v) || [v, v])[1]).join(', ');
  const company = f.event === 'meeting_company';
  const oneJob = !company && f.schedule_for === 'jobs' && f.targets.length === 1;
  const preview = repeatDates(f.date, repeat, addDays(f.date, 366));
  const canSave = me.isAdmin && !busy;

  function pickFile(e) {
    const x = e.target.files?.[0] || null;
    setErr('');
    if (x && x.size > MAX_ATTACHMENT) { setErr('File is larger than 20 MB.'); e.target.value = ''; setFile(null); return; }
    setFile(x);
  }
  async function save() {
    setErr('');
    if (!f.date) { setErr('Pick a date.'); return; }
    if (!company && !f.targets.length) { setErr('Pick who the event is scheduled for.'); return; }
    if (f.event === 'inspection' && !f.form_ids.length) { setErr('Pick at least one form.'); return; }
    setBusy(true);
    try {
      const entry = {
        id: newId(), event: f.event, date: f.date, repeat: repeat.freq === 'never' ? null : repeat,
        schedule_for: company ? null : f.schedule_for, targets: company ? [] : f.targets,
        meeting_type: f.event === 'inspection' ? '' : f.meeting_type, subjects: f.event === 'inspection' ? [] : f.subjects,
        form_ids: f.event === 'inspection' ? f.form_ids : [], created_by: me.email, created_at: new Date().toISOString(),
      };
      const list = await loadSchedule();
      const { error } = await db.from('setting').upsert({ key: SCHEDULE_KEY, value: [...list, entry] }, { onConflict: 'key' });
      if (error) throw error;
      if (file && oneJob) {
        const r = await callFn('docs', 'POST', '', {
          job_number: f.targets[0], file_name: file.name, name: file.name, category: 'Safety Schedule',
          note: `schedule:${entry.id}`, content_type: file.type || null, size: file.size,
        });
        const up = await db.storage.from(r.bucket).uploadToSignedUrl(r.path, r.token, file, { contentType: file.type || 'application/octet-stream' });
        if (up.error) { await callFn('docs', 'DELETE', `?id=${r.doc.id}`).catch(() => {}); throw up.error; }
      }
      onSaved();
    } catch (e) {
      setErr(friendly(e)); setBusy(false);
    }
  }

  return (
    <Modal title="Add Event" onClose={onClose} className="sf-modal sf-add-event">
      <div className="sf-form-grid">
        <label>Event
          <select aria-label="Event" value={f.event} onChange={(e) => set({ event: e.target.value })}>
            {EVENTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <label>Date <input type="date" aria-label="Date" value={f.date} onChange={(e) => set({ date: e.target.value })} /></label>
      </div>
      <div className="sf-tabs" role="group" aria-label="Event sections">
        <button type="button" aria-pressed={tab === 'details'} className={tab === 'details' ? 'on' : ''} onClick={() => setTab('details')}>Details</button>
        <button type="button" aria-pressed={tab === 'repeat'} className={tab === 'repeat' ? 'on' : ''} onClick={() => setTab('repeat')}>Repeat</button>
      </div>
      {tab === 'details' ? (
        <div className="sf-tab-body">
          {!company && (
            <div className="sf-form-grid">
              <label>Schedule for
                <select aria-label="Schedule for" value={f.schedule_for} onChange={(e) => set({ schedule_for: e.target.value, targets: [] })}>
                  {scheduleFor.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </label>
              <span className="sf-pick">
                <button type="button" className="sf-pick-link" onClick={() => setPick('targets')}>{f.targets.length ? nameOf(targetOptions, f.targets) : 'Click to select.'}</button>
              </span>
            </div>
          )}
          <hr />
          {f.event === 'inspection' ? (
            <span className="sf-pick"><b>Form(s):</b> <button type="button" className="sf-pick-link" onClick={() => setPick('forms')}>{f.form_ids.length ? nameOf(formOptions, f.form_ids) : 'Click to select'}</button></span>
          ) : (
            <>
              <label>Meeting Type
                <select aria-label="Meeting Type" value={f.meeting_type} onChange={(e) => set({ meeting_type: e.target.value })}>
                  <option value="" />
                  {types.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </label>
              <span className="sf-pick"><b>Subject(s)</b> <button type="button" className="sf-pick-link" onClick={() => setPick('subjects')}>{f.subjects.length ? f.subjects.join(', ') : 'Click to select.'}</button></span>
              <SubjectAdder onAdd={(s) => set({ subjects: [...new Set([...f.subjects, s])] })} />
            </>
          )}
          <label>Attachment
            <input type="file" aria-label="Attachment" disabled={!oneJob} onChange={pickFile} />
          </label>
          <p className="small muted">{oneJob ? 'Up to 20 MB. Saved with the job documents.' : 'Pick one job under Schedule for to attach a file.'}</p>
        </div>
      ) : (
        <RepeatTab repeat={repeat} setRepeat={setRepeat} preview={preview} />
      )}
      <ErrorNote error={err} />
      {!me.isAdmin && <p className="small muted" role="note">Only Setup admins can save scheduled events for now.</p>}
      <div className="sf-modal-foot">
        <button type="button" className="btn hj-btn outline" onClick={onClose}><Icon name="close" size={12} /> Cancel</button>
        <button type="button" className="btn hj-btn run" disabled={!canSave} onClick={save}><Icon name="check" size={12} /> Save</button>
      </div>
      {pick === 'targets' && <PickModal title="Schedule for" options={targetOptions} value={f.targets} onClose={() => setPick('')} onSave={(v) => { set({ targets: v }); setPick(''); }} />}
      {pick === 'subjects' && <PickModal title="Subject(s)" options={[...subjects, ...f.subjects.filter((s) => !subjects.some(([k]) => k === s)).map((s) => [s, s])]} value={f.subjects} onClose={() => setPick('')} onSave={(v) => { set({ subjects: v }); setPick(''); }} />}
      {pick === 'forms' && <PickModal title="Form(s)" options={formOptions} value={f.form_ids} onClose={() => setPick('')} onSave={(v) => { set({ form_ids: v }); setPick(''); }} />}
    </Modal>
  );
}

function SubjectAdder({ onAdd }) {
  const [text, setText] = useState('');
  const add = () => { const s = text.trim(); if (s) { onAdd(s); setText(''); } };
  return (
    <div className="sf-row">
      <input className="grow" aria-label="New subject" placeholder="Or type a subject" value={text}
        onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
      <button type="button" className="btn hj-btn outline" onClick={add}>Add</button>
    </div>
  );
}

function RepeatTab({ repeat, setRepeat, preview }) {
  const set = (patch) => setRepeat((r) => ({ ...r, ...patch }));
  const toggleDay = (i) => set({ days: repeat.days.includes(i) ? repeat.days.filter((d) => d !== i) : [...repeat.days, i] });
  return (
    <div className="sf-tab-body">
      <label>Repeats
        <select aria-label="Repeats" value={repeat.freq} onChange={(e) => set({ freq: e.target.value })}>
          <option value="never">Never</option><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option>
        </select>
      </label>
      {repeat.freq !== 'never' && (
        <>
          <div className="sf-row sf-every">
            <span>Every</span>
            <input type="number" min={1} aria-label="Every" value={repeat.every} onChange={(e) => set({ every: e.target.value })} />
            <span>{UNIT[repeat.freq]}</span>
            {repeat.freq === 'weekly' && <span>on</span>}
            {repeat.freq === 'weekly' && DAY_SHORT.map((d, i) => (
              <label key={d} className="hj-radio"><input type="checkbox" aria-label={d} checked={repeat.days.includes(i)} onChange={() => toggleDay(i)} />{d}</label>
            ))}
          </div>
          <fieldset className="sf-ends">
            <legend>Ends:</legend>
            <label className="hj-radio"><input type="radio" name="sf-ends" checked={repeat.ends === 'never'} onChange={() => set({ ends: 'never' })} />Never</label>
            <label className="hj-radio"><input type="radio" name="sf-ends" checked={repeat.ends === 'on'} onChange={() => set({ ends: 'on' })} />On
              <input type="date" aria-label="Ends on" value={repeat.until} disabled={repeat.ends !== 'on'} onChange={(e) => set({ until: e.target.value })} /></label>
            <label className="hj-radio"><input type="radio" name="sf-ends" checked={repeat.ends === 'after'} onChange={() => set({ ends: 'after' })} />After
              <input type="number" min={1} aria-label="Occurrences" value={repeat.count} disabled={repeat.ends !== 'after'} onChange={(e) => set({ count: e.target.value })} /> occurrences</label>
          </fieldset>
        </>
      )}
      <div className="sf-repeat-preview" aria-label="Dates">
        <b>{preview.length} date{preview.length === 1 ? '' : 's'}{repeat.ends === 'never' && repeat.freq !== 'never' ? ' in the next year' : ''}:</b>
        <ul>{preview.slice(0, 12).map((d) => <li key={d}>{md(d)}/{d.slice(0, 4)}</li>)}{preview.length > 12 && <li>…</li>}</ul>
      </div>
    </div>
  );
}

