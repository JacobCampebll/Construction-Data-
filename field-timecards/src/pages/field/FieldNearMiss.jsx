import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { db, must, friendly } from '../../lib/supabase.js';
import { today as todayFn } from '../../lib/dates.js';
import { validateIncident } from '../../lib/safety.js';
import { NEAR_MISS_OPTIONS, NEAR_MISS_FIELDS, MAX_PHOTOS, nearMissRow, validateNearMiss, upperName } from '../../lib/fieldSafety.js';
import * as queue from '../../lib/fieldQueue.js';
import { ErrorNote } from '../../components/ui.jsx';
import Icon from '../../components/hj/Icon.jsx';
import DateBadge from '../../components/field/DateBadge.jsx';
import { useField } from '../../components/field/context.js';
import FieldPageHeader from '../../components/field/FieldPageHeader.jsx';
import PickSheet, { Selector } from '../../components/field/PickSheet.jsx';
import EmployeePickerModal from '../../components/field/EmployeePickerModal.jsx';
import SelectJobModal from '../../components/hj/SelectJobModal.jsx';
import { jobLine } from './FieldMeetings.jsx';
import { soft, uploadFieldFile, toLocalInput, newId } from './safetyCommon.js';

const START = () => ({
  occurred_at: '', description: '', location: '', employees: [], type: '', severity: '', probability: '', exposure: '',
  unsafe_act: '', unsafe_condition: '', equipment: '', action_taken: '', corrective_action: '',
});
const timeText = (v) => (v ? new Date(v).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');

/*
 * Near Miss (HeavyJob): when, what, where, who, up to 15 photos, the seven category selectors in
 * three groups, and the corrective action. Send writes one safety_incident of type near_miss;
 * the categories go in its details (FB-NEARMISS). Offline, the report waits on this iPad.
 */
export default function FieldNearMiss() {
  const f = useField();
  const nav = useNavigate();
  const [v, setV] = useState(START);
  const [photos, setPhotos] = useState([]);
  const [pick, setPick] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [equipment, setEquipment] = useState([]);
  const [job, setJob] = useState(f.job);
  const set = (patch) => setV((x) => ({ ...x, ...patch }));
  useEffect(() => {
    let live = true;
    soft(db.from('equipment').select('equipment_no,description').order('equipment_no').limit(2000))
      .then((r) => live && setEquipment(r.map((e) => `${e.equipment_no}${e.description ? ` ${e.description}` : ''}`)));
    return () => { live = false; };
  }, []);

  const addPhotos = (files) => {
    const room = MAX_PHOTOS - photos.length;
    if (files.length > room) f.notify(`Up to ${MAX_PHOTOS} photos`);
    setPhotos((p) => [...p, ...files.slice(0, Math.max(0, room))]);
  };

  async function send() {
    const errs = [...validateNearMiss(v), ...validateIncident({ ...v, incident_type: 'near_miss' })].filter((e, i, a) => a.indexOf(e) === i);
    if (errs.length) { setErr(errs.join(' ')); return; }
    setBusy(true); setErr('');
    const folder = `incidents/${newId()}`;
    const paths = [];
    let lost = 0;
    for (const p of photos) {
      try { paths.push(await uploadFieldFile(folder, p)); } catch { lost += 1; }
    }
    const row = nearMissRow(v, { job: job?.job_number, photoPaths: paths });
    try {
      must(await db.from('safety_incident').insert(row));
      f.notify(lost ? `Near miss sent. ${lost} photo${lost === 1 ? '' : 's'} could not be stored.` : 'Near miss sent');
      nav('/field');
    } catch (e) {
      if (queue.isNetworkError(e)) {
        queue.enqueue({ kind: 'near_miss', job: job?.job_number || '', date: todayFn(), payload: { row } });
        f.notify('Saved on this iPad — will send when online');
        nav('/field');
      } else setErr(friendly(e));
    }
    setBusy(false);
  }

  const optionsOf = (key) => (key === 'equipment' ? [...equipment, 'None'] : NEAR_MISS_OPTIONS[key]);
  const promptOf = (key) => NEAR_MISS_FIELDS.flat().find((x) => x.key === key)?.prompt || 'Action Taken';
  return (
    <div className="fa-page fa-nearmiss">
      <FieldPageHeader title="Near Miss" actions={[
        { key: 'refresh', label: 'Refresh', icon: 'refresh', onClick: () => f.openRefresh() },
        { key: 'send', label: 'Send', icon: 'plane', disabled: busy, onClick: send },
      ]} />
      <div className="fa-body fa-form-body">
        <div className="fa-report-top">
          <DateBadge date={f.date || todayFn()} today={todayFn()} onClick={() => document.getElementById('fa-when')?.focus()} />
          <div className="fa-stack">
            <Selector label="Job" prompt="Select Job" value={job ? jobLine(job.job_number, { job }) : ''} onClick={() => setPick('job')} />
            <label className="fa-selector fa-time-pick">
              <span className="sr-only">When did it happen?</span>
              {v.occurred_at ? timeText(v.occurred_at) : 'When did it happen?*'}
              <input id="fa-when" type="datetime-local" aria-label="When did it happen?" value={v.occurred_at} max={toLocalInput()} onChange={(e) => set({ occurred_at: e.target.value })} />
            </label>
          </div>
        </div>
        <ErrorNote error={err} />
        <div className="fa-group">
          <label className="fa-group-col"><span>Description*</span><textarea rows={3} aria-label="Description" value={v.description} onChange={(e) => set({ description: e.target.value })} /></label>
          <label className="fa-group-col"><span>Location*</span><input aria-label="Location" value={v.location} onChange={(e) => set({ location: e.target.value })} placeholder="Where on the job site?" /></label>
          <div className="fa-group-row">
            <span>Employees (Optional){v.employees.length ? `: ${v.employees.map(upperName).join(', ')}` : ''}</span>
            <button type="button" className="fa-link" onClick={() => setPick('employees')}>Add</button>
          </div>
          <div className="fa-group-row">
            <span data-testid="photo-count">Photos: {photos.length}/{MAX_PHOTOS}</span>
            <label className={`fa-link fa-file-btn${photos.length >= MAX_PHOTOS ? ' off' : ''}`}>Add
              <input type="file" accept="image/*" capture="environment" multiple hidden aria-label="Add photos" disabled={photos.length >= MAX_PHOTOS}
                onChange={(e) => { const l = [...e.target.files]; e.target.value = ''; addPhotos(l); }} />
            </label>
          </div>
        </div>
        <h2 className="fa-section-label">Categories & Specifications</h2>
        <div className="fa-cat-card">
          {NEAR_MISS_FIELDS.map((group, i) => (
            <div key={i} className="fa-cat-group">
              {group.map((x) => (
                <div key={x.key} className="fa-cat-field">
                  <span className="fa-field-label">{x.label}</span>
                  <Selector label={x.label} prompt={x.prompt} value={v[x.key]} onClick={() => setPick(x.key)} />
                </div>
              ))}
            </div>
          ))}
        </div>
        <h2 className="fa-section-label">Corrective Action</h2>
        <div className="fa-group fa-pad-group">
          <Selector label="Action Taken" prompt="Action Taken" value={v.action_taken} onClick={() => setPick('action_taken')} />
          <textarea rows={3} aria-label="Corrective Action" value={v.corrective_action} onChange={(e) => set({ corrective_action: e.target.value })} />
        </div>
      </div>
      {pick === 'job' && <SelectJobModal only={f.myJobs?.length ? f.myJobs : null} onPick={(j) => { setJob(j); setPick(null); }} onClose={() => setPick(null)} />}
      {pick === 'employees' && <EmployeePickerModal initial={v.employees} onDone={(list) => { set({ employees: list }); setPick(null); }} onClose={() => setPick(null)} />}
      {pick && !['job', 'employees'].includes(pick) && (
        <PickSheet title={promptOf(pick)} options={optionsOf(pick)} value={v[pick]} onPick={(x) => set({ [pick]: x })} onClose={() => setPick(null)} />
      )}
    </div>
  );
}
