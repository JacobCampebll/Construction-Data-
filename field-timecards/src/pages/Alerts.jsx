import { useState } from 'react';
import { db, must, friendly } from '../lib/supabase.js';
import { useSession } from '../lib/session.jsx';
import { today, niceTime } from '../lib/dates.js';
import { useLoad, ErrorNote, JobPicker } from '../components/ui.jsx';
import DataGrid from '../components/hj/DataGrid.jsx';
import { Spinner } from '../components/hj/Feedback.jsx';
import { label } from '../lib/safety.js';
import {
  ALERT_KINDS, CHECKED_KINDS, crewMakeupEvents, equipmentDownEvents, jobNoteEvents, newEvents,
} from '../lib/fieldOps.js';

const blank = (v) => (String(v ?? '').trim() || null);
const emails = (s) => String(s || '').split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);

// Run the checks for one day and record what they find (skipping ones already recorded).
export async function runChecks(rules, date) {
  const active = rules.filter((r) => r.active !== false && CHECKED_KINDS.includes(r.kind));
  if (!active.length) return { found: 0, added: 0 };
  const cards = must(await db.from('time_card').select('id,job_number,work_date,foreman_name').eq('work_date', date).limit(2000));
  const cardIds = cards.map((c) => c.id);
  const jobs = [...new Set(cards.map((c) => c.job_number))];
  const [crew, budget, payClasses, repairs, notes, existing] = await Promise.all([
    cardIds.length ? db.from('card_employee').select('card_id,pay_class_id').in('card_id', cardIds).then(must) : [],
    jobs.length ? db.from('budget_crew').select('job_number,cost_code,pay_class_id,head_count').in('job_number', jobs).then(must) : [],
    db.from('pay_class').select('id,code').then(must),
    db.from('equipment_repair_request').select('id,equipment_id,equipment_no,job_number,problem,priority,status').eq('priority', 'down').then(must),
    jobs.length ? db.from('job_note').select('id,job_number,title,severity,active,starts_on,ends_on').in('job_number', jobs).eq('active', true).then(must) : [],
    db.from('alert_event').select('rule_id,kind,message').gte('triggered_at', `${date}T00:00:00`).then(must),
  ]);
  const found = [
    ...crewMakeupEvents(active, cards, crew || [], budget || [], payClasses || []),
    ...equipmentDownEvents(active, repairs || []),
    ...jobNoteEvents(active, cards, notes || [], date),
  ];
  const add = newEvents(found, existing || []);
  if (add.length) must(await db.from('alert_event').insert(add));
  return { found: found.length, added: add.length };
}

