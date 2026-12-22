import { useEffect, useRef, useState } from 'react';
import { db, friendly } from '../../lib/supabase.js';
import { useSession } from '../../lib/session.jsx';
import { today as todayFn, addDays } from '../../lib/dates.js';
import { parseDiary, formatDiary } from '../../lib/digest.js';
import { WORD_LIMIT, diaryTagList, nearestLocation, appendLocation, placeText } from '../../lib/fieldApp.js';
import * as queue from '../../lib/fieldQueue.js';
import { ErrorNote } from '../../components/ui.jsx';
import NoteTemplates from '../../components/NoteTemplates.jsx';
import Icon from '../../components/hj/Icon.jsx';
import { useField } from '../../components/field/context.js';
import FieldPageHeader from '../../components/field/FieldPageHeader.jsx';
import FieldMenu from '../../components/field/FieldMenu.jsx';
import FieldSheet from '../../components/field/FieldSheet.jsx';
import DateBadge from '../../components/field/DateBadge.jsx';
import DatePopover from '../../components/field/DatePopover.jsx';
import { useDayCard } from './useDayCard.js';
import { useRevisions } from './FieldTimeCard.jsx';
import { NoJob } from './FieldCommon.jsx';
import FieldVoiceLog from './FieldVoiceLog.jsx';
import { DIARY_MODES, readDiaryMode, writeDiaryMode } from '../../lib/voiceLog.js';

const EMPTY = { conditions: '', notes: '', tags: [] };

/*
 * Diary (HeavyJob): Working Conditions (200 characters), Tags on the left, Notes on the right.
 * Saved into the day's time card diary as "Working conditions: …", the notes, then "Tags: …"
 * (FB-DIARY). Send (and leaving a box) saves; offline, it waits in the unsent queue.
 * The Standard | Voice Log toggle (kept on this iPad) swaps the Tags / Notes split for the
 * Voice Log panel; both edit the same diary, so switching never loses anything.
 */
