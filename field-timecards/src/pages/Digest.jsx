import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { db, must, friendly } from '../lib/supabase.js';
import { fetchAllPages } from '../lib/jobsData.js';
import { useSession } from '../lib/session.jsx';
import { today, addDays, niceDate } from '../lib/dates.js';
import { digestPdf, showPdf } from '../lib/pdf.js';
import { STATUS_TEXT } from '../lib/status.js';
import { rememberJob, lastJob } from '../lib/quantities.js';
import {
  feedDays, stepJob, feedByDay, peopleFor, jobsForPerson, PERSON_ROLES, dayBlock, shortDay, weatherSlots, groupByForeman,
  DIGEST_START_DAYS, DIGEST_MORE_DAYS, loadCcOptions, saveCcOptions,
} from '../lib/digest.js';
import { ErrorNote, PdfReady, Modal } from '../components/ui.jsx';
import OwnerExportButton from '../components/OwnerExportButton.jsx';
import Icon from '../components/hj/Icon.jsx';
import MenuButton from '../components/hj/MenuButton.jsx';
import MiniCalendar from '../components/hj/MiniCalendar.jsx';
import SelectJobModal from '../components/hj/SelectJobModal.jsx';
import SelectForemanModal from '../components/hj/SelectForemanModal.jsx';
import { n2, sum } from './reports/kit.jsx';
import { useForemen } from './reports/panel.jsx';
import { Spinner } from '../components/hj/Feedback.jsx';
import DigestEntry from './digest/DigestEntry.jsx';
import { jobLocations } from './safety/InspectionDetail.jsx';
import { loadWeather, fillSlots, stripDays } from '../lib/weather.js';
import CostCodeOptions from './digest/CostCodeOptions.jsx';
import DiaryModal from './digest/DiaryModal.jsx';
import { loadDigestExtras, emptyExtras } from './digest/data.js';
import './digest/digest.css';

const iso = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null);

// Close a popover on an outside click or Esc.
function useOutside(open, close) {
  const ref = useRef();
  useEffect(() => {
    if (!open) return undefined;
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) close(); };
    const k = (e) => e.key === 'Escape' && close();
    document.addEventListener('mousedown', h);
    document.addEventListener('keydown', k);
    return () => { document.removeEventListener('mousedown', h); document.removeEventListener('keydown', k); };
  }, [open, close]);
  return ref;
}

/*
 * One selector in the gray band: a dark circle icon, the bold value (one line, ellipsis) and a
 * small green "Change … ▾" link. With children it opens a popover; with onClick it calls it.
 */
function Selector({ icon, value, change, children, label, onClick }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useOutside(open, close);
  return (
    <div className="dg-sel" ref={ref}>
      <span className="dg-icon" aria-hidden="true"><Icon name={icon} size={15} /></span>
      <div className="dg-sel-text">
        <b title={value}>{value}</b>
        <button type="button" className="dg-change" aria-haspopup={children ? 'true' : 'dialog'} aria-expanded={children ? open : undefined} aria-label={label}
          onClick={() => (onClick ? onClick() : setOpen(!open))}>{change} ▾</button>
      </div>
      {open && children && <div className="dg-pop">{children(close)}</div>}
    </div>
  );
}

export const WEATHER_HINT = 'Set job location for weather';

// Shown instead of empty weather slots when the job has no saved coordinates.
export function WeatherHint({ className = '' }) {
  return (
    <p className={`wx-hint ${className}`.trim()} role="note">
      <Icon name="mappin" size={14} /> {WEATHER_HINT}
    </p>
  );
}

/*
 * The hourly weather strip. Readings come from Open-Meteo for the job's saved location;
 * slots with no reading (service down, all-jobs view) show the gray "?". noLocation: the
 * job has no coordinates, so the strip is replaced by the "Set job location for weather" hint.
 */
