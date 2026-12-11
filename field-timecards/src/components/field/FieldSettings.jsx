import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSession } from '../../lib/session.jsx';
import { useHideTestData } from '../../lib/testData.js';
import { writeFieldMode } from '../../lib/fieldMode.js';
import { db } from '../../lib/supabase.js';
import { LOCAL_PREFIX, LOCAL_NOTE } from '../../lib/setupStore.js';
import { DEFAULT_DIARY_TAGS, diaryTagList } from '../../lib/fieldApp.js';
import SelectJobModal from '../hj/SelectJobModal.jsx';
import FieldSheet from './FieldSheet.jsx';
import { useField } from './context.js';

export const FIELD_VERSION = 'Field App 1.0';
const VIEW_KEY = 'taccon.field.view';
export const readStartView = () => { try { return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid'; } catch { return 'grid'; } };
export const writeStartView = (v) => { try { localStorage.setItem(VIEW_KEY, v); } catch { /* private mode */ } };

/*
 * Field App settings: default job, start view, hide test data, back to the desktop view, and
 * (office) the diary tag list. Tag edits go to the diary_tags setting; if the database refuses,
 * they stay on this computer (taccon.setup.diary_tags).
 */
export default function FieldSettings({ onClose }) {
  const f = useField();
  const nav = useNavigate();
  const { isOffice, settings, reload } = useSession();
  const [hide, setHide] = useHideTestData();
  const [picking, setPicking] = useState(false);
  const [tags, setTags] = useState(() => diaryTagList(settings).join('\n'));
  const [note, setNote] = useState('');
  async function saveTags() {
    const list = tags.split('\n').map((s) => s.trim()).filter(Boolean);
    const { error } = await db.from('setting').upsert({ key: 'diary_tags', value: list.length ? list : DEFAULT_DIARY_TAGS });
    if (error) {
      try { localStorage.setItem(`${LOCAL_PREFIX}diary_tags`, JSON.stringify(list)); } catch { /* private mode */ }
      setNote(LOCAL_NOTE);
    } else { setNote('Saved'); reload?.(); }
  }
  return (
    <FieldSheet title="Settings" onClose={onClose}>
      <div className="fa-group">
        <div className="fa-group-row">
          <span>Default job</span>
          <button type="button" className="fa-link" onClick={() => setPicking(true)}>{f.job ? `${f.job.job_number} ${f.job.job_name || ''}` : 'Select Job'}</button>
        </div>
        <div className="fa-group-row">
          <span id="fa-start-view">Start view</span>
          <div className="fa-seg" role="tablist" aria-labelledby="fa-start-view">
            {[['grid', 'Grid'], ['list', 'List']].map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={f.view === k} className={f.view === k ? 'on' : ''} onClick={() => { f.setView(k); writeStartView(k); }}>{l}</button>
            ))}
          </div>
        </div>
        <label className="fa-group-row">
          <span>Hide test data</span>
          <input type="checkbox" checked={hide} onChange={(e) => setHide(e.target.checked)} />
        </label>
        <div className="fa-group-row">
          <span>Desktop view</span>
          <button type="button" className="fa-link" onClick={() => { writeFieldMode('desktop'); onClose(); nav('/'); }}>Use desktop view</button>
        </div>
      </div>
      {isOffice && (
        <div className="fa-group">
          <label className="fa-group-col">
            <span>Diary tags (one per line)</span>
            <textarea rows={6} value={tags} onChange={(e) => setTags(e.target.value)} />
          </label>
          <div className="fa-group-row"><span className="fa-muted">{note}</span><button type="button" className="fa-btn primary" onClick={saveTags}>Save tags</button></div>
        </div>
      )}
      <p className="fa-muted fa-version">{FIELD_VERSION}</p>
      {picking && <SelectJobModal value={f.job?.job_number} onPick={(j) => { f.setJob(j); setPicking(false); }} onClose={() => setPicking(false)} />}
    </FieldSheet>
  );
}
