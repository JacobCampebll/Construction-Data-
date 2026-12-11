import { useState } from 'react';
import SelectJobModal from '../../components/hj/SelectJobModal.jsx';
import FieldPageHeader from '../../components/field/FieldPageHeader.jsx';
import { useField } from '../../components/field/context.js';

// A field page opened before any job is picked: ask for one.
export function NoJob({ title }) {
  const f = useField();
  const [open, setOpen] = useState(false);
  return (
    <div className="fa-page">
      <FieldPageHeader title={title} />
      <div className="fa-body fa-bridge">
        <p>Pick the job you are working on today.</p>
        <button type="button" className="fa-btn primary" onClick={() => setOpen(true)}>Select Job</button>
      </div>
      {open && <SelectJobModal only={f.myJobs?.length ? f.myJobs : null} onPick={(j) => { f.setJob(j); setOpen(false); }} onClose={() => setOpen(false)} />}
    </div>
  );
}
