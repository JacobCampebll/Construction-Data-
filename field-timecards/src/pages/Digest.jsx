import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { db, must, friendly } from '../lib/supabase.js';
import { useSession } from '../lib/session.jsx';
import { today, addDays, niceDate } from '../lib/dates.js';
import { digestPdf, showPdf } from '../lib/pdf.js';
import { STATUS_TEXT } from '../lib/status.js';
import { feedDays, dayBadge, stepJob, feedByDay, appendDiary, peopleFor, jobsForPerson, PERSON_ROLES, entryMeta } from '../lib/digest.js';
import { Status, ErrorNote, PdfReady, JobPicker, Modal } from '../components/ui.jsx';
import Icon from '../components/hj/Icon.jsx';
import { n2, sum } from './reports/kit.jsx';
import { useForemen } from './reports/panel.jsx';
import { Spinner } from '../components/hj/Feedback.jsx';

const PAGE_DAYS = 7;
const iso = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null);

// Close a popover on an outside click.
function useOutside(open, close) {
  const ref = useRef();
  useEffect(() => {
    if (!open) return undefined;
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) close(); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open, close]);
  return ref;
}

// One selector in the gray band: icon, current value and a "Change …" link that opens a popover.
function Selector({ icon, value, change, children, label }) {
  const [open, setOpen] = useState(false);
  const ref = useOutside(open, () => setOpen(false));
  return (
    <div className="dg-sel" ref={ref}>
      <span className="dg-icon" aria-hidden="true"><Icon name={icon} size={15} /></span>
      <div>
        <b>{value}</b>
        <button type="button" className="dg-change" aria-expanded={open} aria-label={label} onClick={() => setOpen(!open)}>{change} ▾</button>
      </div>
      {open && <div className="dg-pop">{children(() => setOpen(false))}</div>}
    </div>
  );
}

