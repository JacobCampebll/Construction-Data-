import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Icon from '../../components/hj/Icon.jsx';
import { JobPicker, Modal, ErrorNote } from '../../components/ui.jsx';
import { db } from '../../lib/supabase.js';
import { today, niceDate } from '../../lib/dates.js';
import { copyRowLabel } from '../../lib/timecards.js';
import { useCreateCard, useRecentCards, usePlanned } from './useCreateCard.js';
import { foremanLabel } from './filters.jsx';

/*
 * Time Cards landing, as in HeavyJob: a thin gray title strip, then two white cards.
 * Start from Scratch / Copy Previous open their form inside the card (no page change);
 * the other card shrinks to a compact tile that still switches modes.
 * initialMode: 'scratch' | 'copy' for /new and /new?mode=copy.
 */
export default function Landing({ initialMode = null, children }) {
  const [mode, setMode] = useState(initialMode);
  useEffect(() => { setMode(initialMode); }, [initialMode]);
  const cls = (m) => `tc-create-card ${mode === m ? 'is-active' : mode ? 'is-compact' : ''}`;
  return (
    <div className="tc-landing">
      <div className="tc-landing-title">How do you want to create your time card?</div>
      <div className="tc-landing-cards">
        <section className={cls('scratch')} aria-label="Create a New Time Card">
          {mode === 'scratch' ? <ScratchForm /> : (
            <Tile title="Create a New Time Card" icon="editdoc" button="Start from Scratch" onClick={() => setMode('scratch')} />
          )}
        </section>
        <section className={cls('copy')} aria-label="Copy a Time Card to Today">
          {mode === 'copy' ? <CopyForm /> : (
            <Tile title="Copy a Time Card to Today" icon="copy" button="Copy Previous" onClick={() => setMode('copy')} />
          )}
        </section>
      </div>
      {children}
    </div>
  );
}

function Tile({ title, icon, button, onClick }) {
  return (
    <>
      <h3>{title}</h3>
      <span className="tc-create-icon" aria-hidden="true"><Icon name={icon} size={48} /></span>
      <button type="button" className="btn hj-btn outline tc-create-btn" onClick={onClick}>{button}</button>
    </>
  );
}

function FormHead({ icon, title }) {
  return (
    <div className="tc-create-head">
      <span className="tc-create-icon small" aria-hidden="true"><Icon name={icon} size={18} /></span>
      <h3>{title}</h3>
    </div>
  );
}

// Foreman: plain text for a foreman (always themselves); a select for the office.
function ForemanField({ c }) {
  return (
    <div className="tc-create-field">
      <span className="tc-create-label" id="tc-foreman-label">Foreman</span>
      {c.isOffice ? (
        <select aria-labelledby="tc-foreman-label" value={c.foreman} onChange={(e) => c.setForeman(e.target.value)}>
          <option value="">{c.meLabel}</option>
          {c.foremen.map((f) => <option key={f.foreman_key} value={f.foreman_key}>{foremanLabel(f)}{f.email ? '' : ' · no login'}</option>)}
        </select>
      ) : <span className="tc-create-value">{c.meLabel}</span>}
    </div>
  );
}

function ScratchForm() {
  const [params] = useSearchParams();
  const c = useCreateCard(params);
  const [date, setDate] = useState(params.get('date') || today());
  const [job, setJob] = useState(null);
  const [picking, setPicking] = useState(false);
  const planned = usePlanned(c.schedKey, date);

  // ?job= deep link, else the one job the crew schedule has this foreman on.
  useEffect(() => {
    const j = params.get('job');
    if (j) db.from('v_jobs').select('job_number,job_name').eq('job_number', j).maybeSingle().then(({ data }) => data && setJob(data), () => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const known = planned.filter((p) => p.job_number);
    if (!params.get('job') && !job && known.length === 1) setJob({ job_number: known[0].job_number, job_name: known[0].job_name });
  }, [planned]); // eslint-disable-line react-hooks/exhaustive-deps

  const scheduled = planned.filter((p) => p.job_number);
  return (
    <div className="tc-create-form">
      <FormHead icon="editdoc" title="Create a New Time Card" />
      <label className="tc-create-field">
        <span className="tc-create-label">Date</span>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value || today())} />
      </label>
      <div className="tc-create-field">
        <span className="tc-create-label">Job (You can add more jobs later)</span>
        {job && <span className="tc-create-value">{job.job_number}: {job.job_name}</span>}
        <button type="button" className="hj-link-btn tc-create-link" onClick={() => setPicking(true)}>Click to select</button>
        {scheduled.length > 0 && (
          <div className="tc-create-sched">
            <span className="small muted">On the crew schedule for {niceDate(date)}:</span>
            {scheduled.map((p, i) => (
              <button key={i} type="button" className={`hj-link-btn tc-create-link small ${job?.job_number === p.job_number ? 'on' : ''}`}
                onClick={() => setJob({ job_number: p.job_number, job_name: p.job_name })}>
                {p.job_number}: {p.job_name || p.crew_job_text}
              </button>
            ))}
          </div>
        )}
      </div>
      <ForemanField c={c} />
      {c.picked && !c.picked.email && <p className="small muted">This foreman has no login yet, so the office keeps the card.</p>}
      <ErrorNote error={c.err} />
      <button type="button" className="btn hj-btn outline tc-create-btn" disabled={!job || c.busy} onClick={() => c.create({ job, date })}>Create New</button>
      {picking && (
        <Modal title="Select a job" onClose={() => setPicking(false)}>
          <JobPicker value={job} autoFocus onChange={(j) => { if (j) { setJob(j); setPicking(false); } }} />
        </Modal>
      )}
    </div>
  );
}

function CopyForm() {
  const [params] = useSearchParams();
  const c = useCreateCard(params);
  const recent = useRecentCards(c.picked, c.profile.email, !c.foreman || Boolean(c.picked));
  const [source, setSource] = useState('');
  const [withHours, setWithHours] = useState(false);
  useEffect(() => { setSource(''); }, [c.foreman]);
  return (
    <div className="tc-create-form">
      <FormHead icon="copy" title="Copy a Time Card to Today" />
      <div className="tc-copy-box">
        <ForemanField c={c} />
        {recent === null ? <p className="small muted">Loading…</p> : recent.length === 0 ? <p className="small muted">No cards in the last 60 days.</p> : (
          <div className="tc-copy-list" role="radiogroup" aria-label="Card to copy">
            {recent.map((r) => (
              <label key={r.id} className={`tc-copy-row ${source === r.id ? 'on' : ''}`}>
                <input type="radio" name="tc-copy" checked={source === r.id} onChange={() => setSource(r.id)} />
                <span>{copyRowLabel(r)}{r.shift > 1 ? ` · Shift ${r.shift}` : ''}</span>
              </label>
            ))}
          </div>
        )}
        <label className="hj-radio tc-copy-hours"><input type="checkbox" checked={withHours} onChange={(e) => setWithHours(e.target.checked)} />Copy hours too</label>
      </div>
      <ErrorNote error={c.err} />
      <button type="button" className="btn hj-btn outline tc-create-btn" disabled={!source || c.busy} onClick={() => c.copy({ source, withHours })}>Copy</button>
    </div>
  );
}