export default function FieldDiary() {
  const f = useField();
  const { settings } = useSession();
  const dc = useDayCard();
  const [v, setV] = useState(EMPTY);
  const notesBox = useRef(null);
  const [saved, setSaved] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState(null);
  const [mode, setModeState] = useState(readDiaryMode);
  const setMode = (m) => { setModeState(m); writeDiaryMode(m); };
  const card = dc.card;
  const t = todayFn();
  const jobNo = f.job?.job_number || '';
  const rev = useRevisions(card?.id, f.refreshKey);
  const readOnly = Boolean(card) && !dc.editable;

  useEffect(() => {
    const p = card ? parseDiary(card.diary) : EMPTY;
    setV(p); setSaved(card ? formatDiary(p) : null);
  }, [card?.id, card?.diary]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!f.job) return <NoJob title="Diary" />;

  const text = formatDiary(v);
  const dirty = text !== saved && !(text === null && saved === null);

  async function save({ quiet = false } = {}) {
    if (readOnly || busy) return;
    if (!dirty && card) { if (!quiet) f.notify('Diary saved'); return; }
    if (!text && !card) return;
    setBusy(true); setErr('');
    try {
      let id = card?.id;
      if (!id) {
        if (quiet) { setBusy(false); return; }
        if (!window.confirm(`Start today's time card for ${jobNo} to hold the diary?`)) { setBusy(false); return; }
        id = await dc.create(1);
      }
      try {
        const { error } = await db.from('time_card').update({ diary: text }).eq('id', id);
        if (error) throw error;
        setSaved(text);
        if (!quiet) f.notify('Diary saved');
      } catch (e) {
        if (!queue.isNetworkError(e)) throw e;
        queue.enqueue({ kind: 'diary', job: jobNo, date: f.date, payload: { card_id: id, diary: text } });
        setSaved(text);
        f.notify('Saved on this iPad — will send when online');
      }
    } catch (e) { setErr(friendly(e)); }
    setBusy(false);
  }

  async function copyYesterday() {
    const { data } = await db.from('time_card').select('diary').eq('job_number', jobNo).eq('work_date', addDays(f.date, -1)).eq('foreman_email', dc.owner.email).limit(1);
    const prev = parseDiary(data?.[0]?.diary).conditions;
    if (!prev) { f.notify('No working conditions yesterday'); return; }
    setV((x) => ({ ...x, conditions: prev.slice(0, WORD_LIMIT) }));
  }

  function addLocation() {
    const geo = globalThis.navigator?.geolocation;
    if (!geo) { f.notify('Location is off for this browser'); return; }
    geo.getCurrentPosition(async (pos) => {
      const { latitude: lat, longitude: lon } = pos.coords;
      let near = null;
      try { const { data } = await db.from('job_location').select('name,latitude,longitude').eq('job_number', jobNo); near = nearestLocation(lat, lon, data || []); } catch { near = null; }
      setV((x) => ({ ...x, conditions: appendLocation(x.conditions, placeText(lat, lon, near), WORD_LIMIT) }));
    }, () => f.notify('Location is off for this browser'), { enableHighAccuracy: true, timeout: 15000 });
  }

  const headerActions = [
    { key: 'options', node: (
      <FieldMenu trigger={<span>Options</span>} ariaLabel="Options" buttonClass="fa-action" items={[
        { key: 'copy', label: "Copy yesterday's working conditions", icon: 'copy', disabled: readOnly, onClick: copyYesterday },
        { key: 'clear', label: 'Clear', icon: 'x', disabled: readOnly, onClick: () => setV(EMPTY) },
      ]} />
    ) },
    !readOnly && { key: 'send', label: 'Send', icon: 'plane', disabled: busy, onClick: () => save() },
  ];
  const tagLib = diaryTagList(settings);

  return (
    <div className="fa-page fa-diary">
      <FieldPageHeader title={`Diary (${jobNo})`} actions={headerActions} />
      <div className="fa-diary-modebar">
        <div className="fa-seg fa-diary-mode" role="tablist" aria-label="Diary mode">
          {DIARY_MODES.map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={mode === k} className={mode === k ? 'on' : ''} onClick={() => setMode(k)}>{l}</button>
          ))}
        </div>
      </div>
      <ErrorNote error={err || dc.err} />
      {readOnly && <div className="fa-statusline" role="status">This card is {card.status.replace(/_/g, ' ')}. The diary is read-only until it is revised.</div>}
      {dc.cards === null ? <div className="fa-body"><p className="fa-muted">Loading…</p></div> : (
      <div className="fa-body">
        <div className="fa-diary-top">
          <DateBadge date={f.date} today={t} onClick={() => setDialog('date')} />
          <label className="fa-cond">
            <span className="fa-field-label">Working Conditions</span>
            <textarea
              maxLength={WORD_LIMIT} rows={3} value={v.conditions} readOnly={readOnly} placeholder="How was the job site today?"
              onChange={(e) => setV({ ...v, conditions: e.target.value.slice(0, WORD_LIMIT) })} onBlur={() => save({ quiet: true })}
            />
            <span className="fa-counter" aria-live="polite">{v.conditions.length}/{WORD_LIMIT}</span>
          </label>
          {!readOnly && <button type="button" className="fa-action fa-useloc" onClick={addLocation}><Icon name="mappin" size={18} />Use Location</button>}
        </div>
        {mode === 'voice' ? (
          <FieldVoiceLog v={v} setV={setV} readOnly={readOnly} onSave={() => save({ quiet: true })} onOpenTags={() => setDialog('tags')} jobNo={jobNo} date={f.date} today={t} />
        ) : (
        <>
        {!readOnly && <NoteTemplates label="Diary note templates" inputRef={notesBox} onInsert={(notes) => setV((x) => ({ ...x, notes }))} />}
        <div className="fa-diary-split">
          <section className="fa-tags" aria-label="Tags">
            <div className="fa-tags-head"><span className="fa-field-label">Tags</span>
              {!readOnly && <button type="button" className="fa-icon-btn" aria-label="Add tags" onClick={() => setDialog('tags')}><Icon name="plus" size={20} /></button>}
            </div>
            <ul className="fa-chips">
              {v.tags.map((tag) => (
                <li key={tag} className="fa-chip">{tag}
                  {!readOnly && <button type="button" aria-label={`Remove ${tag}`} onClick={() => setV({ ...v, tags: v.tags.filter((x) => x !== tag) })}>×</button>}
                </li>
              ))}
            </ul>
          </section>
          <label className="fa-notes">
            <span className="fa-field-label">Notes</span>
            <textarea ref={notesBox} value={v.notes} readOnly={readOnly} placeholder="What else happened on the job today?" onChange={(e) => setV({ ...v, notes: e.target.value })} onBlur={() => save({ quiet: true })} />
          </label>
        </div>
        </>
        )}
      </div>
      )}
      <footer className="fa-subfoot">Unsent: {f.queue.filter((q) => q.job === jobNo && q.date === f.date).length}, Rev: {rev}</footer>
      {dialog === 'date' && <DatePopover date={f.date} today={t} onPick={f.setDate} onClose={() => setDialog(null)} />}
      {dialog === 'tags' && (
        <FieldSheet title="Tags" onClose={() => setDialog(null)}>
          <div className="fa-group">
            {[...new Set([...tagLib, ...v.tags])].map((tag) => (
              <label key={tag} className="fa-group-row">
                <span>{tag}</span>
                <input type="checkbox" checked={v.tags.includes(tag)} onChange={(e) => setV((x) => ({ ...x, tags: e.target.checked ? [...x.tags, tag] : x.tags.filter((y) => y !== tag) }))} />
              </label>
            ))}
          </div>
        </FieldSheet>
      )}
    </div>
  );
}
