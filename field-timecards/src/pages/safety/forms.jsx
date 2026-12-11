import { useEffect, useState } from 'react';
import { db, friendly } from '../../lib/supabase.js';
import { today, niceTime } from '../../lib/dates.js';
import { ErrorNote, JobPicker } from '../../components/ui.jsx';
import {
  FORM_KINDS, FIELD_TYPES, fieldKey, validateTemplate, missingAnswers, flaggedAnswers, isReservedKey,
} from '../../lib/fieldOps.js';
import { label } from '../../lib/safety.js';
import { FOLLOWUP_KEY, DEFAULT_STATUS, assigneeText, groupBySection } from '../../lib/safetyData.js';
import { Select, sameEmail, FORM_STATUS } from './common.jsx';

// Filled forms and the form builder (moved unchanged from the old Safety page, apart from
// the follow-up note under failed items and the item anchors used by Outstanding Items).

export function AnswerInput({ f, value, onChange, disabled }) {
  const id = `q-${f.key}`;
  if (f.type === 'yesno') {
    return (
      <div className="sf-yesno" role="radiogroup" aria-label={f.label}>
        {[['yes', 'Pass'], ['no', 'Fail'], ['na', 'N/A']].map(([k, l]) => (
          <label key={k} className={`check sf-yn-${k}`}><input type="radio" name={id} checked={value === k} disabled={disabled} onChange={() => onChange(k)} /> {l}</label>
        ))}
      </div>
    );
  }
  if (f.type === 'check') return <input type="checkbox" aria-label={f.label} checked={value === true} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />;
  if (f.type === 'textarea') return <textarea aria-label={f.label} rows={3} value={value || ''} disabled={disabled} onChange={(e) => onChange(e.target.value)} />;
  return <input aria-label={f.label} type={f.type === 'number' ? 'number' : 'text'} value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value)} />;
}