function RuleForm({ rule, tags, onDone }) {
  const [f, setF] = useState({
    name: rule?.name || '', kind: rule?.kind || 'crew_makeup', job: rule?.job_number ? { job_number: rule.job_number } : null,
    tag_id: rule?.tag_id || '', tolerance: rule?.condition?.tolerance ?? 0, notes: rule?.condition?.notes || '',
    notify: (rule?.notify?.emails || []).join(', '), active: rule?.active !== false,
  });
  const [err, setErr] = useState('');
  async function save() {
    setErr('');
    if (!f.name.trim()) { setErr('Name the alert.'); return; }
    if (f.kind === 'tag' && !f.tag_id) { setErr('Pick the tag.'); return; }
    const tol = Number(f.tolerance);
    if (f.kind === 'crew_makeup' && (Number.isNaN(tol) || tol < 0)) { setErr('Tolerance must be 0 or more.'); return; }
    const bad = emails(f.notify).filter((e) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
    if (bad.length) { setErr(`Not an email address: ${bad.join(', ')}`); return; }
    const row = {
      name: f.name.trim(), kind: f.kind, job_number: f.job?.job_number || null, tag_id: f.kind === 'tag' ? f.tag_id : null,
      condition: { ...(f.kind === 'crew_makeup' ? { tolerance: tol } : {}), ...(blank(f.notes) ? { notes: f.notes.trim() } : {}) },
      notify: { emails: emails(f.notify) }, active: f.active,
    };
    const res = rule?.id ? await db.from('alert_rule').update(row).eq('id', rule.id) : await db.from('alert_rule').insert(row);
    if (res.error) setErr(friendly(res.error)); else onDone();
  }
  return (
    <section className="panel stack sf-form" aria-label={rule?.id ? 'Edit alert' : 'New alert'}>
      <h2>{rule?.id ? 'Edit alert' : 'New alert'}</h2>
      <div className="sf-row">
        <label className="grow">Name <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        <label>Kind
          <select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{ALERT_KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </label>
      </div>
      <label>Job <JobPicker value={f.job} onChange={(j) => setF({ ...f, job: j })} placeholder="Every job (or pick one)" /></label>
      {f.job && <button type="button" className="hj-link-btn" onClick={() => setF({ ...f, job: null })}>Every job</button>}
      {f.kind === 'crew_makeup' && (
        <label>Allowed shortfall per pay class <input type="number" min="0" step="1" value={f.tolerance} onChange={(e) => setF({ ...f, tolerance: e.target.value })} className="js-count" /></label>
      )}
      {f.kind === 'tag' && (
        <label>Tag
          <select value={f.tag_id} onChange={(e) => setF({ ...f, tag_id: e.target.value })}>
            <option value="">Pick…</option>{tags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
      )}
      {(f.kind === 'tag' || f.kind === 'custom') && <p className="small muted">Saved for later: this kind is not checked automatically yet.</p>}
      <label>Notes <input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></label>
      <label>Who should hear about it (emails) <input value={f.notify} onChange={(e) => setF({ ...f, notify: e.target.value })} placeholder="pm@theallen.com, safety@theallen.com" /></label>
      <label className="check"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active</label>
      <ErrorNote error={err} />
      <div className="actions"><button className="btn primary" onClick={save}>Save</button><button className="btn" onClick={onDone}>Cancel</button></div>
    </section>
  );
}

// /alerts (office)
export default function Alerts() {
  const { profile } = useSession();
  const [edit, setEdit] = useState(null);
  const [day, setDay] = useState(today());
  const [show, setShow] = useState('open');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const rules = useLoad(async () => must(await db.from('alert_rule').select('*').order('name')), []);
  const tags = useLoad(async () => must(await db.from('tag').select('id,name').order('name')), []);
  const events = useLoad(async () => {
    let q = db.from('alert_event').select('*').order('triggered_at', { ascending: false }).limit(500);
    if (show === 'open') q = q.is('acknowledged_at', null);
    return must(await q);
  }, [show]);
  const ruleName = (id) => (rules.data || []).find((r) => r.id === id)?.name || '';

  async function check() {
    setBusy(true); setErr(''); setMsg('');
    try {
      const r = await runChecks(rules.data || [], day);
      setMsg(r.found ? `Found ${r.found}; ${r.added} new.` : 'Nothing found for that day.');
      events.reload();
    } catch (e) { setErr(friendly(e)); }
    setBusy(false);
  }
  async function ack(e) {
    const { error } = await db.from('alert_event').update({ acknowledged_by: profile?.email, acknowledged_at: new Date().toISOString() }).eq('id', e.id);
    if (error) setErr(friendly(error)); else events.reload();
  }
  const eventCols = [
    { key: 'triggered_at', label: 'When', render: (r) => niceTime(r.triggered_at), get: (r) => r.triggered_at },
    { key: 'kind', label: 'Kind', get: (r) => label(ALERT_KINDS, r.kind) },
    { key: 'rule', label: 'Alert', get: (r) => ruleName(r.rule_id) },
    { key: 'job_number', label: 'Job' },
    { key: 'message', label: 'What' },
    { key: 'ack', label: '', get: (r) => r.acknowledged_by || '', render: (r) => (r.acknowledged_at
      ? <span className="small muted">Seen by {r.acknowledged_by}</span>
      : <button type="button" className="hj-link-btn" onClick={() => ack(r)}>Mark seen</button>) },
  ];
  return (
    <div className="page al-page">
      <div className="page-head"><h1>Alerts</h1></div>
      <section className="panel" aria-label="Check a day">
        <h2>Check a day</h2>
        <div className="actions">
          <input type="date" aria-label="Day to check" value={day} onChange={(e) => setDay(e.target.value)} />
          <button className="btn primary" disabled={busy || rules.loading} onClick={check}>{busy ? 'Checking…' : 'Run checks'}</button>
        </div>
        <p className="small muted">Compares that day's cards with the active alerts: crew short of the budgeted crew, units reported down, and high-risk job notes on jobs that worked. Results are listed below. Emails are not sent yet; the addresses are saved for when sending is set up.</p>
        {msg && <p className="ok">{msg}</p>}
      </section>
      <ErrorNote error={err || rules.error || events.error || tags.error} />
      <h2>Results</h2>
      <div className="actions compact">
        <label className="sf-inline">Show
          <select value={show} onChange={(e) => setShow(e.target.value)}><option value="open">Not seen</option><option value="all">All</option></select>
        </label>
      </div>
      {events.loading ? <Spinner /> : <DataGrid columns={eventCols} rows={events.data || []} rowKey="id" exportName="alerts" emptyText="No alerts" />}
      <h2>Alert rules</h2>
      <div className="actions compact">{!edit && <button className="btn" onClick={() => setEdit({})}>New alert</button>}</div>
      {edit && <RuleForm rule={edit.id ? edit : null} tags={tags.data || []} onDone={() => { setEdit(null); rules.reload(); }} />}
      {rules.loading ? <Spinner /> : !(rules.data || []).length ? <p className="muted">No alerts set up yet.</p> : (
        <ul className="sf-feed">
          {rules.data.map((r) => (
            <li key={r.id} className={`panel sf-item${r.active ? '' : ' js-inactive'}`}>
              <div className="sf-item-head">
                <b>{r.name}</b><span className="tag">{label(ALERT_KINDS, r.kind)}</span>
                <span className="small">{r.job_number ? `Job ${r.job_number}` : 'Every job'}</span>
                {!r.active && <span className="tag">Inactive</span>}
                <button type="button" className="hj-link-btn sf-del" onClick={() => setEdit(r)}>Edit</button>
              </div>
              {(r.notify?.emails || []).length > 0 && <p className="small muted">Notify: {r.notify.emails.join(', ')}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
