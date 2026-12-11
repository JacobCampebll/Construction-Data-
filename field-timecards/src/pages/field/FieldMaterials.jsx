import { useState } from 'react';
import { Link } from 'react-router-dom';
import { today as todayFn } from '../../lib/dates.js';
import { ErrorNote } from '../../components/ui.jsx';
import Icon from '../../components/hj/Icon.jsx';
import SelectJobModal from '../../components/hj/SelectJobModal.jsx';
import { useField } from '../../components/field/context.js';
import FieldPageHeader from '../../components/field/FieldPageHeader.jsx';
import FieldMenu from '../../components/field/FieldMenu.jsx';
import DateBadge from '../../components/field/DateBadge.jsx';
import DatePopover from '../../components/field/DatePopover.jsx';
import MaterialsTab, { PullTickets } from '../card/MaterialsTab.jsx';
import { useDayCard } from './useDayCard.js';
import { NoJob } from './FieldCommon.jsx';

/*
 * Material and Sub Entry (HeavyJob): Add Items, then the day's materials and subcontractors as
 * touch lists (the same lines and saves as the card's Materials section).
 */
export default function FieldMaterials() {
  const f = useField();
  const dc = useDayCard({ withFull: true });
  const [dialog, setDialog] = useState(null);
  const [err, setErr] = useState('');
  const t = todayFn();
  const jobNo = f.job?.job_number || '';
  if (!f.job) return <NoJob title="Material and Sub Entry" />;
  const full = dc.full && dc.card && dc.full.card.id === dc.card.id ? dc.full : null;
  const waiting = f.queue.filter((q) => (q.kind === 'material' || q.kind === 'sub') && q.job === jobNo).length;
  const actions = [
    { key: 'job', label: 'Select Job', onClick: () => setDialog('job') },
    { key: 'refresh', label: 'Refresh', icon: 'refresh', onClick: () => f.openRefresh() },
    { key: 'send', label: 'Send', icon: 'plane', disabled: !waiting, onClick: () => f.flush() },
    { key: 'more', node: <FieldMenu trigger={<Icon name="more" size={20} />} ariaLabel="More" buttonClass="fa-action" items={[
      { key: 'pull', label: 'Pull plant tickets', icon: 'download', disabled: !full || !dc.editable, onClick: () => setDialog('pull') },
    ]} /> },
  ];
  return (
    <div className="fa-page fa-materials">
      <FieldPageHeader title={`Material and Sub Entry (${jobNo})`} actions={actions} />
      <ErrorNote error={err || dc.err} />
      <div className="fa-body">
        <div className="fa-mat-top">
          <DateBadge date={f.date} today={t} onClick={() => setDialog('date')} />
          {(!dc.card || dc.editable) && (
            <Link to="/field/materials/add" className="fa-addtile"><Icon name="pluscircle" size={30} /><span>Add Items</span></Link>
          )}
          <p className="fa-muted fa-mat-caption">Received materials, subcontractors, and expenses for the job date</p>
        </div>
        {dc.cards === null ? <p className="fa-muted">Loading…</p> : !dc.card ? <p className="fa-empty">No materials or subcontractors yet</p>
          : full ? <MaterialsTab full={full} refs={dc.refs} editable={dc.editable} reload={dc.reload} setErr={setErr} variant="field" />
            : <p className="fa-muted">Loading…</p>}
      </div>
      {dialog === 'date' && <DatePopover date={f.date} today={t} onPick={f.setDate} onClose={() => setDialog(null)} />}
      {dialog === 'job' && <SelectJobModal value={jobNo} only={f.myJobs?.length ? f.myJobs : null} onPick={(j) => { f.setJob(j); setDialog(null); }} onClose={() => setDialog(null)} />}
      {dialog === 'pull' && full && <PullTickets full={full} onClose={() => setDialog(null)} onAdded={dc.reload} />}
    </div>
  );
}