export function WeatherStrip({ date, days, noLocation = false }) {
  const slots = fillSlots(weatherSlots(date), days);
  const any = slots.some((s) => s.temp != null || s.icon !== 'cloudq');
  if (noLocation && !any) return <div className="dg-weather-wrap"><WeatherHint className="dg-wx-hint" /></div>;
  return (
    <div className="dg-weather-wrap">
      <ol className="dg-weather" aria-label={any ? 'Hourly weather' : 'Hourly weather (no weather data)'}>
        {slots.map((s, i) => (
          <li key={s.key} title={s.title} className={`${s.faded ? 'faded' : ''} ${i > 0 && slots[i - 1].group !== s.group ? 'sep' : ''}`.trim()}>
            <span className="dg-w-hour">{s.label}</span>
            <Icon name={s.icon} size={20} className={`dg-w-icon wx-${s.icon}`} title={s.title} />
            <span className="dg-w-temp">{s.temp == null ? '' : `${s.temp}°`}</span>
          </li>
        ))}
      </ol>
      {any && <a className="dg-w-credit" href="https://open-meteo.com/" target="_blank" rel="noreferrer">Weather data by Open-Meteo.com</a>}
    </div>
  );
}

/*
 * Hourly weather for the shown days at the job's first saved location (job_location with a
 * latitude and longitude). Returns { days: { [date]: { [hour]: reading } }, noLocation };
 * days is {} until loaded, with no job, no coordinates or on any failure. noLocation is true
 * only once the job's locations were read and none has coordinates. Never throws.
 */
export function useJobWeatherState(jobNo, dates, now) {
  const [loc, setLoc] = useState(null);
  const [noLocation, setNoLocation] = useState(false);
  const [wx, setWx] = useState({});
  useEffect(() => {
    let live = true;
    setLoc(null); setWx({}); setNoLocation(false);
    if (!jobNo) return undefined;
    jobLocations([jobNo]).then((m) => {
      if (!live) return;
      const l = m?.[jobNo] || null;
      const has = l && l.latitude != null && l.longitude != null && l.latitude !== '' && l.longitude !== '';
      setLoc(has ? l : null);
      setNoLocation(!has);
    }, () => {});
    return () => { live = false; };
  }, [jobNo]);
  const key = dates.join(',');
  useEffect(() => {
    let live = true;
    if (!loc) return undefined;
    const need = [...new Set(dates.flatMap(stripDays))];
    loadWeather(loc.latitude, loc.longitude, need, { today: now })
      .then((got) => live && setWx((cur) => ({ ...cur, ...got })), () => {});
    return () => { live = false; };
  }, [loc, key, now]); // eslint-disable-line react-hooks/exhaustive-deps
  return { days: wx, noLocation };
}

// The readings only (see useJobWeatherState).
export function useJobWeather(jobNo, dates, now) {
  return useJobWeatherState(jobNo, dates, now).days;
}

