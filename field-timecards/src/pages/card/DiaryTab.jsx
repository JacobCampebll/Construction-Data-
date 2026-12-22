import { useEffect, useRef, useState } from 'react';
import { db, must, friendly } from '../../lib/supabase.js';
import { niceTime } from '../../lib/dates.js';
import { insertIntoDiary } from '../../lib/noteTemplates.js';
import NoteTemplates from '../../components/NoteTemplates.jsx';

// Photos go through a Netlify Function so the storage bucket stays private and
// the app needs no policies on Supabase Storage.
export async function photoCall(method, query, body) {
  const { data } = await db.auth.getSession();
  const res = await fetch(`/.netlify/functions/photos${query || ''}`, {
    method,
    headers: { Authorization: `Bearer ${data.session?.access_token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `Photo service error ${res.status}`);
  return json;
}

// Shrink phone photos before upload: long side 1600 px, JPEG.
export async function shrinkImage(file) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.82));
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
}

export default function DiaryTab({ full, editable, setErr }) {
  const { card } = full;
  const box = useRef(null);
  const [photos, setPhotos] = useState(null);
  const [busy, setBusy] = useState(false);
  const [caption, setCaption] = useState('');
  const [photoErr, setPhotoErr] = useState('');

  const load = () => photoCall('GET', `?card_id=${card.id}`).then((r) => setPhotos(r.photos || []), (e) => { setPhotos([]); setPhotoErr(e.message); });
  useEffect(() => { load(); }, [card.id]);

  async function saveDiary(v) {
    const text = v.trim() || null;
    if (text === (card.diary ?? null)) return;
    try { must(await db.from('time_card').update({ diary: text }).eq('id', card.id)); card.diary = text; setErr(''); }
    catch (e) { setErr(friendly(e)); }
  }

  async function upload(files) {
    setBusy(true); setPhotoErr('');
    try {
      for (const f of files) {
        const data = await shrinkImage(f);
        await photoCall('POST', '', { card_id: card.id, data, content_type: 'image/jpeg', caption: caption.trim() || null });
      }
      setCaption('');
      await load();
    } catch (e) { setPhotoErr(e.message); }
    setBusy(false);
  }

  async function remove(p) {
    if (!confirm('Delete this photo?')) return;
    try { await photoCall('DELETE', `?id=${p.id}`); await load(); } catch (e) { setPhotoErr(e.message); }
  }

  return (
    <section className="panel stack">
      {editable && <NoteTemplates label="Diary note templates" inputRef={box} insert={insertIntoDiary} onInsert={(t) => { box.current.value = t; }} />}
      {editable ? (
        <label>Daily diary
          <textarea ref={box} rows={8} defaultValue={card.diary ?? ''} placeholder="Weather, delays, visitors, what got done, anything the office should know."
            onBlur={(e) => saveDiary(e.target.value)} />
        </label>
      ) : (
        <p className="tc-diary-text">{String(card.diary ?? '').trim() || 'No diary notes.'}</p>
      )}

      <h2>Photos</h2>
      {editable && (
        <div className="photo-add">
          <input placeholder="Caption (optional)" value={caption} onChange={(e) => setCaption(e.target.value)} />
          <label className={`btn ${busy ? 'disabled' : 'primary'}`}>
            {busy ? 'Uploading…' : 'Add photos'}
            <input type="file" accept="image/*" multiple hidden disabled={busy} onChange={(e) => { upload([...e.target.files]); e.target.value = ''; }} />
          </label>
        </div>
      )}
      {photoErr && <p className="error">{photoErr}</p>}
      {photos === null ? <p className="muted">Loading photos…</p> : photos.length === 0 ? <p className="muted">No photos.</p> : (
        <div className="photos">
          {photos.map((p) => (
            <figure key={p.id}>
              <a href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt={p.caption || 'Job photo'} loading="lazy" /></a>
              <figcaption>{p.caption}<small className="muted"> {niceTime(p.created_at)}</small>
                {editable && <button className="x" onClick={() => remove(p)} title="Delete photo">×</button>}
              </figcaption>
            </figure>
          ))}
        </div>
      )}
    </section>
  );
}
