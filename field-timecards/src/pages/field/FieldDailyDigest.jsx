import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { db, must, friendly } from '../../lib/supabase.js';
import { useSession } from '../../lib/session.jsx';
import { today as todayFn } from '../../lib/dates.js';
import { isRealEmail } from '../../lib/people.js';
import { mapsLink } from '../../lib/safety.js';
import { parseDiary, contactInfo, metricRows, loadCcOptions, saveCcOptions, expectedLaborHours } from '../../lib/digest.js';
import { digestEntries, monthDay, stepIndex, cardReviewed } from '../../lib/fieldApp.js';
import { ErrorNote } from '../../components/ui.jsx';
import Icon from '../../components/hj/Icon.jsx';
import SelectJobModal from '../../components/hj/SelectJobModal.jsx';
import { useField } from '../../components/field/context.js';
import FieldPageHeader from '../../components/field/FieldPageHeader.jsx';
import DateBadge from '../../components/field/DateBadge.jsx';
import FieldSplit, { useMaster, FilterRow, SectionLabel, MasterPicker, MasterFooter } from '../../components/field/FieldSplit.jsx';
import RangePicker, { useJobStart, makeRange, rangeValueText } from '../../components/field/RangePicker.jsx';
import { WeatherStrip, useJobWeatherState } from '../Digest.jsx';
import CostCodeOptions from '../digest/CostCodeOptions.jsx';
import DiaryModal from '../digest/DiaryModal.jsx';
import { loadDigestExtras, emptyExtras } from '../digest/data.js';
import { useForemenList } from './FieldJobAnalysis.jsx';

const iso = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null);
const lower = (s) => String(s || '').trim().toLowerCase();
const n2 = (v) => (v == null ? '—' : Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 }));
const SWIPE = 60;

/*
 * Daily Digest (HeavyJob iPad): Entries on the left (one per day and foreman, newest first,
 * amber stripe), the selected entry on the right in two columns. Previous / Next Entry and a
 * sideways swipe step through the entries. Office only, as the desktop digest.
 */