// Everything that happened, day by day (newest first), for one job.
export default function Digest() {
  const { isOffice } = useSession();
  const [params, setParams] = useSearchParams();
  const now = today();
  const start = iso(params.get('d')) || now;
  const jobNo = params.get('job') || '';
  const allJobs = params.get('all') === '1';
  const foreman = params.get('foreman') || '';
  // PM / Superintendent feed: role 'pm' or 'super' and the name, both from the job list.
  const role = PERSON_ROLES[params.get('role')] ? params.get('role') : '';
  const person = role ? params.get('person') || '' : '';
  const [days, setDays] = useState(DIGEST_START_DAYS);
  const [jobName, setJobName] = useState('');
  const [data, setData] = useState(null);
  const [extras, setExtras] = useState(emptyExtras());
  const [jobs, setJobs] = useState([]);
  const [err, setErr] = useState('');
  const [pdf, setPdf] = useState(null);
  const [diary, setDiary] = useState(null);
  const [pick, setPick] = useState('');
  const [ccOpen, setCcOpen] = useState(false);
  const [cc, setCc] = useState(() => loadCcOptions());
  const [noCardOpen, setNoCardOpen] = useState(false);
  const [calMonth, setCalMonth] = useState(start);
  const [tick, setTick] = useState(0);
  const foremen = useForemen();
  const [jobList, setJobList] = useState(null);
  useEffect(() => {
    let live = true;
    fetchAllPages(() => db.from('v_jobs').select('job_number,job_name,pm,superintendent').order('job_number'))
      .then((rows) => { if (live) setJobList(rows || []); }, () => { if (live) setJobList([]); });
    return () => { live = false; };
  }, []);
  const personJobs = useMemo(() => (person ? jobsForPerson(jobList || [], role, person) : null), [jobList, role, person]);
  const personKey = personJobs ? personJobs.join(',') : '';

  const setQ = (patch, opts) => {
    const next = { d: start, job: jobNo, all: allJobs ? '1' : '', foreman, role, person, ...patch };
    if (!next.role) next.person = '';
    if (next.job) next.all = '';
    setParams(Object.fromEntries(Object.entries(next).filter(([, v]) => v)), opts);
  };
  useEffect(() => setDays(DIGEST_START_DAYS), [start, jobNo, allJobs, foreman, role, person]);
  useEffect(() => { if (jobNo) rememberJob(jobNo); }, [jobNo]);

  // HeavyJob always has a job picked: open on the last job used, else the newest job with a card.
  const needJob = !jobNo && !allJobs && !person;
  useEffect(() => {
    if (!needJob) return undefined;
    let live = true;
    const remembered = lastJob();
    if (remembered) { setQ({ job: remembered }, { replace: true }); return undefined; }
    db.from('v_card_summary').select('job_number,work_date').lte('work_date', start).order('work_date', { ascending: false }).limit(1)
      .then(({ data: rows }) => {
        if (!live) return;
        const j = rows?.[0]?.job_number;
        if (j) setQ({ job: j }, { replace: true });
        else setQ({ all: '1' }, { replace: true });
      });
    return () => { live = false; };
  }, [needJob]); // eslint-disable-line react-hooks/exhaustive-deps

  const from = addDays(start, -(days - 1));
  useEffect(() => {
    let live = true;
    setErr('');
    if (needJob) return () => { live = false; };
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
      loadDigestExtras({ cards, prod, from, to: start, isOffice }).then((x) => live && setExtras(x), () => {});
    }).catch((e) => live && setErr(friendly(e)));
    return () => { live = false; };
  }, [from, start, jobNo, allJobs, needJob, foreman, personKey, Boolean(jobList), tick]); // eslint-disable-line react-hooks/exhaustive-deps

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
    const known = jobs.find((j) => j.job_number === jobNo) || (jobList || []).find((j) => j.job_number === jobNo);
    if (known?.job_name) { setJobName(known.job_name); return; }
    db.from('v_jobs').select('job_name').eq('job_number', jobNo).maybeSingle().then(({ data: j }) => setJobName(j?.job_name || ''));
  }, [jobNo, jobs, jobList]);

  // Cards carry the full time_card fields (created_at for the foreman order, foreman_email).
  const merged = useMemo(() => (data ? { ...data, cards: data.cards.map((c) => ({ ...c, ...(extras.full[c.id] || {}), diary: extras.full[c.id] ? extras.full[c.id].diary : c.diary })) } : null), [data, extras]);
  const byDay = useMemo(() => feedByDay(merged || {}), [merged]);
  const shownDays = feedDays(start, days);
  const { days: weather, noLocation: wxNoLocation } = useJobWeatherState(jobNo, shownDays, now);
  const list = jobs.map((j) => j.job_number).filter((j) => !personJobs || personJobs.includes(j));
  const prevJob = jobNo ? stepJob(list, jobNo, -1) : null;
  const nextJob = jobNo ? stepJob(list, jobNo, 1) : null;
  const scheduleNames = useMemo(() => (foremen || []).map((f) => f.foreman_name), [foremen]);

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

  const setOptions = (v) => { setCc(v); saveCcOptions(v); };
  const jobValue = jobNo ? `${jobNo}: ${jobName}`.replace(/: $/, '') : person ? `${PERSON_ROLES[role]} feed: ${person}` : 'All Jobs';

  return (
    <div className="page dg-page">
      <div className="hj-page-title dg-title"><Icon name="digest" size={14} /><h1>Daily Digest</h1></div>
      <div className="dg-band" role="group" aria-label="Digest filters">
        <Selector icon="cone" label="Change job" value={jobValue} change="Change job" onClick={() => setPick('job')} />
        <Selector icon="user" label="Change foreman" value={foreman || (isOffice ? 'All Foremen' : 'My cards')} change="Change foreman">
          {(close) => (
            <div className="hj-menu dg-menu" role="menu">
              <button type="button" role="menuitem" className="hj-menu-item" onClick={() => { setQ({ foreman: '' }); close(); }}>All Foremen</button>
              <button type="button" role="menuitem" className="hj-menu-item" onClick={() => { setPick('foreman'); close(); }}>Select Foreman</button>
              {isOffice && <hr className="hj-menu-sep" />}
              {isOffice && <button type="button" role="menuitem" className="hj-menu-item" onClick={() => { setPick('person'); close(); }}>PM / Superintendent feed…</button>}
            </div>
          )}
        </Selector>
        <Selector icon="calendar" label="Change start date" value={shortDay(start)} change="Change start date">
          {(close) => (
            <MiniCalendar className="dg-cal" panel={false} prev="«" next="»" month={calMonth} today={now} selected={start} max={now}
              onMonth={setCalMonth} onPick={(d) => { setQ({ d: d === now ? '' : d }); setCalMonth(d); close(); }}>
              <button type="button" className="hj-link-btn small" onClick={() => { setQ({ d: '' }); setCalMonth(now); close(); }}>Today</button>
            </MiniCalendar>
          )}
        </Selector>
        <button type="button" className="dg-gear" aria-label="Cost Code Options" aria-expanded={ccOpen} onClick={() => setCcOpen(!ccOpen)}><Icon name="gear" size={14} /></button>
      </div>
      {pdf && <PdfReady pdf={pdf} onClose={() => setPdf(null)} />}

      <div className="dg-toolrow no-print">
        <button type="button" className="btn hj-btn outline small dg-add" onClick={() => setDiary({ mode: 'add' })}><Icon name="plus" size={11} />ADD DIARY</button>
        <MenuButton label="More" ariaLabel="More" items={[
          { key: 'pdf', label: 'Digest PDF', icon: 'file', disabled: !startDay, onClick: () => setPdf(showPdf(digestPdf(startDay), `digest_${start}.pdf`)) },
          { key: 'print', label: 'Print', icon: 'print', onClick: () => window.print() },
          { key: 'mail', label: 'Email summary', icon: 'mail', disabled: !startDay, onClick: mail },
        ]} />
      </div>
      <OwnerExportButton key={`${start}|${jobNo}|${foreman}|${person}`} from={start} to={start} disabled={!startDay} getCards={async () => startDay.cards} />
      <ErrorNote error={err} />
      {person && (
        <section className="panel dg-person" aria-label="Person feed">
          <h2>{PERSON_ROLES[role]} feed · {person}</h2>
          <p className="small muted">
            {!jobList ? 'Loading jobs…' : personJobs.length === 0 ? 'No jobs in the job list name this person.' : `${personJobs.length} job${personJobs.length === 1 ? '' : 's'}: ${personJobs.join(', ')}`}
            {' '}· from the PM and superintendent names in the job list.
            {' '}<button type="button" className="hj-link-btn" onClick={() => setPick('person')}>Change PM or superintendent</button>
            {' '}<button type="button" className="hj-link-btn" onClick={() => setQ({ role: '', person: '' })}>Show all jobs</button>
          </p>
        </section>
      )}

      {!merged ? !err && <Spinner /> : (
        <div className="dg-feed">
          {feedDays(start, days).map((d, i) => (
            <FeedDay
              key={d} date={d} now={now} day={byDay[d]} showJob={!jobNo} extras={extras} cc={cc} isOffice={isOffice} weather={weather} wxNoLocation={wxNoLocation}
              onEditDiary={(card) => setDiary({ mode: 'edit', card })} onPdf={setPdf}
              note={i === 0 && data.missing.length > 0 ? (
                <div className="dg-nocard">
                  <button type="button" className="dg-nocard-bar" aria-expanded={noCardOpen} onClick={() => setNoCardOpen(!noCardOpen)}>
                    <Icon name="alert" size={12} /> {data.missing.length} scheduled foreman{data.missing.length === 1 ? ' has' : 'en have'} no card · <u>{noCardOpen ? 'hide' : 'show'}</u>
                  </button>
                  {noCardOpen && (
                    <ul className="dg-nocard-list" aria-label="Scheduled with no card">{data.missing.map((m) => (
                      <li key={m.foreman_key}>
                        <b>{m.foreman_name}</b>
                        <span className="small muted">{[m.superintendent_code, m.scheduled_job_numbers?.length ? m.scheduled_job_numbers.join(', ') : m.scheduled_jobs].filter(Boolean).join(' · ')}</span>
                        <Link className="small" to={`/new?date=${start}&foreman=${encodeURIComponent(m.foreman_key)}`}>Start card</Link>
                      </li>
                    ))}</ul>
                  )}
                </div>
              ) : null}
            />
          ))}
          <div className="dg-foot no-print">
            <span>{prevJob && <button type="button" className="dg-steplink" onClick={() => setQ({ job: prevJob })}>← Previous Job</button>}</span>
            <button type="button" className="btn hj-btn run dg-more-btn" onClick={() => setDays((n) => n + DIGEST_MORE_DAYS)}><Icon name="download" size={13} />LOAD MORE ENTRIES</button>
            <span className="dg-foot-r">{nextJob && <button type="button" className="dg-steplink" onClick={() => setQ({ job: nextJob })}>Next Job →</button>}</span>
          </div>
        </div>
      )}

      <CostCodeOptions open={ccOpen} value={cc} onChange={setOptions} onClose={() => setCcOpen(false)} isOffice={isOffice} />
      {pick === 'job' && (
        <SelectJobModal value={jobNo} onClose={() => setPick('')}
          onPick={(j) => { setQ({ job: j.job_number, role: '', person: '' }); setPick(''); }}
          footLeft={<button type="button" className="hj-link-btn small" onClick={() => { setQ({ job: '', all: '1', role: '', person: '' }); setPick(''); }}>All jobs</button>} />
      )}
      {pick === 'foreman' && (
        <SelectForemanModal scheduleNames={scheduleNames} onClose={() => setPick('')} onPick={(f) => { setQ({ foreman: f.name }); setPick(''); }} />
      )}
      {pick === 'person' && (
        <Modal title="PM / Superintendent feed" onClose={() => setPick('')} className="dg-person-modal">
          <PersonPick jobs={jobList || []} role={role} person={person} onPick={(r, p) => { setQ({ role: r, person: p, job: '', all: r ? '' : '1' }); setPick(''); }} />
        </Modal>
      )}
      {diary && (
        <DiaryModal
          mode={diary.mode} card={diary.card} job={jobNo ? { job_number: jobNo, job_name: jobName } : null} foreman={foreman} date={start}
          scheduleNames={scheduleNames} onClose={() => setDiary(null)} onSaved={() => { setDiary(null); setTick((n) => n + 1); }}
        />
      )}
    </div>
  );
}

