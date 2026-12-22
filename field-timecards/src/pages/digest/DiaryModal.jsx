import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { db, must, friendly } from '../../lib/supabase.js';
import { useSession } from '../../lib/session.jsx';
import { today } from '../../lib/dates.js';
import { parseDiary, formatDiary } from '../../lib/digest.js';
import NoteTemplates from '../../components/NoteTemplates.jsx';
import Icon from '../../components/hj/Icon.jsx';
import { Spinner } from '../../components/hj/Feedback.jsx';
import { PickModal } from '../../components/hj/HistoryFilters.jsx';
import SelectJobModal from '../../components/hj/SelectJobModal.jsx';
import SelectForemanModal from '../../components/hj/SelectForemanModal.jsx';

export const COND_MAX = 200;
export const NOTES_MAX = 7500;

function Field({ label, required, children, className = '' }) {
  return (
    <div className={`dm-field ${className}`.trim()}>
      <span className="dm-label">{label}{required && <i className="dm-req"> *</i>}</span>
      {children}
    </div>
  );
}

/*
 * Add Diary / Edit Diary (HeavyJob's Material-style card). The diary belongs to one time card
 * (job + foreman + date, picked shift); with no card the modal links to Start a card and saves
 * nothing. Adding on a card that already has a diary switches to editing it (one diary per
 * foreman, job and date). Working conditions, notes and tags are stored in the card's diary
 * text (formatDiary).
 *   mode 'add': job / foreman / date from the page.   mode 'edit': card { id, job_number, … }.
 */