export default function FieldDailyDigest() {
  const f = useField();
  const { isOffice, weekStart = 1 } = useSession();
  const [params] = useSearchParams();
  const t = todayFn();
  const [job, setJob] = useState(() => (params.get('job') ? { job_number: params.get('job'), job_name: '' } : f.job));
  const [foreman, setForeman] = useState(params.get('foreman') || '');
  const [range, setRange] = useState(() => (iso(params.get('date'))
    ? makeRange('custom', t, weekStart, { custom: { from: iso(params.get('date')), to: iso(params.get('date')) } })
    : makeRange('last30', t, weekStart)));
  const [pushed, setPushed] = useState(null);
  const [data, setData] = useState(null);
  const [extras, setExtras] = useState(emptyExtras());
  const [idx, setIdx] = useState(0);
  const [err, setErr] = useState('');
  const [tick, setTick] = useState(0);
  const ctl = useMaster('pinned');
  const foremen = useForemenList();
  const start = useJobStart(job?.job_number);
  const jobNo = job?.job_number || '';

  useEffect(() => {
    let live = true;
    if (!isOffice || !jobNo) return undefined;
    setErr('');
    const scoped = (tbl) => {
      let q = db.from(tbl).select('*').eq('job_number', jobNo).limit(5000);
      if (range.from) q = q.gte('work_date', range.from);
      if (range.to) q = q.lte('work_date', range.to);
      if (foreman) q = q.ilike('foreman_name', foreman);
      return q;
    };
    Promise.all([
      scoped('v_card_summary').order('work_date', { ascending: false }),
      scoped('v_production').order('code'),
      scoped('v_material_detail'),
      scoped('v_sub_detail'),
    ]).then((rs) => {
      if (!live) return;
      const [cards, prod, mats, subs] = rs.map(must);
      setData({ cards, prod, mats, subs });
      setIdx(0);
      loadDigestExtras({ cards, prod, from: range.from, to: range.to, isOffice }).then((x) => live && setExtras(x), () => {});
    }).catch((e) => { if (live) { setErr(friendly(e)); setData({ cards: [], prod: [], mats: [], subs: [] }); } });
    return () => { live = false; };
  }, [isOffice, jobNo, foreman, range.from, range.to, tick, f.refreshKey]);

  const cards = useMemo(() => (data ? data.cards.map((c) => ({ ...c, ...(extras.full[c.id] || {}) })) : []), [data, extras]);
  const entries = useMemo(() => digestEntries(cards), [cards]);
  const entry = entries[idx] || null;

  if (!isOffice) {
    return (
      <div className="fa-page">
        <FieldPageHeader title="Daily Digest" />
        <div className="fa-body fa-bridge"><p>The Daily Digest is for the office.</p></div>
      </div>
    );
  }

  const fmName = foreman ? foreman.toUpperCase() : 'All';
  const master = pushed === 'foreman' ? (
    <MasterPicker title="Foreman" options={[['', 'All Foremen'], ...foremen.map((x) => [x.foreman_name, String(x.foreman_name).toUpperCase()])]}
      value={foreman} onChange={setForeman} onBack={() => setPushed(null)} />
  ) : pushed === 'range' ? (
    <RangePicker value={range} today={t} weekStart={weekStart} start={start} onChange={setRange} onBack={() => setPushed(null)} />
  ) : (
    <>
      <h2 className="fa-master-title">Entries</h2>
      <SectionLabel>FILTERS</SectionLabel>
      <div className="fa-group">
        <FilterRow icon="cone" label="Job" value={jobNo || 'Pick a job'} onClick={() => setPushed('job')} />
        <FilterRow icon="user" label="Foreman" value={fmName} onClick={() => setPushed('foreman')} />
        <FilterRow icon="calendar" label="Date Range" value={rangeValueText(range)} onClick={() => setPushed('range')} />
      </div>
      <SectionLabel>FILTERED ENTRIES</SectionLabel>
      <div className="fa-group fa-stripe" role="list" aria-label="Filtered entries">
        {!jobNo ? <p className="fa-muted fa-pad">Pick a job.</p> : data === null ? <p className="fa-muted fa-pad">Loading…</p>
          : entries.length === 0 ? <p className="fa-muted fa-pad">No entries in this range.</p>
            : entries.map((e, i) => (
              <button key={e.key} type="button" role="listitem" className={`fa-entry-row${i === idx ? ' on' : ''}`} aria-current={i === idx || undefined}
                onClick={() => { setIdx(i); ctl.close(); }}>
                <span className="fa-card-date">{monthDay(e.date)}</span>
                <span className="fa-card-who"><b>{String(e.foreman_name).toUpperCase()}</b><span>{String(e.job_name || e.job_number).toUpperCase()}</span></span>
              </button>
            ))}
      </div>
    </>
  );

  const detail = entry
    ? <DigestDetail entry={entry} data={data} extras={extras} isOffice={isOffice} today={t} onStep={(d) => { const n = stepIndex(idx, entries.length, d); if (n != null) setIdx(n); }} onSaved={() => setTick((n) => n + 1)} />
    : <div className="fa-empty-detail"><Icon name="newspaper" size={44} /><p>{data === null && jobNo ? 'Loading…' : 'No entry to show.'}</p><ErrorNote error={err} /></div>;

  return (
    <div className="fa-page fa-dd">
      <FieldPageHeader title="Daily Digest" onToggleMaster={ctl.toggle} actions={[{ key: 'refresh', label: 'Refresh', icon: 'refresh', onClick: () => f.refresh() }]} />
      <FieldSplit ctl={ctl} masterTitle="Entries" master={master} detail={detail} footer={<MasterFooter />} />
      <div className="fa-stepbar" role="group" aria-label="Entry steps">
        <span>{idx > 0 && <button type="button" className="fa-action" onClick={() => setIdx(idx - 1)}><Icon name="left" size={16} />Previous Entry</button>}</span>
        <span>{entries.length ? `Viewing ${idx + 1} of ${entries.length}` : 'Viewing 0 of 0'}</span>
        <span>{idx < entries.length - 1 && <button type="button" className="fa-action" onClick={() => setIdx(idx + 1)}>Next Entry<Icon name="right" size={16} /></button>}</span>
      </div>
      {pushed === 'job' && <SelectJobModal value={jobNo} onClose={() => setPushed(null)} onPick={(j) => { setJob(j); setPushed(null); }} />}
    </div>
  );
}

