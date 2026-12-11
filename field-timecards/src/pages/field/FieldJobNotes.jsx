import { db, must } from '../../lib/supabase.js';
import { useLoad } from '../../components/ui.jsx';
import FieldPageHeader from '../../components/field/FieldPageHeader.jsx';
import { useField } from '../../components/field/context.js';
import { JobNotesBanner } from '../JobSetup.jsx';
import { NoJob } from './FieldCommon.jsx';

// The job's notes from Job Setup, read-only: today's banners first, then every active note.
export default function FieldJobNotes() {
  const f = useField();
  const job = f.job?.job_number;
  const list = useLoad(async () => (job ? must(await db.from('job_note').select('id,title,body,severity,active').eq('job_number', job).eq('active', true)) : []), [job, f.refreshKey]);
  if (!job) return <NoJob title="Job Notes" />;
  const notes = list.data || [];
  return (
    <div className="fa-page">
      <FieldPageHeader title={`Job Notes (${job})`} actions={[{ key: 'refresh', label: 'Refresh', icon: 'refresh', onClick: () => f.openRefresh() }]} />
      <div className="fa-body">
        <JobNotesBanner job={job} date={f.date} />
        {list.error ? <p className="fa-muted">Job notes are not available.</p> : list.loading ? <p className="fa-muted">Loading…</p> : notes.length === 0 ? <p className="fa-empty">No job notes</p> : (
          <ul className="fa-list fa-notes">
            {notes.map((n) => <li key={n.id} className="fa-row fa-note"><b>{n.title}</b>{n.body && <span className="fa-muted">{n.body}</span>}</li>)}
          </ul>
        )}
      </div>
    </div>
  );
}