export function FormFill({ template, form, job, me, onBack, initialAnswers }) {
  const [answers, setAnswers] = useState(form?.answers || initialAnswers || {});
  const [date, setDate] = useState(form?.work_date || today());
  const [pick, setPick] = useState(form?.job_number ? { job_number: form.job_number } : job);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  useEffect(() => {
    const id = typeof window !== 'undefined' ? window.location.hash.slice(1) : '';
    if (id) document.getElementById(id)?.scrollIntoView?.({ block: 'center' });
  }, []);
  if (!template) return <section className="panel"><p className="error">This form's template is missing.</p><button className="btn" onClick={onBack}>Back</button></section>;
  const fields = (template.fields || []).filter((f) => !isReservedKey(f.key));
  const status = form?.status || 'draft';
  const follow = answers[FOLLOWUP_KEY] || {};
  const canManage = me.isOffice || me.isSafety;
  const mine = !form || sameEmail(form.submitted_by, me.email);
  const editable = status === 'draft' ? (mine || canManage) : status === 'submitted' && canManage;

  async function save(nextStatus) {
    setErr(''); setOk('');
    if (nextStatus === 'submitted') {
      const miss = missingAnswers(fields, answers);
      if (miss.length) { setErr(`Answer: ${miss.join('; ')}`); return; }
    }
    const row = { answers, work_date: date, job_number: pick?.job_number || null, status: nextStatus,
      ...(nextStatus === 'submitted' && status !== 'submitted' ? { submitted_at: new Date().toISOString() } : {}) };
    if (form) {
      // Keep follow-ups saved by someone else since this form was opened.
      const fresh = await db.from('safety_form').select('answers').eq('id', form.id).maybeSingle();
      const fu = fresh.data?.answers?.[FOLLOWUP_KEY];
      if (fu) row.answers = { ...answers, [FOLLOWUP_KEY]: fu };
    }
    const res = form
      ? await db.from('safety_form').update(row).eq('id', form.id)
      : await db.from('safety_form').insert({ ...row, template_id: template.id, kind: template.kind });
    if (res.error) setErr(friendly(res.error));
    else if (nextStatus === 'draft') setOk('Saved as a draft.');
    else onBack();
  }
  async function setStatus(next) {
    setErr('');
    const extra = next === 'locked' ? { locked_by: me.email, locked_at: new Date().toISOString() } : { locked_by: null, locked_at: null };
    const { error } = await db.from('safety_form').update({ status: next, ...extra }).eq('id', form.id);
    if (error) setErr(friendly(error)); else onBack();
  }
  async function remove() {
    if (!window.confirm('Delete this draft form?')) return;
    const { error } = await db.from('safety_form').delete().eq('id', form.id);
    if (error) setErr(friendly(error)); else onBack();
  }
  const flags = flaggedAnswers(fields, answers);
  return (
    <section className="panel stack sf-form" aria-label={template.name}>
      <button type="button" className="hj-link-btn" onClick={onBack}>← All inspections</button>
      <div className="sf-item-head"><h2>{template.name}</h2><span className={`tag sf-fs-${status}`}>{FORM_STATUS[status]}</span></div>
      {form && <p className="small muted">By {form.submitted_by}{form.submitted_at ? ` · submitted ${niceTime(form.submitted_at)}` : ''}{form.locked_by ? ` · locked by ${form.locked_by}` : ''}</p>}
      <div className="sf-row">
        <label>Date <input type="date" value={date} disabled={!editable} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="grow">Job {editable ? <JobPicker value={pick} onChange={setPick} placeholder="Job" /> : <b>{pick?.job_number || '—'}</b>}</label>
      </div>
      {groupBySection(fields).map((g, _i, groups) => (
        <div key={g.section} className="sf-fill-section">
          {(groups.length > 1 || g.section !== 'General') && <h3 className="sf-report-head">{g.section}</h3>}
          <ol className="sf-questions">
            {g.fields.map((f) => (
              <li key={f.key} id={`item-${f.key}`} className={answers[f.key] === 'no' ? 'sf-q-failed' : ''}>
                <div className="sf-q-label">{f.label}{f.required && <span className="sf-req" title="Required"> *</span>}</div>
                <AnswerInput f={f} value={answers[f.key]} disabled={!editable} onChange={(v) => setAnswers({ ...answers, [f.key]: v })} />
                {answers[f.key] === 'no' && status !== 'draft' && (
                  <p className="small sf-followup-note">Follow-up: <b>{follow[f.key]?.status || DEFAULT_STATUS}</b>
                    {assigneeText(follow[f.key]?.assignees) ? ` · Assigned to ${assigneeText(follow[f.key].assignees)}` : ''}
                    {(follow[f.key]?.comments || []).map((c) => <span key={c.at} className="sf-followup-comment"><br />{c.text} <span className="muted">({c.by}, {niceTime(c.at)})</span></span>)}
                  </p>
                )}
              </li>
            ))}
          </ol>
        </div>
      ))}
      {flags.length > 0 && <div className="banner bad" role="note">Marked Fail: {flags.join('; ')}</div>}
      <ErrorNote error={err} />
      {ok && <p className="ok">{ok}</p>}
      <div className="actions">
        {editable && status === 'draft' && <button className="btn primary" onClick={() => save('submitted')}>Submit</button>}
        {editable && status === 'draft' && <button className="btn" onClick={() => save('draft')}>Save draft</button>}
        {editable && status === 'submitted' && <button className="btn primary" onClick={() => save('submitted')}>Save changes</button>}
        {canManage && status === 'submitted' && <button className="btn" onClick={() => setStatus('locked')}>Lock</button>}
        {canManage && status === 'locked' && <button className="btn" onClick={() => setStatus('submitted')}>Unlock</button>}
        {form && status === 'draft' && (mine || me.isOffice) && <button className="btn danger" onClick={remove}>Delete draft</button>}
      </div>
    </section>
  );
}

const STARTERS = {
  jsa: ['Hazards for today\'s work reviewed with the crew', 'PPE checked (hard hat, vest, glasses, boots)', 'Utilities located / 811 ticket current', 'Overhead lines identified and spotter assigned', 'Emergency plan and nearest hospital reviewed'],
  traffic_control: ['Signs set per the traffic control plan', 'Flaggers certified and in position', 'Cones / drums spaced correctly', 'Arrow board working', 'Work zone speed limit posted'],
};