// The job's first saved location (any, the job's own first), or null.
function useLocation(jobNo) {
  const [loc, setLoc] = useState(null);
  useEffect(() => {
    let live = true;
    setLoc(null);
    if (!jobNo) return undefined;
    db.from('job_location').select('*').eq('job_number', jobNo).then(({ data }) => {
      if (!live) return;
      const rows = (data || []).slice().sort((a, b) => (a.kind === 'job' ? 0 : 1) - (b.kind === 'job' ? 0 : 1));
      setLoc(rows[0] || null);
    }, () => {});
    return () => { live = false; };
  }, [jobNo]);
  return loc;
}

/*
 * One entry: left column (date badge, location card with Open in Maps, foreman contact, time
 * card links with Approved / Reviewed), right column (weather, Diary, Photos & Documents,
 * Cost Codes, Materials & Subs).
 */
export function DigestDetail({ entry, data, extras, isOffice, today, onStep, onSaved }) {
  const loc = useLocation(entry.job_number);
  const { days: weather, noLocation } = useJobWeatherState(entry.job_number, [entry.date], today);
  const [cc, setCc] = useState(() => loadCcOptions());
  const [ccOpen, setCcOpen] = useState(false);
  const [diaryCard, setDiaryCard] = useState(null);
  const touch = useRef(null);
  const ids = new Set(entry.cards.map((c) => c.id));
  const contact = contactInfo(extras.contacts[lower(entry.foreman_email)], isRealEmail);
  const diaries = entry.cards.map((c) => ({ card: c, d: parseDiary(c.diary) })).filter((x) => x.d.conditions || x.d.notes || x.d.tags.length);
  const photos = entry.cards.flatMap((c) => extras.photos[c.id] || []);
  const codes = (data?.prod || []).filter((p) => ids.has(p.card_id) && (p.quantity != null || Number(p.labor_hours) > 0 || Number(p.equipment_hours) > 0));
  const mats = (data?.mats || []).filter((m) => ids.has(m.card_id));
  const subs = (data?.subs || []).filter((s) => ids.has(s.card_id));
  const maps = mapsLink(loc);
  const hasWx = Object.keys(weather[entry.date] || {}).length > 0;

  const onTouchStart = (e) => { const p = e.touches?.[0]; touch.current = p ? p.clientX : null; };
  const onTouchEnd = (e) => {
    const p = e.changedTouches?.[0];
    if (touch.current == null || !p) return;
    const dx = p.clientX - touch.current;
    touch.current = null;
    if (Math.abs(dx) > SWIPE) onStep(dx < 0 ? 1 : -1);
  };

  return (
    <div className="fa-dd-detail" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} data-testid="digest-detail">
      <div className="fa-dd-left">
        <DateBadge date={entry.date} today={today} size="lg" />
        <div className="fa-loc-card">
          <b>{entry.job_number}</b>
          <span>{loc?.name || 'No Location Data'}</span>
          {maps && <a href={maps} target="_blank" rel="noreferrer"><Icon name="mappin" size={14} /> Open in Maps</a>}
        </div>
        <div className="fa-dd-who">
          <Icon name="user" size={44} />
          <b>{String(entry.foreman_name).toUpperCase()}</b>
          {contact?.mobile && <a href={`tel:${contact.other || contact.mobile}`}><Icon name="phone" size={14} /> {contact.mobile}</a>}
          {contact?.email && <a href={`mailto:${contact.email}`}><Icon name="mail" size={14} /> {contact.email}</a>}
        </div>
        {entry.cards.map((c) => {
          const approved = ['approved', 'sent_to_payroll'].includes(c.status);
          return (
            <div key={c.id} className="fa-dd-card">
              <Link to={`/field/time-card-review?card=${c.id}`}><Icon name="timecard" size={14} /> View time card: Shift {c.shift || 1}</Link>
              <span className={approved ? 'on' : ''}><Icon name={approved ? 'checkcircle' : 'ring'} size={14} /> Approved</span>
              <span className={cardReviewed(c) ? 'on' : ''}><Icon name={cardReviewed(c) ? 'checkcircle' : 'ring'} size={14} /> Reviewed</span>
            </div>
          );
        })}
      </div>
      <div className="fa-dd-right">
        <div className="fa-dd-weather">
          <WeatherStrip date={entry.date} days={weather} noLocation={noLocation} />
          {!hasWx && !noLocation && <p className="fa-muted"><Icon name="alert" size={14} /> Forecast cannot be loaded</p>}
        </div>
        <section className="fa-dd-sec" aria-label="Diary">
          <h3>DIARY
            {isOffice && entry.cards[0] && <button type="button" className="fa-icon-btn" aria-label="Edit diary" onClick={() => setDiaryCard(diaries[0]?.card || entry.cards[0])}><Icon name="pencil" size={16} /></button>}
          </h3>
          {diaries.length === 0 ? <p className="fa-muted">No diary entry for this date and foreman</p> : diaries.map(({ card, d }) => (
            <div key={card.id} className="fa-dd-diary">
              {d.conditions && <p><b>Working conditions:</b> {d.conditions}</p>}
              {d.notes && <p>{d.notes}</p>}
              {d.tags.length > 0 && <p className="fa-chips">{d.tags.map((tg) => <span key={tg} className="fa-chip"><Icon name="tag" size={12} /> {tg}</span>)}</p>}
            </div>
          ))}
        </section>
        <section className="fa-dd-sec" aria-label="Photos and documents">
          <h3>PHOTOS &amp; DOCUMENTS</h3>
          {photos.length === 0 ? <p className="fa-muted">No photos for this date and foreman</p> : (
            <div className="fa-dd-photos">{photos.map((p) => <a key={p.id || p.url} href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt={p.caption || 'Job photo'} loading="lazy" /></a>)}</div>
          )}
        </section>
        <section className="fa-dd-sec" aria-label="Cost codes">
          <h3>COST CODES ({codes.length})
            <button type="button" className="fa-icon-btn" aria-label="Cost Code Options" aria-expanded={ccOpen} onClick={() => setCcOpen(!ccOpen)}><Icon name="gear" size={16} /></button>
          </h3>
          {codes.length === 0 ? <p className="fa-muted">No cost codes for this date and foreman</p> : codes.map((p) => {
            const budget = extras.budgets[p.cost_code_id] || null;
            const exp = expectedLaborHours(p.quantity, budget);
            const pf = exp != null && Number(p.labor_hours) > 0 ? exp / Number(p.labor_hours) : null;
            const rows = metricRows(cc, {
              prod: p, budget, costs: extras.costs.filter((x) => x.card_cost_code_id === p.id),
              mats: mats.filter((m) => m.card_id === p.card_id && m.cost_code === p.code), subs: subs.filter((s) => s.card_id === p.card_id && s.cost_code === p.code),
            }, { showCost: isOffice });
            return (
              <details key={p.id || p.code} className="fa-fold fa-cc">
                <summary>{p.code}: {String(p.description || '').toUpperCase()}</summary>
                <dl className="fa-cc-meta">
                  <div><dt>Quantity</dt><dd>{n2(p.quantity)} {p.unit || ''}</dd></div>
                  <div><dt>Labor hours</dt><dd>{n2(p.labor_hours)}</dd></div>
                  <div><dt>Performance Factor</dt><dd className={pf != null && pf < 1 ? 'fa-bad' : ''}>{pf == null ? '—' : pf.toFixed(2)}</dd></div>
                  {rows.filter((r) => !['quantity', 'labor_hours'].includes(r.key)).map((r) => <div key={r.key}><dt>{r.caption}</dt><dd>{r.value}</dd></div>)}
                </dl>
              </details>
            );
          })}
        </section>
        <section className="fa-dd-sec" aria-label="Materials and subs">
          <h3>MATERIALS &amp; SUBS</h3>
          {mats.length + subs.length === 0 ? <p className="fa-muted">No materials or subs for this date and foreman</p> : (
            <ul className="fa-list">
              {mats.map((m) => <li key={m.id}>{m.item} · {n2(m.quantity)} {m.unit || ''}{m.vendor ? ` · ${m.vendor}` : ''}</li>)}
              {subs.map((s) => <li key={s.id}>{s.subcontractor || s.sub_name} · {n2(s.quantity)} {s.unit || ''}</li>)}
            </ul>
          )}
        </section>
      </div>
      <CostCodeOptions open={ccOpen} value={cc} onChange={(v) => { setCc(v); saveCcOptions(v); }} onClose={() => setCcOpen(false)} isOffice={isOffice} />
      {diaryCard && (
        <DiaryModal mode="edit" card={diaryCard} date={entry.date} onClose={() => setDiaryCard(null)} onSaved={() => { setDiaryCard(null); onSaved(); }} />
      )}
    </div>
  );
}