// Everything that happened, day by day (newest first), for one job or all jobs.
export default function Digest() {
  const { isOffice } = useSession();
  const [params, setParams] = useSearchParams();
  const now = today();
  const start = iso(params.get('d')) || now;
  const jobNo = params.get('job') || '';
  const foreman = params.get('foreman') || '';
  // PM / Superintendent feed: role 'pm' or 'super' and the name, both from the job list.
  const role = PERSON_ROLES[params.get('role')] ? params.get('role') : '';
  const person = role ? params.get('person') || '' : '';
  const [days, setDays] = useState(PAGE_DAYS);
  const [jobName, setJobName] = useState('');
  const [data, setData] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [err, setErr] = useState('');
  const [pdf, setPdf] = useState(null);
  const [diary, setDiary] = useState(false);
  const [tick, setTick] = useState(0);
  const foremen = useForemen();
  const [jobList, setJobList] = useState(null);
  useEffect(() => {
    let live = true;
    db.from('v_jobs').select('job_number,job_name,pm,superintendent').limit(5000)
      .then(({ data: rows }) => { if (live) setJobList(rows || []); });
    return () => { live = false; };
  }, []);
  const personJobs = useMemo(() => (person ? jobsForPerson(jobList || [], role, person) : null), [jobList, role, person]);
  const personKey = personJobs ? personJobs.join(',') : '';

  const setQ = (patch) => {
    const next = { d: start, job: jobNo, foreman, role, person, ...patch };
    if (!next.role) next.person = '';
    setParams(Object.fromEntries(Object.entries(next).filter(([, v]) => v)));
  };
  useEffect(() => setDays(PAGE_DAYS), [start, jobNo, foreman, role, person]);

  const from = addDays(start, -(days - 1));
  useEffect(() => {
    let live = true;
    setErr('');
    if (person && !jobList) return () => { live = false; };
    const scoped = (t, cols = '*') => {
      let q = db.from(t).select(cols).gte('work_date', from).lte('work_date', start).limit(5000);
      if (jobNo) q = q.eq('job_number', jobNo);
      if (foreman) q = q.ilike('foreman_name', `%${foreman}%`);
      if (!jobNo && personJobs) q = q.in('job_number', personJobs.length ? personJobs : ['__none__']);
      return q;
    };
    let sched = db.from('v_schedule_status').select('*').eq('work_date', start);
    if (foreman) sched = sched.ilike('foreman_name', `%${foreman}%`);
    Promise.all([
      scoped('v_card_summary').order('work_date', { ascending: false }).order('job_number'),
      scoped('v_production').order('job_number').order('code'),
      scoped('v_material_detail').order('job_number'),
      scoped('v_sub_detail').order('job_number'),
      sched.order('foreman_name'),
    ]).then((rs) => {
      if (!live) return;
      const [cards, prod, mats, subs, sch] = rs.map(must);
      const onJobs = (r) => (jobNo ? (r.scheduled_job_numbers || []).includes(jobNo)
        : !personJobs || (r.scheduled_job_numbers || []).some((j) => personJobs.includes(j)));
      const missing = sch.filter((r) => r.card_count === 0 && onJobs(r));
      setData({ from, to: start, cards, prod, mats, subs, missing });
    }).catch((e) => live && setErr(friendly(e)));
    return () => { live = false; };
  }, [from, start, jobNo, foreman, personKey, Boolean(jobList), tick]); // eslint-disable-line react-hooks/exhaustive-deps

  // Jobs with cards in the 90 days before the start date, for Previous / Next Job.
  useEffect(() => {
    let live = true;
    db.from('v_card_summary').select('job_number,job_name').gte('work_date', addDays(start, -90)).lte('work_date', start).limit(5000)
      .then(({ data: rows }) => {
        if (!live) return;
        const m = new Map((rows || []).map((r) => [r.job_number, r.job_name]));
        setJobs([...m.entries()].map(([job_number, job_name]) => ({ job_number, job_name })).sort((a, b) => String(a.job_number).localeCompare(String(b.job_number), undefined, { numeric: true })));
      });
    return () => { live = false; };
  }, [start]);

  useEffect(() => {
    if (!jobNo) { setJobName(''); return; }
    const known = jobs.find((j) => j.job_number === jobNo);
    if (known) { setJobName(known.job_name || ''); return; }
    db.from('v_jobs').select('job_name').eq('job_number', jobNo).maybeSingle().then(({ data: j }) => setJobName(j?.job_name || ''));
  }, [jobNo, jobs]);

  const byDay = useMemo(() => feedByDay(data || {}), [data]);
  const list = jobs.map((j) => j.job_number).filter((j) => !personJobs || personJobs.includes(j));
  const prevJob = stepJob(list, jobNo, -1);
  const nextJob = stepJob(list, jobNo, 1);

  // The start day in the shape the PDF and email expect.
  const startDay = data ? { date: start, ...(byDay[start] || { cards: [], prod: [], mats: [], subs: [] }), missing: data.missing } : null;

  function mail() {
    const d = startDay;
    const who = person ? ` · ${PERSON_ROLES[role]} ${person}` : '';
    const lines = [`Daily digest for ${niceDate(start)}${jobNo ? ` · job ${jobNo}` : ''}${who}`, ''];
    lines.push(`${d.cards.length} card(s), ${n2(sum(d.cards, 'labor_hours'))} labor hours, ${n2(sum(d.cards, 'equipment_hours'))} equipment hours.`);
    if (d.missing.length) lines.push(`No card from: ${d.missing.map((m) => m.foreman_name).join(', ')}.`);
    lines.push('');
    for (const c of d.cards) lines.push(`${c.job_number} ${c.job_name || ''} - ${c.foreman_name} - ${STATUS_TEXT[c.status] || c.status} - ${n2(c.labor_hours)} h`);
    const pq = person ? `&role=${role}&person=${encodeURIComponent(person)}` : '';
    lines.push('', `Full digest: ${window.location.origin}/digest?d=${start}${jobNo ? `&job=${jobNo}` : ''}${pq}`);
    window.location.href = `mailto:?subject=${encodeURIComponent(`Daily digest ${niceDate(start)}`)}&body=${encodeURIComponent(lines.join('\n'))}`;
  }

  return (
    <div className="page">
      <div className="page-head"><h1>Daily Digest</h1></div>
      <div className="dg-band" role="group" aria-label="Digest filters">
        <Selector icon="cone" label="Change job" value={jobNo ? `${jobNo} ${jobName}` : 'All Jobs'} change="Change job">
          {(close) => (
            <div className="stack tight">
              <JobPicker value={jobNo ? { job_number: jobNo, job_name: jobName } : null} onChange={(j) => { setQ({ job: j.job_number }); close(); }} autoFocus />
              <button type="button" className="hj-link-btn" onClick={() => { setQ({ job: '' }); close(); }}>All Jobs</button>
            </div>
          )}
        </Selector>
        <Selector icon="user" label="Change foreman" value={foreman || (isOffice ? 'All Foremen' : 'My cards')} change="Change foreman">
          {(close) => (foremen ? (
            <select aria-label="Foreman" value={foreman} onChange={(e) => { setQ({ foreman: e.target.value }); close(); }}>
              <option value="">All Foremen</option>
              {foremen.map((f) => <option key={f.foreman_key} value={f.foreman_name}>{f.foreman_name}</option>)}
            </select>
          ) : <p className="small muted">You see your own cards.</p>)}
        </Selector>
        {isOffice && (
          <Selector icon="users" label="Change PM or superintendent" value={person ? `${PERSON_ROLES[role]}: ${person}` : 'All PMs & Supers'} change="PM / Super feed">
            {(close) => <PersonPick jobs={jobList || []} role={role} person={person} onPick={(r, p) => { setQ({ role: r, person: p, job: '' }); close(); }} />}
          </Selector>
        )}
        <Selector icon="calendar" label="Change start date" value={niceDate(start)} change="Change start date">
          {(close) => (
            <div className="stack tight">
              <input type="date" aria-label="Start date" value={start} max={now} onChange={(e) => { if (e.target.value) { setQ({ d: e.target.value }); close(); } }} />
              <button type="button" className="hj-link-btn" onClick={() => { setQ({ d: '' }); close(); }}>Today</button>
            </div>
          )}
        </Selector>
        <div className="dg-actions">
          <button className="btn primary" disabled={!startDay} onClick={() => setPdf(showPdf(digestPdf(startDay), `digest_${start}.pdf`))}>PDF</button>
          <button className="btn" onClick={() => window.print()}>Print</button>
          <button className="btn" disabled={!startDay} onClick={mail}>Email summary</button>
        </div>
      </div>
      {pdf && <PdfReady pdf={pdf} onClose={() => setPdf(null)} />}

      <div className="dg-nav no-print">
        <button type="button" className="btn" disabled={!prevJob} onClick={() => setQ({ job: prevJob })}>← Previous Job</button>
        <button type="button" className="btn hj-btn outline" onClick={() => setDiary(true)}><Icon name="plus" size={12} />ADD DIARY</button>
        <button type="button" className="btn" disabled={!nextJob} onClick={() => setQ({ job: nextJob })}>Next Job →</button>
      </div>
      <ErrorNote error={err} />
      {person && (
        <section className="panel dg-person" aria-label="Person feed">
          <h2>{PERSON_ROLES[role]} feed · {person}</h2>
          <p className="small muted">
            {!jobList ? 'Loading jobs…' : personJobs.length === 0 ? 'No jobs in the job list name this person.' : `${personJobs.length} job${personJobs.length === 1 ? '' : 's'}: ${personJobs.join(', ')}`}
            {' '}· from the PM and superintendent names in the job list.
            {' '}<button type="button" className="hj-link-btn" onClick={() => setQ({ role: '', person: '' })}>Show all jobs</button>
          </p>
        </section>
      )}

      {!data ? !err && <Spinner /> : (
        <>
          {data.missing.length > 0 && (
            <details className="panel dg-nocard">
              <summary>Scheduled with no card ({data.missing.length}) <span className="small muted">· {niceDate(start)}</span></summary>
              <ul className="dg-nocard-list">{data.missing.map((m) => (
                <li key={m.foreman_key}>
                  <b>{m.foreman_name}</b>
                  <span className="small muted">{[m.superintendent_code, m.scheduled_job_numbers?.length ? m.scheduled_job_numbers.join(', ') : m.scheduled_jobs].filter(Boolean).join(' · ')}</span>
                  <Link className="small" to={`/new?date=${start}&foreman=${encodeURIComponent(m.foreman_key)}`}>Start card</Link>
                </li>
              ))}</ul>
            </details>
          )}
          {feedDays(start, days).map((d) => <FeedDay key={d} date={d} now={now} day={byDay[d]} showJob={!jobNo} />)}
          <div className="dg-more no-print">
            <button type="button" className="btn hj-btn run dg-more-btn" onClick={() => setDays((n) => n + PAGE_DAYS)}>LOAD MORE ENTRIES</button>
          </div>
        </>
      )}
      {diary && (
        <AddDiary
          job={jobNo ? { job_number: jobNo, job_name: jobName } : null} date={start}
          onClose={() => setDiary(false)} onSaved={() => { setDiary(false); setTick((n) => n + 1); }}
        />
      )}
    </div>
  );
}