export function TemplateAdmin({ templates, onBack }) {
  const [edit, setEdit] = useState(null);
  const [err, setErr] = useState('');
  const start = (kind) => setEdit({ kind, name: label(FORM_KINDS, kind), active: true, fields: (STARTERS[kind] || []).map((l, i, a) => ({ key: fieldKey(l, a.slice(0, i).map((x) => fieldKey(x))), label: l, type: 'yesno', required: true })) });
  async function save() {
    setErr('');
    const errs = validateTemplate(edit);
    if (errs.length) { setErr(errs.join(' ')); return; }
    const row = { kind: edit.kind, name: edit.name.trim(), active: edit.active !== false, fields: edit.fields };
    // Changing questions on a template that has been used bumps its version.
    const res = edit.id
      ? await db.from('safety_form_template').update({ ...row, version: (edit.version || 1) + 1 }).eq('id', edit.id)
      : await db.from('safety_form_template').insert(row);
    if (res.error) setErr(friendly(res.error)); else onBack();
  }
  const setField = (i, patch) => setEdit({ ...edit, fields: edit.fields.map((f, j) => (j === i ? { ...f, ...patch } : f)) });
  const move = (i, d) => {
    const f = [...edit.fields]; const j = i + d;
    if (j < 0 || j >= f.length) return;
    [f[i], f[j]] = [f[j], f[i]]; setEdit({ ...edit, fields: f });
  };
  if (edit) {
    return (
      <section className="panel stack sf-form" aria-label="Edit form">
        <h2>{edit.id ? 'Edit form' : 'New form'}</h2>
        <div className="sf-row">
          <label>Kind <Select value={edit.kind} onChange={(v) => setEdit({ ...edit, kind: v })} options={FORM_KINDS} aria-label="Kind" /></label>
          <label className="grow">Name <input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label>
          <label className="check"><input type="checkbox" checked={edit.active !== false} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> In use</label>
        </div>
        <h3>Questions</h3>
        <ol className="sf-questions">
          {edit.fields.map((f, i) => (
            <li key={f.key} className="sf-row">
              <input className="grow" aria-label={`Question ${i + 1}`} value={f.label} onChange={(e) => setField(i, { label: e.target.value })} />
              <input className="sf-section-input" aria-label={`Section ${i + 1}`} placeholder="Section" value={f.section || ''}
                onChange={(e) => setField(i, { section: e.target.value || undefined })} />
              <Select value={f.type} onChange={(v) => setField(i, { type: v })} options={FIELD_TYPES} aria-label={`Answer type ${i + 1}`} />
              <label className="check"><input type="checkbox" checked={!!f.required} onChange={(e) => setField(i, { required: e.target.checked })} /> Required</label>
              <button type="button" className="hj-link-btn" onClick={() => move(i, -1)} aria-label="Move up">↑</button>
              <button type="button" className="hj-link-btn" onClick={() => move(i, 1)} aria-label="Move down">↓</button>
              <button type="button" className="hj-link-btn" onClick={() => setEdit({ ...edit, fields: edit.fields.filter((_, j) => j !== i) })}>Remove</button>
            </li>
          ))}
        </ol>
        <div className="actions">
          <button type="button" className="btn" onClick={() => setEdit({ ...edit, fields: [...edit.fields, { key: fieldKey('question', edit.fields.map((f) => f.key)), label: '', type: 'yesno', required: false }] })}>Add question</button>
        </div>
        <ErrorNote error={err} />
        <div className="actions"><button className="btn primary" onClick={save}>Save form</button><button className="btn" onClick={() => { setEdit(null); setErr(''); }}>Cancel</button></div>
      </section>
    );
  }
  return (
    <section className="panel" aria-label="Set up forms">
      <h2>Inspection Forms</h2>
      {!templates.length ? <p className="muted">No forms yet.</p> : (
        <ul className="sf-attendees">
          {templates.map((t) => (
            <li key={t.id}><b>{t.name}</b> <span className="tag">{label(FORM_KINDS, t.kind)}</span> <span className="small muted">{(t.fields || []).filter((f) => !isReservedKey(f.key)).length} questions · v{t.version}{t.active ? '' : ' · not in use'}</span>
              <button type="button" className="hj-link-btn" onClick={() => setEdit({ ...t, fields: (t.fields || []).filter((f) => !isReservedKey(f.key)) })}>Edit</button>
            </li>
          ))}
        </ul>
      )}
      <h3>New form</h3>
      <div className="actions">{FORM_KINDS.map(([k, l]) => <button key={k} className="btn" onClick={() => start(k)}>{l}</button>)}</div>
      <p className="small muted">JSA and traffic control start with a few common questions you can change.</p>
    </section>
  );
}