// PM / Superintendent picker (Foreman menu → PM / Superintendent feed…).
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

// One day in the feed: the date block and weather strip, then one ribbon per foreman.
export function FeedDay({ date, now, day, showJob = false, extras = emptyExtras(), cc, isOffice, onEditDiary, onPdf, note = null, weather = {}, wxNoLocation = false }) {
  const b = dayBlock(date, now);
  const groups = groupByForeman(day?.cards || [], { byJob: showJob });
  return (
    <section className="dg-day" aria-label={`${b.month} ${b.day}, ${b.label}`}>
      <div className="dg-dayhead">
        <div className="dg-date" aria-hidden="true">
          <span className="dg-date-m">{b.month}</span>
          <span className="dg-date-d">{b.day}</span>
          <span className="dg-date-l">{b.label}</span>
        </div>
        <WeatherStrip date={date} days={weather} noLocation={wxNoLocation} />
      </div>
      {note}
      {groups.length === 0 ? <p className="dg-empty">No entries found.</p> : (
        <div className="dg-day-body">
          {groups.map((g) => (
            <DigestEntry key={g.key} group={g} date={date} day={day} extras={extras} ccOptions={cc || loadCcOptions()} isOffice={isOffice}
              showJob={showJob} onEditDiary={onEditDiary} onPdf={onPdf} />
          ))}
        </div>
      )}
    </section>
  );
}
