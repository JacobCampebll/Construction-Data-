import { useRef, useState } from 'react';
import { Modal, ErrorNote, JobPicker } from '../../components/ui.jsx';
import Icon from '../../components/hj/Icon.jsx';
import { usDate, BASE_DATE } from './rateSetData.js';

export const today = () => new Date().toISOString().slice(0, 10);

// HeavyJob folder tabs (A11) for a detail page's sections.
export function FolderTabs({ tabs, tab, onTab, label }) {
  return (
    <div className="hj-tabs folder" role="tablist" aria-label={label}>
      {tabs.map(([k, l, icon]) => (
        <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => onTab(k)}>
          {icon && <Icon name={icon} size={12} />}{l}
        </button>
      ))}
    </div>
  );
}

// A hidden file input behind a button: reads a CSV as text and hands it over.
export function useCsvPick(onText) {
  const ref = useRef();
  const input = (
    <input
      ref={ref} type="file" accept=".csv,text/csv" hidden aria-label="CSV file"
      onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onText(await f.text()); }}
    />
  );
  return { input, pick: () => ref.current?.click() };
}

/*
 * "+View/select jobs" (HeavyJob 31, 32): the jobs on this set with Remove, and a job picker
 * that collects several jobs, then Assign (with a start date when the set is dated).
 */
export function JobsModal({ title, assigned = [], withDate = true, onAssign, onRemove, onClose, readOnly = false }) {
  const [picked, setPicked] = useState([]);
  const [date, setDate] = useState(today());
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const add = (j) => { if (j && !picked.some((p) => p.job_number === j.job_number)) setPicked([...picked, j]); };
  async function assign() {
    setBusy(true); setErr('');
    try { await onAssign(picked.map((p) => p.job_number), date); setPicked([]); } catch (e) { setErr(String(e?.message || e)); }
    setBusy(false);
  }
  return (
    <Modal title={title} onClose={onClose}>
      <div className="stack">
        {!assigned.length ? <p className="muted small">No jobs use this set yet.</p> : (
          <ul className="hj-job-assign-list">
            {assigned.map((a) => (
              <li key={`${a.job_number}|${a.effective_from || ''}`}>
                <b>{a.job_number}</b>{a.job_name ? ` ${a.job_name}` : ''}
                {withDate && a.effective_from && <span className="small muted"> from {a.effective_from > BASE_DATE ? usDate(a.effective_from) : 'the start'}</span>}
                {!readOnly && onRemove && <button type="button" className="hj-link-btn danger-text" onClick={() => onRemove(a)}>Remove</button>}
              </li>
            ))}
          </ul>
        )}
        {!readOnly && onAssign && (
          <>
            <label>Add jobs <JobPicker value={null} onChange={add} placeholder="Job number or name" /></label>
            {picked.length > 0 && (
              <div className="hj-chip-row">
                {picked.map((p) => (
                  <button key={p.job_number} type="button" className="chip on" onClick={() => setPicked(picked.filter((x) => x !== p))} aria-label={`Remove ${p.job_number} from the list`}>
                    {p.job_number} ×
                  </button>
                ))}
              </div>
            )}
            {withDate && <label>Starting <input type="date" aria-label="Jobs start on" value={date} onChange={(e) => setDate(e.target.value)} /></label>}
          </>
        )}
        <ErrorNote error={err} />
        <div className="actions">
          {!readOnly && onAssign && <button type="button" className="btn primary" disabled={!picked.length || busy || (withDate && !date)} onClick={assign}>Assign {picked.length || ''} job{picked.length === 1 ? '' : 's'}</button>}
          <button type="button" className="btn" onClick={onClose}>Close</button>
        </div>
      </div>
    </Modal>
  );
}

// Add a rate set (D2, E2): Code and Description.
export function AddSetModal({ title, onSave, onClose }) {
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [err, setErr] = useState('');
  async function save(e) {
    e.preventDefault();
    if (!code.trim()) { setErr('Code is required.'); return; }
    const msg = await onSave({ name: code.trim(), description: description.trim() || null });
    if (msg) setErr(msg);
  }
  return (
    <Modal title={title} onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <label>Code *<input aria-label="Code" value={code} onChange={(e) => setCode(e.target.value)} autoFocus /></label>
        <label>Description<input aria-label="Description" value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        <ErrorNote error={err} />
        <div className="actions"><button className="btn primary">Save</button><button type="button" className="btn" onClick={onClose}>Cancel</button></div>
      </form>
    </Modal>
  );
}
