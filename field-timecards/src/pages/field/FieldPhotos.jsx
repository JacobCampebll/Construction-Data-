import { useEffect, useRef, useState } from 'react';
import { useSession } from '../../lib/session.jsx';
import { niceTime } from '../../lib/dates.js';
import { PHOTO_RANGES, fieldRange } from '../../lib/fieldApp.js';
import * as queue from '../../lib/fieldQueue.js';
import { ErrorNote } from '../../components/ui.jsx';
import Icon from '../../components/hj/Icon.jsx';
import { useField } from '../../components/field/context.js';
import FieldPageHeader from '../../components/field/FieldPageHeader.jsx';
import FieldMenu from '../../components/field/FieldMenu.jsx';
import FieldSheet from '../../components/field/FieldSheet.jsx';
import { photoCall, shrinkImage } from '../card/DiaryTab.jsx';
import { useDayCard } from './useDayCard.js';
import { NoJob } from './FieldCommon.jsx';

// Segmented control (HeavyJob's dark "on" segment, Allen green here).
export function Segmented({ label, options, value, onChange }) {
  return (
    <div className="fa-seg" role="tablist" aria-label={label}>
      {options.map(([k, l]) => (
        <button key={k} type="button" role="tab" aria-selected={value === k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>{l}</button>
      ))}
    </div>
  );
}

/*
 * Photos (HeavyJob): the job's photos as a square grid, newest day first, with the green +
 * button to take or pick pictures. They go on the day's time card through the photo service;
 * offline they wait on this iPad.
 */
export default function FieldPhotos() {
  const f = useField();
  const { profile, isOffice, weekStart } = useSession();
  const dc = useDayCard();
  const [range, setRange] = useState('today');
  const [who, setWho] = useState('me');
  const [photos, setPhotos] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState(new Set());
  const [filterOpen, setFilterOpen] = useState(false);
  const [viewing, setViewing] = useState(null);
  const jobNo = f.job?.job_number || '';

  async function load() {
    if (!jobNo) return;
    const { from, to } = fieldRange(range, f.date, weekStart);
    try {
      const r = await photoCall('GET', `?${new URLSearchParams({ job_number: jobNo, from, to })}`);
      setPhotos(r.photos || []); setErr('');
    } catch (e) { setPhotos([]); setErr(e.message); }
  }
  useEffect(() => { load(); }, [jobNo, range, f.date, f.refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!f.job) return <NoJob title="Photos" />;

  const me = String(profile?.email || '').toLowerCase();
  const myName = String(profile?.display_name || '').toLowerCase();
  const mine = (p) => String(p.uploaded_by || '').toLowerCase() === me || String(p.foreman_name || '').toLowerCase() === myName;
  const shown = (photos || []).filter((p) => (isOffice && who === 'all') || mine(p));
  const waiting = f.queue.filter((q) => q.kind === 'photo' && q.job === jobNo).length;

  async function upload(files) {
    if (!files.length) return;
    setBusy(true); setErr('');
    try {
      let id = dc.card?.id;
      if (!id) {
        if (!window.confirm(`Start today's time card for ${jobNo} to hold the photos?`)) { setBusy(false); return; }
        id = await dc.create(1);
      }
      let kept = 0;
      for (const file of files) {
        const data = await shrinkImage(file);
        try {
          await photoCall('POST', '', { card_id: id, data, content_type: 'image/jpeg', caption: null });
        } catch (e) {
          if (!queue.isNetworkError(e)) throw e;
          const key = `${id}-${Date.now()}-${kept}`;
          await queue.putPhoto(key, queue.base64ToBlob(data));
          queue.enqueue({ kind: 'photo', job: jobNo, date: f.date, payload: { card_id: id, key, caption: null } });
          kept += 1;
        }
      }
      if (kept) f.notify('Saved on this iPad — will send when online');
      await load();
    } catch (e) { setErr(e.message || String(e)); }
    setBusy(false);
  }

  async function removeSelected() {
    const list = shown.filter((p) => picked.has(p.id) && mine(p));
    if (!list.length || !window.confirm(`Delete ${list.length} photo${list.length === 1 ? '' : 's'}?`)) return;
    try { for (const p of list) await photoCall('DELETE', `?id=${p.id}`); } catch (e) { setErr(e.message); }
    setPicked(new Set()); setSelecting(false); await load();
  }

  const actions = [
    { key: 'more', node: (
      <FieldMenu trigger={<Icon name="more" size={20} />} ariaLabel="Photo options" buttonClass="fa-action" items={[
        { key: 'select', label: selecting ? 'Done selecting' : 'Select', icon: 'check', onClick: () => { setSelecting(!selecting); setPicked(new Set()); } },
        { key: 'delete', label: 'Delete selected', icon: 'trash', danger: true, disabled: !picked.size, onClick: removeSelected },
      ]} />
    ) },
    { key: 'filter', icon: 'funnel', ariaLabel: 'Filter photos', onClick: () => setFilterOpen(true) },
    { key: 'send', icon: 'plane', ariaLabel: waiting ? `Send ${waiting} waiting photos` : 'Send', disabled: !waiting, onClick: () => f.flush() },
  ];

  return (
    <div className="fa-page fa-photos">
      <FieldPageHeader back={{ label: '', to: '/field' }} title="Photos" actions={actions} />
      <ErrorNote error={err} />
      <div className="fa-body">
        {photos === null ? <p className="fa-muted">Loading…</p> : shown.length === 0 ? <p className="fa-empty">No Photos</p> : (
          <ul className="fa-photo-grid" aria-label="Photos">
            {shown.map((p, i) => (
              <li key={p.id}>
                <button
                  type="button" className={`fa-thumb${picked.has(p.id) ? ' picked' : ''}`} aria-label={p.caption || `Photo ${i + 1}`} aria-pressed={selecting ? picked.has(p.id) : undefined}
                  onClick={() => (selecting ? setPicked((s) => { const n = new Set(s); n.has(p.id) ? n.delete(p.id) : n.add(p.id); return n; }) : setViewing(i))}
                >
                  {p.url ? <img src={p.url} alt="" loading="lazy" /> : <Icon name="photo" size={32} />}
                  {selecting && picked.has(p.id) && <span className="fa-thumb-check"><Icon name="check" size={16} /></span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <label className={`fa-fab${busy ? ' busy' : ''}`} aria-label="Add photos">
        <Icon name="plus" size={26} />
        <input type="file" accept="image/*" capture="environment" multiple hidden disabled={busy} data-testid="photo-input"
          onChange={(e) => { const files = [...e.target.files]; e.target.value = ''; upload(files); }} />
      </label>
      {filterOpen && (
        <FieldSheet title="Filter" onClose={() => setFilterOpen(false)}>
          <div className="fa-group">
            <div className="fa-group-col"><span>Date</span><Segmented label="Date" options={PHOTO_RANGES} value={range} onChange={setRange} /></div>
            {isOffice && <div className="fa-group-col"><span>Foreman</span><Segmented label="Foreman" options={[['me', 'Me'], ['all', 'All on job']]} value={who} onChange={setWho} /></div>}
          </div>
        </FieldSheet>
      )}
      {viewing !== null && shown[viewing] && (
        <PhotoViewer photos={shown} index={viewing} onIndex={setViewing} onClose={() => setViewing(null)} canDelete={mine}
          onDelete={async (p) => { if (!window.confirm('Delete this photo?')) return; try { await photoCall('DELETE', `?id=${p.id}`); setViewing(null); await load(); } catch (e) { setErr(e.message); } }} />
      )}
    </div>
  );
}

/*
 * Full-screen photo viewer: swipe or arrows for the next one, ✕ or Escape to close, Delete for
 * your own. Captions are set when the photo is added (editing one later needs the photo service
 * to accept changes, which it does not yet).
 */
export function PhotoViewer({ photos, index, onIndex, onClose, onDelete, canDelete = () => false }) {
  const p = photos[index];
  const x0 = useRef(null);
  useEffect(() => {
    const key = (e) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight' && index < photos.length - 1) onIndex(index + 1);
      if (e.key === 'ArrowLeft' && index > 0) onIndex(index - 1);
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [index, photos.length, onClose, onIndex]);
  return (
    <div className="fa-viewer" role="dialog" aria-modal="true" aria-label="Photo"
      onTouchStart={(e) => { x0.current = e.touches[0].clientX; }}
      onTouchEnd={(e) => {
        if (x0.current == null) return;
        const dx = e.changedTouches[0].clientX - x0.current; x0.current = null;
        if (dx < -50 && index < photos.length - 1) onIndex(index + 1);
        if (dx > 50 && index > 0) onIndex(index - 1);
      }}>
      <div className="fa-viewer-bar">
        <button type="button" className="fa-icon-btn" aria-label="Close" onClick={onClose}>✕</button>
        <span>{index + 1} of {photos.length}</span>
        {canDelete(p) ? <button type="button" className="fa-action danger" onClick={() => onDelete(p)}><Icon name="trash" size={18} />Delete</button> : <span />}
      </div>
      <div className="fa-viewer-img">
        <button type="button" className="fa-icon-btn" aria-label="Previous photo" disabled={index === 0} onClick={() => onIndex(index - 1)}><Icon name="left" size={28} /></button>
        {p.url ? <img src={p.url} alt={p.caption || 'Job photo'} /> : <Icon name="photo" size={64} />}
        <button type="button" className="fa-icon-btn" aria-label="Next photo" disabled={index >= photos.length - 1} onClick={() => onIndex(index + 1)}><Icon name="right" size={28} /></button>
      </div>
      <div className="fa-viewer-caption">{p.caption || 'No caption'}<small> {p.work_date || ''} {niceTime(p.created_at)}</small></div>
    </div>
  );
}

