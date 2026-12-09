import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { db, must, rpc, friendly } from '../lib/supabase.js';
import { useSession } from '../lib/session.jsx';
import { today, niceDate, addDays } from '../lib/dates.js';
import { JobPicker, ErrorNote, Status } from '../components/ui.jsx';
import { loadForemen, whereForeman } from '../lib/foremen.js';

export default function NewCard() {
  const { profile, isOffice } = useSession();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [job, setJob] = useState(null);
  const [date, setDate] = useState(params.get('date') || today());
  const [shift, setShift] = useState(1);
  // '' = me; otherwise a foreman_key from the crew schedule
  const [foreman, setForeman] = useState(params.get('foreman') || '');
  const [foremen, setForemen] = useState([]);
  const [recent, setRecent] = useState([]);
  const [copyFrom, setCopyFrom] = useState('');
  const [planned, setPlanned] = useState([]);
  const [withHours, setWithHours] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    const j = params.get('job');
    if (j) db.from('v_jobs').select('job_number,job_name').eq('job_number', j).maybeSingle().then(({ data }) => data && setJob(data));
    if (isOffice) loadForemen().then(setForemen, (e) => setErr(friendly(e)));
  }, []);

  const picked = foremen.find((f) => f.foreman_key === foreman) || null;
  const owner = picked
    ? { email: picked.email || null, name: picked.foreman_name }
    : { email: profile.email, name: profile.display_name };

  useEffect(() => {
    let q = db.from('time_card').select('id,job_number,job_name,work_date,shift,status');
    q = picked ? whereForeman(q, picked) : q.eq('foreman_email', profile.email);
    q.lt('work_date', addDays(date, 1)).gte('work_date', addDays(date, -60))
      .order('work_date', { ascending: false }).limit(15)
      .then(({ data }) => {
        setRecent(data || []);
        setCopyFrom((data || [])[0]?.id || '');
      });
  }, [foreman, date, foremen.length]);

  // what the crew schedule has this foreman on for the chosen date, with MMR job numbers when known
  const schedKey = picked ? picked.foreman_key : profile.display_name.trim().toUpperCase();
  useEffect(() => {
    db.from('v_crew_schedule_jobs').select('crew_job_text,job_number,job_name,match_state,line_no,ord')
      .eq('work_date', date).eq('foreman_key', schedKey).order('line_no').order('ord')
      .then(({ data }) => {
        setPlanned(data || []);
        const known = (data || []).filter((p) => p.job_number);
        if (!params.get('job') && known.length === 1) setJob({ job_number: known[0].job_number, job_name: known[0].job_name });
      });
  }, [schedKey, date]);

  async function create(mode) {
    setErr('');
    if (mode === 'blank' && !job) { setErr('Pick a job.'); return; }
    setBusy(true);
    try {
      let id;
      if (mode === 'copy') {
        if (!copyFrom) throw new Error('Pick a card to copy.');
        id = await rpc('copy_card', {
          p_source: copyFrom, p_work_date: date, p_job_number: job?.job_number || null,
          p_shift: Number(shift), p_include_hours: withHours,
        });
      } else {
        const card = must(await db.from('time_card').insert({
          job_number: job.job_number, job_name: job.job_name, work_date: date, shift: Number(shift),
          foreman_email: owner.email, foreman_name: owner.name,
        }).select('id').single());
        id = card.id;
        // put the foreman on their own crew if they are linked to an employee
        if (!picked && profile.employee_id) {
          const { data: emp } = await db.from('employee').select('id,pay_class_id').eq('id', profile.employee_id).maybeSingle();
          if (emp) await db.from('card_employee').insert({ card_id: id, employee_id: emp.id, pay_class_id: emp.pay_class_id });
        }
      }
      nav(`/card/${id}`, { replace: true });
    } catch (e) {
      setErr(friendly(e));
      setBusy(false);
    }
  }

  const copyFirst = params.get('mode') === 'copy';
  const blank = (
      <section className="panel stack" key="blank">
        <label>Job<JobPicker value={job} onChange={setJob} autoFocus={!job} /></label>
        <div className="grid2">
          <label>Work date<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <label>Shift
            <select value={shift} onChange={(e) => setShift(e.target.value)}>
              <option value={1}>Shift 1</option><option value={2}>Shift 2</option><option value={3}>Shift 3</option>
            </select>
          </label>
        </div>
        {isOffice && (
          <label>Foreman
            <select value={foreman} onChange={(e) => setForeman(e.target.value)}>
              <option value="">Me ({profile.display_name})</option>
              {foremen.map((f) => <option key={f.foreman_key} value={f.foreman_key}>{f.foreman_name}{f.superintendent_code ? ` (${f.superintendent_code})` : ''}{f.email ? '' : ' · no login'}</option>)}
            </select>
          </label>
        )}
        {planned.length > 0 && (
          <div className="stack tight">
            <span className="small muted">On the crew schedule for {niceDate(date)}:</span>
            <div className="actions">
              {planned.map((p, i) => p.job_number ? (
                <button key={i} type="button" className={`btn small ${job?.job_number === p.job_number ? 'primary' : ''}`}
                  onClick={() => setJob({ job_number: p.job_number, job_name: p.job_name })}>
                  {p.job_number} · {p.job_name || p.crew_job_text}
                </button>
              ) : (
                <span key={i} className="tag" title={p.match_state === 'not_a_job' ? '' : 'No job number matched yet'}>{p.crew_job_text}</span>
              ))}
            </div>
          </div>
        )}
        {picked && (
          <p className="small muted">
            {planned.length === 0 && `${picked.foreman_name} is not on the crew schedule for ${niceDate(date)}. `}
            {!picked.email && 'This foreman has no login yet, so the office keeps the card.'}
          </p>
        )}
        <button className="btn primary block" disabled={busy} onClick={() => create('blank')}>Start a blank card</button>
      </section>
  );
  const copy = (
      <section className="panel stack" key="copy">
        <h2>{copyFirst ? 'Copy a previous card' : 'Or copy a previous card'}</h2>
        <p className="muted small">Brings over the crew, equipment and cost codes. The job above is used if you picked one; otherwise the copied card’s job.</p>
        {recent.length === 0 ? <p className="muted">No recent cards to copy.</p> : (
          <ul className="list pick">
            {recent.map((c) => (
              <li key={c.id}>
                <label className="radio-row">
                  <input type="radio" name="copy" checked={copyFrom === c.id} onChange={() => setCopyFrom(c.id)} />
                  <span><b>{niceDate(c.work_date)}</b> · {c.job_number} {c.job_name}{c.shift > 1 ? ` · shift ${c.shift}` : ''}</span>
                  <Status value={c.status} />
                </label>
              </li>
            ))}
          </ul>
        )}
        <label className="check"><input type="checkbox" checked={withHours} onChange={(e) => setWithHours(e.target.checked)} /> Copy hours too</label>
        <button className={`btn block ${copyFirst ? 'primary' : ''}`} disabled={busy || !copyFrom} onClick={() => create('copy')}>Copy to {niceDate(date)}</button>
      </section>
  );

  return (
    <div className="page narrow tc-new">
      <h1>{copyFirst ? 'Copy a Time Card to Today' : 'Create a New Time Card'}</h1>
      {copyFirst && <p className="muted small">Pick the card to copy and the job, date and shift for the new one.</p>}
      {copyFirst ? [copy, blank] : [blank, copy]}
      <ErrorNote error={err} />
    </div>
  );
}
