import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import NoteTemplates from '../../components/NoteTemplates.jsx';
import { filledNote } from '../../lib/noteTemplates.js';
import Icon from '../../components/hj/Icon.jsx';
import { createDictation, appendDictation, dictationSupported } from '../../lib/voiceDictation.js';
import { highlightSegments, detectKeywords, suggestTags } from '../../lib/voiceLogKeywords.js';
import { photoLabel, savePhotoLabel, PHOTO_LABEL_PRESETS, dayWeatherSlots } from '../../lib/voiceLog.js';
import { photoCall } from '../card/DiaryTab.jsx';
import { useJobWeatherState, WeatherHint } from '../Digest.jsx';

export const NO_DICTATION = "Voice dictation isn't available in this browser — type below";

/*
 * Voice Log panel of the Field Diary. It edits the same diary as Standard mode (notes and
 * tags come in through v / setV), adding: tap-to-dictate with the browser's own speech
 * recognition, a highlighted preview of job words, one-tap tag suggestions, the day's
 * photos with labels, and the 12AM / 6AM / 12PM / 6PM weather.
 */
export default function FieldVoiceLog({ v, setV, readOnly, onSave, onOpenTags, jobNo, date, today }) {
  const notesBox = useRef(null);
  return (
    <div className="fa-voicelog">
      {!readOnly && <DictationBar onFinal={(said) => setV((x) => ({ ...x, notes: appendDictation(x.notes, said) }))} onStop={onSave} />}
      {!readOnly && <NoteTemplates label="Diary note templates" inputRef={notesBox} onInsert={(notes) => setV((x) => ({ ...x, notes }))} />}
      <label className="fa-notes fa-vl-notes">
        <span className="fa-field-label">Notes</span>
        <textarea ref={notesBox} value={v.notes} readOnly={readOnly} placeholder="What else happened on the job today?" onChange={(e) => setV({ ...v, notes: e.target.value })} onBlur={onSave} />
      </label>
      {/* Template headings still blank are not job words. */}
      <KeywordPreview text={filledNote(v.notes)} />
      <TagSuggestions v={v} setV={setV} readOnly={readOnly} onOpenTags={onOpenTags} />
      <PhotoStrip jobNo={jobNo} date={date} readOnly={readOnly} />
      <DayWeather jobNo={jobNo} date={date} today={today} />
    </div>
  );
}

// Start / Stop Dictation with the live "Listening" light and the words heard so far.
export function DictationBar({ onFinal, onStop, win = typeof window === 'undefined' ? undefined : window }) {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [problem, setProblem] = useState('');
  const ctl = useRef(null);
  const finalRef = useRef(onFinal);
  const stopRef = useRef(onStop);
  finalRef.current = onFinal;
  stopRef.current = onStop;
  const supported = dictationSupported(win);

  useEffect(() => () => ctl.current?.stop(), []);

  if (!supported) return <p className="fa-vl-note" role="note">{NO_DICTATION}</p>;

  function start() {
    setProblem('');
    ctl.current = createDictation({
      win,
      onInterim: setInterim,
      onFinal: (said) => finalRef.current(said),
      onState: (on) => { setListening(on); if (!on) stopRef.current?.(); },
      onError: (code) => setProblem(code === 'not-allowed' || code === 'service-not-allowed' ? 'Microphone is off for this browser' : 'Dictation stopped — tap Start Dictation to try again'),
    });
    ctl.current.start();
  }

  return (
    <div className="fa-vl-dictate">
      {listening ? (
        <button type="button" className="fa-vl-mic on" onClick={() => ctl.current?.stop()}><Icon name="mic" size={20} />Stop Dictation</button>
      ) : (
        <button type="button" className="fa-vl-mic" onClick={start}><Icon name="mic" size={20} />Start Dictation</button>
      )}
      <span className={`fa-vl-live${listening ? ' on' : ''}`} role="status" aria-live="polite">
        {listening ? <><span className="fa-vl-dot" aria-hidden="true" />Listening…</> : 'Tap to dictate into Notes'}
      </span>
      {listening && interim && <p className="fa-vl-interim" data-testid="dictation-interim">{interim}</p>}
      {problem && <p className="fa-vl-note">{problem}</p>}
    </div>
  );
}

// The notes with job words in orange pills and issue words underlined in red.
export function KeywordPreview({ text }) {
  const parts = highlightSegments(text);
  const found = detectKeywords(text);
  if (!parts.some((p) => p.kind)) return null;
  return (
    <section className="fa-vl-preview" aria-label="Keyword preview">
      <div className="fa-vl-preview-text">
        {parts.map((p, i) => (p.kind ? <mark key={i} className={p.kind === 'alert' ? 'fa-vl-alert' : 'fa-vl-hit'} data-kind={p.kind}>{p.text}</mark> : <span key={i}>{p.text}</span>))}
      </div>
      {found.alerts.length > 0 && (
        <ul className="fa-vl-alerts" aria-label="Flagged issues">
          {found.alerts.map((a) => <li key={a} className="fa-vl-alert-pill"><Icon name="alert" size={14} />{a}</li>)}
        </ul>
      )}
    </section>
  );
}