export default function DiaryModal({ mode: startMode = 'add', card: editCard = null, job: startJob, foreman: startForeman = '', date: startDate, scheduleNames = [], onClose, onSaved }) {
  const { isOffice, profile } = useSession();
  const locked = startMode === 'edit';
  const [mode, setMode] = useState(startMode);
  const [job, setJob] = useState(locked ? { job_number: editCard.job_number, job_name: editCard.job_name || '' } : startJob || null);
  const [foreman, setForeman] = useState(locked ? { name: editCard.foreman_name, code: '' } : startForeman ? { name: startForeman, code: '' } : null);
  const [date, setDate] = useState(locked ? editCard.work_date : startDate || today());
  const [cards, setCards] = useState(locked ? [editCard] : null);
  const [cardId, setCardId] = useState(locked ? editCard.id : '');
  const [conditions, setConditions] = useState('');
  const [notes, setNotes] = useState('');
  const notesBox = useRef(null);
  const [tags, setTags] = useState([]);
  const [tagRows, setTagRows] = useState(null);
  const [pick, setPick] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadingDiary, setLoadingDiary] = useState(false);

  // No foreman from the page: the signed-in user's own employee record.
  useEffect(() => {
    if (locked || foreman || !profile?.employee_id) return undefined;
    let live = true;
    db.from('employee').select('employee_no,first_name,last_name').eq('id', profile.employee_id).maybeSingle()
      .then(({ data: e }) => { if (live && e) setForeman({ name: `${e.first_name || ''} ${e.last_name || ''}`.trim(), code: e.employee_no || '' }); });
    return () => { live = false; };
  }, [profile?.employee_id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Time cards for the job, foreman and date.
  useEffect(() => {
    if (locked) return undefined;
    if (!job || !foreman?.name || !date) { setCards([]); setCardId(''); return undefined; }
    let live = true;
    setCards(null);
    db.from('v_card_summary').select('id,job_number,job_name,foreman_name,work_date,shift,status').eq('job_number', job.job_number).eq('work_date', date)
      .ilike('foreman_name', foreman.name).order('shift')
      .then(({ data, error }) => {
        if (!live) return;
        if (error) { setErr(friendly(error)); setCards([]); return; }
        const list = (data || []).filter((c) => String(c.foreman_name || '').toLowerCase() === foreman.name.toLowerCase() || (data || []).length === 1);
        setCards(list);
        setCardId(list[0]?.id || '');
      });
    return () => { live = false; };
  }, [job?.job_number, foreman?.name, date]); // eslint-disable-line react-hooks/exhaustive-deps

  // The picked card's current diary: Add on a card with a diary becomes Edit, prefilled.
  useEffect(() => {
    if (!cardId) { if (!locked) { setMode('add'); setConditions(''); setNotes(''); setTags([]); } return undefined; }
    let live = true;
    setLoadingDiary(true);
    db.from('time_card').select('id,diary').eq('id', cardId).maybeSingle().then(({ data }) => {
      if (!live) return;
      setLoadingDiary(false);
      const d = parseDiary(data?.diary);
      const has = Boolean(d.conditions || d.notes || d.tags.length);
      if (has || locked) { setMode('edit'); setConditions(d.conditions.slice(0, COND_MAX)); setNotes(d.notes.slice(0, NOTES_MAX)); setTags(d.tags); }
      else { setMode('add'); setConditions(''); setNotes(''); setTags([]); }
    });
    return () => { live = false; };
  }, [cardId]); // eslint-disable-line react-hooks/exhaustive-deps

  function openTags() {
    setPick('tags');
    if (tagRows) return;
    db.from('tag').select('name,description,applies_to,active').eq('active', true).in('applies_to', ['any']).order('name')
      .then(({ data }) => setTagRows((data || []).filter((t) => t.active !== false && (t.applies_to || 'any') === 'any')));
  }

  const ready = Boolean(job && foreman?.name && date && cardId && (conditions.trim() || notes.trim()));
  async function submit() {
    if (!ready || busy) return;
    setErr(''); setBusy(true);
    try {
      must(await db.from('time_card').update({ diary: formatDiary({ conditions, notes, tags }) }).eq('id', cardId));
      onSaved?.();
    } catch (e) { setErr(friendly(e)); setBusy(false); }
  }

  const title = mode === 'edit' ? 'Edit Diary' : 'Add Diary';
  const close = busy ? () => {} : onClose;
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && !pick && close();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });
  const newCard = job ? `/new?${new URLSearchParams({ job: job.job_number, date, ...(foreman?.name ? { foreman: foreman.name } : {}) }).toString()}` : '/new';

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dm-card" role="dialog" aria-label={title}>
        <div className="dm-head"><h2>{title}</h2><button type="button" className="dm-x" aria-label="Close" onClick={close}><Icon name="close" size={14} /></button></div>
        <div className="dm-body">
          <div className="dm-row">
            <Field label="JOB" required>
              <button type="button" className="dm-select" disabled={locked} aria-label="Job" onClick={() => setPick('job')}>
                <span>{job ? `${job.job_number}: ${job.job_name || ''}`.trim() : 'Select job'}</span><Icon name="down" size={12} />
              </button>
            </Field>
            <Field label="FOREMAN" required>
              <button type="button" className="dm-select" disabled={locked || !isOffice} aria-label="Foreman" onClick={() => setPick('foreman')}>
                <span>{foreman?.name ? `${foreman.code ? `${foreman.code}: ` : ''}${foreman.name}` : 'Select foreman'}</span><Icon name="down" size={12} />
              </button>
            </Field>
            <Field label="DATE" required>
              <input type="date" aria-label="Date" value={date} max={today()} disabled={locked} onChange={(e) => e.target.value && setDate(e.target.value)} />
            </Field>
          </div>
          {!locked && cards === null && <Spinner inline label="Finding the time card" />}
          {!locked && cards && cards.length > 1 && (
            <Field label="SHIFT" className="dm-shift">
              <select aria-label="Shift" value={cardId} onChange={(e) => setCardId(e.target.value)}>
                {cards.map((c) => <option key={c.id} value={c.id}>Shift {c.shift || 1}</option>)}
              </select>
            </Field>
          )}
          {!locked && cards && cards.length === 0 && job && foreman?.name && (
            <p className="dm-note">No time card for this foreman, job and date yet. <Link to={newCard}>Start a card</Link></p>
          )}
          <Field label="WORKING CONDITIONS" className="dm-wide">
            <textarea rows={2} aria-label="Working conditions" maxLength={COND_MAX} value={conditions} disabled={loadingDiary}
              onChange={(e) => setConditions(e.target.value.slice(0, COND_MAX))} />
            <span className="dm-count">{conditions.length}/{COND_MAX} characters</span>
          </Field>
          <Field label="NOTES" className="dm-wide">
            <NoteTemplates label="Diary note templates" inputRef={notesBox} max={NOTES_MAX} onInsert={setNotes} />
            <textarea ref={notesBox} rows={4} aria-label="Notes" maxLength={NOTES_MAX} value={notes} disabled={loadingDiary}
              onChange={(e) => setNotes(e.target.value.slice(0, NOTES_MAX))} />
            <span className="dm-count">{notes.length}/{NOTES_MAX} characters</span>
          </Field>
          <div className="dm-tags-head"><span>Tags</span><button type="button" className="hj-link-btn" onClick={openTags}><Icon name="plus" size={11} /> ADD TAGS</button></div>
          <div className="dm-tags">
            {tags.length === 0 ? <span className="muted">No tags selected</span> : tags.map((t) => (
              <span key={t} className="dm-chip"><Icon name="tag" size={11} />{t}
                <button type="button" aria-label={`Remove ${t}`} onClick={() => setTags(tags.filter((x) => x !== t))}>×</button>
              </span>
            ))}
          </div>
          {err && <p className="error">{err}</p>}
        </div>
        <div className="dm-foot">
          <button type="button" className="dm-cancel" disabled={busy} onClick={onClose}>CANCEL</button>
          <button type="button" className="dm-submit" disabled={!ready || busy} onClick={submit}>{busy ? 'SAVING…' : 'SUBMIT'}</button>
        </div>
      </div>
      {pick === 'job' && <SelectJobModal value={job?.job_number} onClose={() => setPick('')} onPick={(j) => { setJob(j); setPick(''); }} />}
      {pick === 'foreman' && <SelectForemanModal scheduleNames={scheduleNames} onClose={() => setPick('')} onPick={(f) => { setForeman({ name: f.name, code: f.code }); setPick(''); }} />}
      {pick === 'tags' && (
        tagRows === null ? null : (
          <PickModal title="Select Tags" value={tags}
            options={tagRows.map((t) => [t.name, t.description ? `${t.name}: ${t.description}` : t.name])}
            onClose={() => setPick('')} onSave={(v) => { setTags(v); setPick(''); }} />
        )
      )}
    </div>
  );
}