// PM / Superintendent picker for the digest band.
export function PersonPick({ jobs, role, person, onPick }) {
  const pms = peopleFor(jobs, 'pm');
  const supers = peopleFor(jobs, 'super');
  return (
    <div className="stack tight">
      <label className="small">PM
        <select aria-label="PM" value={role === 'pm' ? person : ''} onChange={(e) => onPick(e.target.value ? 'pm' : '', e.target.value)}>
          <option value="">All PMs</option>
          {pms.map((p) => <option key={p.name} value={p.name}>{p.name} ({p.jobs})</option>)}
        </select>
      </label>
      <label className="small">Superintendent
        <select aria-label="Superintendent" value={role === 'super' ? person : ''} onChange={(e) => onPick(e.target.value ? 'super' : '', e.target.value)}>
          <option value="">All superintendents</option>
          {supers.map((p) => <option key={p.name} value={p.name}>{p.name} ({p.jobs})</option>)}
        </select>
      </label>
      <button type="button" className="hj-link-btn" onClick={() => onPick('', '')}>All PMs & Supers</button>
    </div>
  );
}

// One day in the feed: an orange date badge, then one entry per card.
export function FeedDay({ date, now, day, showJob = true }) {
  const cards = day?.cards || [];
  return (
    <section className="dg-day" aria-label={dayBadge(date, now)}>
      <span className="dg-badge">{dayBadge(date, now)}</span>
      {cards.length === 0 ? <p className="muted small">No entries found.</p> : cards.map((c) => {
        const prod = (day.prod || []).filter((p) => p.card_id === c.id || (!p.card_id && p.job_number === c.job_number));
        const mats = (day.mats || []).filter((m) => (m.card_id ? m.card_id === c.id : m.job_number === c.job_number));
        const subs = (day.subs || []).filter((s) => (s.card_id ? s.card_id === c.id : s.job_number === c.job_number));
        return (
          <article key={c.id} className="dg-entry">
            <h3>
              {showJob && <>{c.job_number} <span className="muted">{c.job_name}</span> · </>}
              <Link to={`/card/${c.id}`}>{c.foreman_name}</Link>{c.shift > 1 ? ` (shift ${c.shift})` : ''} <Status value={c.status} />
            </h3>
            <div className="small muted dg-meta">
              {entryMeta(c, n2).map((m, i) => (
                <span key={m.key}>
                  {i > 0 && ' · '}
                  {m.photos ? <Link to={`/files?job=${c.job_number}`}>{m.text}</Link>
                    : m.tone ? <span className={`tag ${m.tone === 'bad' ? 'bad-tag' : 'warn'}`}>{m.text}</span>
                      : m.text}
                </span>
              ))}
            </div>
            {c.diary && <p className="dg-diary">{c.diary}</p>}
            {prod.length > 0 && (
              <p className="small"><b>Production:</b> {prod.map((p) => `${p.code} ${p.description || ''}${p.quantity != null ? ` ${n2(p.quantity)} ${p.unit || ''}` : ''}`).join('; ')}</p>
            )}
            {mats.length > 0 && <p className="small"><b>Materials:</b> {mats.map((m) => `${m.item || m.material_code} ${m.quantity ?? ''} ${m.unit || ''}${m.vendor ? ` (${m.vendor})` : ''}`).join('; ')}</p>}
            {subs.length > 0 && <p className="small"><b>Subs:</b> {subs.map((s) => `${s.subcontractor}${s.description ? ` - ${s.description}` : ''}${s.hours ? `, ${s.hours} h` : ''}`).join('; ')}</p>}
          </article>
        );
      })}
    </section>
  );
}

