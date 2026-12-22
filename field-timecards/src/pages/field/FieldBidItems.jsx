import { useState } from 'react';
import { useField } from '../../components/field/context.js';
import FieldPageHeader from '../../components/field/FieldPageHeader.jsx';
import KytcContract from '../kytc/KytcContract.jsx';

// KYTC bid items, addenda and proposal pages for the Field job. Read only.
export default function FieldBidItems() {
  const f = useField();
  const [tick, setTick] = useState(0);
  const jobNo = f.job?.job_number || null;
  return (
    <div className="fa-page fa-allen fa-kytc">
      <FieldPageHeader title="Bid Items & Specs" actions={[
        { key: 'refresh', label: 'Refresh', icon: 'refresh', onClick: () => { setTick((x) => x + 1); f.refresh(); } },
      ]} />
      <div className="fa-seg-row fa-req-filters">
        <span className="fa-req-context" data-testid="job-context">{jobNo ? `Job ${jobNo}` : 'No job picked'}</span>
      </div>
      <div className="fa-body">
        {!jobNo ? <p className="fa-empty">Pick a job on the Work Plan to see its KYTC bid items</p>
          : <KytcContract key={jobNo} job={jobNo} field reload={`${tick}|${f.refreshKey}`} />}
      </div>
    </div>
  );
}
