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

  // what the crew schedule has this foreman on for the chosen date
  useEffect(() => {
    if (!picked) { setPlanned([]); return; }
    db.from('v_crew_schedule').select('job_name,line_no').eq('work_date', date).eq('foreman_key', picked.foreman_key).order('line_no')
      .then(({ data }) => setPlanned(data || []));
  }, [foreman, date, foremen.length]);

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

  return (
    <div className="page narrow">
      <h1>New time card</h1>
      <section className="panel stack">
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
        {picked && (
          <p className="small muted">
            {planned.length ? <>Scheduled {niceDate(date)}: <b>{planned.map((p) => p.job_name).join(' / ')}</b></> : `Not on the crew schedule for ${niceDate(date)}.`}
            {!picked.email && ' This foreman has no login yet, so the office keeps the card.'}
          </p>
        )}
        <button className="btn primary block" disabled={busy} onClick={() => create('blank')}>Start a blank card</button>
      </section>

      <section className="panel stack">
        <h2>Or copy a previous card</h2>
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
        <button className="btn block" disabled={busy || !copyFrom} onClick={() => create('copy')}>Copy to {niceDate(date)}</button>
      </section>
      <ErrorNote error={err} />
    </div>
  );
}