// + ADD DIARY: adds a note to the diary of a time card on the chosen job and date.
export function AddDiary({ job: startJob, date: startDate, onClose, onSaved }) {
  const [job, setJob] = useState(startJob);
  const [date, setDate] = useState(startDate);
  const [cards, setCards] = useState(null);
  const [cardId, setCardId] = useState('');
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!job) { setCards([]); return; }
    let live = true;
    setCards(null);
    db.from('v_card_summary').select('id,foreman_name,shift,status').eq('job_number', job.job_number).eq('work_date', date).order('foreman_name')
      .then(({ data, error }) => {
        if (!live) return;
        if (error) { setErr(friendly(error)); setCards([]); return; }
        setCards(data || []);
        setCardId((data || [])[0]?.id || '');
      });
    return () => { live = false; };
  }, [job?.job_number, date]);

  async function save() {
    setErr('');
    if (!cardId || !text.trim()) { setErr('Pick a card and write the entry.'); return; }
    setBusy(true);
    try {
      const cur = must(await db.from('time_card').select('diary').eq('id', cardId).single());
      const next = appendDiary(cur.diary, text);
      must(await db.from('time_card').update({ diary: next }).eq('id', cardId));
      onSaved();
    } catch (e) { setErr(friendly(e)); setBusy(false); }
  }

  return (
    <Modal title="Add diary" onClose={busy ? () => {} : onClose}>
      <div className="stack">
        <label>Job *<JobPicker value={job} onChange={setJob} autoFocus={!job} /></label>
        <label>Date<input type="date" value={date} max={today()} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
        {job && cards === null && <Spinner inline />}
        {job && cards && cards.length === 0 && (
          <p className="small">No time card for {job.job_number} on {niceDate(date)}. The diary lives on a card: <Link to={`/new?job=${encodeURIComponent(job.job_number)}&date=${date}`}>start a card</Link> first.</p>
        )}
        {cards && cards.length > 0 && (
          <label>Time card
            <select value={cardId} onChange={(e) => setCardId(e.target.value)}>
              {cards.map((c) => <option key={c.id} value={c.id}>{c.foreman_name}{c.shift > 1 ? ` (shift ${c.shift})` : ''} · {STATUS_TEXT[c.status] || c.status}</option>)}
            </select>
          </label>
        )}
        <label>Diary entry<textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder="Weather, delays, visitors, what got done." /></label>
        <p className="small muted">The entry is added to the end of that card's daily diary.</p>
        <ErrorNote error={err} />
        <div className="actions">
          <button className="btn primary" disabled={busy || !cardId || !text.trim()} onClick={save}>Save</button>
          <button className="btn" disabled={busy} onClick={onClose}>Cancel</button>
        </div>
      </div>
    </Modal>
  );
}