// Diary tags with one-tap suggestions from the words in the notes.
export function TagSuggestions({ v, setV, readOnly, onOpenTags }) {
  const ideas = readOnly ? [] : suggestTags(filledNote(v.notes), v.tags);
  return (
    <section className="fa-vl-tags" aria-label="Tags">
      <div className="fa-tags-head"><span className="fa-field-label">Tags</span>
        {!readOnly && <button type="button" className="fa-icon-btn" aria-label="Add tags" onClick={onOpenTags}><Icon name="plus" size={20} /></button>}
      </div>
      <ul className="fa-chips">
        {v.tags.map((tag) => (
          <li key={tag} className="fa-chip">{tag}
            {!readOnly && <button type="button" aria-label={`Remove ${tag}`} onClick={() => setV({ ...v, tags: v.tags.filter((x) => x !== tag) })}>×</button>}
          </li>
        ))}
      </ul>
      {ideas.length > 0 && (
        <div className="fa-vl-suggest">
          <span className="fa-muted">Suggested:</span>
          {ideas.map((tag) => (
            <button key={tag} type="button" className="fa-vl-suggest-chip" aria-label={`Add tag ${tag}`}
              onClick={() => setV((x) => (x.tags.includes(tag) ? x : { ...x, tags: [...x.tags, tag] }))}>+ {tag}</button>
          ))}
        </div>
      )}
    </section>
  );
}

// The day's photos in a sideways strip with orange label pills, and + Photo.
export function PhotoStrip({ jobNo, date, readOnly }) {
  const [photos, setPhotos] = useState(null);
  const [editing, setEditing] = useState(null);
  const [draft, setDraft] = useState('');
  const [, bump] = useState(0);

  useEffect(() => {
    let live = true;
    setPhotos(null);
    photoCall('GET', `?${new URLSearchParams({ job_number: jobNo, from: date, to: date })}`)
      .then((r) => live && setPhotos((r?.photos || []).filter((p) => !p.work_date || p.work_date === date)), () => live && setPhotos([]));
    return () => { live = false; };
  }, [jobNo, date]);

  function edit(p) { setEditing(p.id); setDraft(photoLabel(p)); }
  const [note, setNote] = useState('');
  // Writes card_photo.caption; the row in the strip takes the new caption at once. A label the
  // database refused is kept on this iPad and the strip says so.
  async function keep(id, label) {
    setEditing(null);
    const { label: caption, stored } = await savePhotoLabel(id, label);
    setPhotos((list) => (list || []).map((p) => (p.id === id ? { ...p, caption } : p)));
    setNote(stored === 'db' ? '' : 'Label kept on this iPad until it can be saved');
    bump((n) => n + 1);
  }

  return (
    <section className="fa-vl-photos" aria-label="Photos">
      <div className="fa-tags-head"><span className="fa-field-label">Photos</span></div>
      <ul className="fa-vl-strip">
        {(photos || []).map((p, i) => {
          const label = photoLabel(p);
          return (
            <li key={p.id} className="fa-vl-shot">
              {p.url ? <img src={p.url} alt={label || `Photo ${i + 1}`} loading="lazy" /> : <span className="fa-vl-noimg"><Icon name="photo" size={28} /></span>}
              <button type="button" className="fa-vl-label" disabled={readOnly} aria-label={`Label for photo ${i + 1}: ${label || 'none'}`} onClick={() => edit(p)}>{label || '+ Label'}</button>
            </li>
          );
        })}
        <li className="fa-vl-shot add">
          <Link to="/field/photos" className="fa-vl-addphoto" aria-label="+ Photo"><Icon name="camera" size={22} />+ Photo</Link>
        </li>
      </ul>
      {photos !== null && photos.length === 0 && <p className="fa-muted">No photos for this day yet</p>}
      {note && <p className="fa-muted" role="status">{note}</p>}
      {editing && (
        <form className="fa-vl-labeler" aria-label="Photo label" onSubmit={(e) => { e.preventDefault(); keep(editing, draft); }}>
          <input aria-label="Photo label text" value={draft} maxLength={40} autoFocus onChange={(e) => setDraft(e.target.value)} />
          <div className="fa-vl-presets">
            {PHOTO_LABEL_PRESETS.map((l) => <button key={l} type="button" className="fa-vl-preset" onClick={() => keep(editing, l)}>{l}</button>)}
          </div>
          <div className="fa-vl-labeler-actions">
            <button type="button" className="fa-action" onClick={() => setEditing(null)}>Cancel</button>
            <button type="submit" className="fa-action">Save Label</button>
          </div>
        </form>
      )}
    </section>
  );
}

// 12AM / 6AM / 12PM / 6PM at the job's saved location (Open-Meteo). A job with no saved
// coordinates shows the "Set job location for weather" hint instead of four "?" pills.
export function DayWeather({ jobNo, date, today }) {
  const { days, noLocation } = useJobWeatherState(jobNo, [date], today);
  const slots = dayWeatherSlots(date, days);
  const any = slots.some((s) => s.tone !== 'unknown');
  if (noLocation && !any) {
    return <section className="fa-vl-weather" aria-label="Day weather"><WeatherHint className="fa-vl-wx-hint" /></section>;
  }
  return (
    <section className="fa-vl-weather" aria-label="Day weather">
      <ol className="fa-vl-wx">
        {slots.map((s) => (
          <li key={s.hour} className="fa-vl-wx-slot">
            <span className="fa-vl-wx-time">{s.label}</span>
            <span className="fa-vl-wx-temp">{s.temp == null ? '?' : `${s.temp}°F`}</span>
            <span className={`fa-vl-wx-pill ${s.tone}`}>{s.condition}</span>
          </li>
        ))}
      </ol>
      {any && <a className="dg-w-credit" href="https://open-meteo.com/" target="_blank" rel="noreferrer">Weather data by Open-Meteo.com</a>}
    </section>
  );
}
