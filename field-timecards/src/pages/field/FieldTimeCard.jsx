import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { db, must, rpc, friendly } from '../../lib/supabase.js';
import { useSession } from '../../lib/session.jsx';
import { today as todayFn, addDays } from '../../lib/dates.js';
import { revisionCount } from '../../lib/reportCalc.js';
import { needsGround } from '../../lib/fieldOps.js';
import { WARN_KEY, templateForJob, evaluateWarnings } from '../../lib/cardWarnings.js';
import { dailyReportPdf, showPdf } from '../../lib/pdf.js';
import { LOCK_MESSAGE, lockAwareError } from '../../lib/payrollLock.js';
import { loadJobSetup } from '../setup/jobData.js';
import { Modal, ErrorNote, PdfReady } from '../../components/ui.jsx';
import Icon from '../../components/hj/Icon.jsx';
import SelectForemanModal from '../../components/hj/SelectForemanModal.jsx';
import { useField } from '../../components/field/context.js';
import FieldPageHeader from '../../components/field/FieldPageHeader.jsx';
import FieldToolbar from '../../components/field/FieldToolbar.jsx';
import FieldMenu from '../../components/field/FieldMenu.jsx';
import FieldSheet from '../../components/field/FieldSheet.jsx';
import DateBadge from '../../components/field/DateBadge.jsx';
import DatePopover from '../../components/field/DatePopover.jsx';
import HoursTab, { ShiftDialog } from '../card/HoursTab.jsx';
import ProductionTab from '../card/ProductionTab.jsx';
import SignoffTab from '../card/SignoffTab.jsx';
import { PullTickets } from '../card/MaterialsTab.jsx';
import { dailyReportLink } from '../digest/DigestEntry.jsx';
import { cardMoreItems, CopyDialog, GroundConditions, warningContext } from '../CardEdit.jsx';
import { JobNotesBanner } from '../JobSetup.jsx';
import { useDayCard } from './useDayCard.js';
import { NoJob } from './FieldCommon.jsx';
import { jobDashLabel } from '../../lib/jobsData.js';

const isoDay = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '').trim()) && !Number.isNaN(Date.parse(String(v).trim())) ? String(v).trim() : '');

/*
 * Deep links: /field/time-card?job=<code>&d=<YYYY-MM-DD> (and the /field/timecard alias)
 * open that job and day. Applied once per distinct link, before paint, so the page never
 * flashes the wrong job; the job's name is looked up when the link only carries the code.
 * Returns true while a linked job is still being switched in.
 */
export function useTimeCardLink(f) {
  const [params] = useSearchParams();
  const urlJob = String(params.get('job') || '').trim();
  const urlDate = isoDay(params.get('d'));
  const applied = useRef('');
  const current = useRef(f.job?.job_number || '');
  current.current = f.job?.job_number || '';
  useLayoutEffect(() => {
    const sig = `${urlJob}|${urlDate}`;
    if (applied.current === sig) return;
    applied.current = sig;
    if (urlDate && urlDate !== f.date) f.setDate(urlDate);
    if (urlJob && urlJob !== f.job?.job_number) {
      f.setJob({ job_number: urlJob, job_name: '' });
      db.from('v_jobs').select('job_number,job_name').eq('job_number', urlJob).maybeSingle()
        .then(({ data }) => { if (data?.job_number && current.current === urlJob) f.setJob(data); }, () => {});
    }
  }, [urlJob, urlDate]); // eslint-disable-line react-hooks/exhaustive-deps
  return Boolean(urlJob) && applied.current !== `${urlJob}|${urlDate}`;
}

// The job's description for headers: the one already known, else read once from v_jobs.
export function useJobName(jobNo, known = '') {
  const [name, setName] = useState(known || '');
  useEffect(() => {
    if (known) { setName(known); return undefined; }
    setName('');
    if (!jobNo) return undefined;
    let live = true;
    db.from('v_jobs').select('job_name').eq('job_number', jobNo).maybeSingle()
      .then(({ data }) => { if (live) setName(data?.job_name || ''); }, () => {});
    return () => { live = false; };
  }, [jobNo, known]);
  return name;
}

// Revisions on a card: audit rows where it went back to draft after it was sent in.
export function useRevisions(cardId, key) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!cardId) { setN(0); return undefined; }
    let live = true;
    db.from('audit_log').select('before,after').eq('table_name', 'time_card').eq('card_id', cardId)
      .then(({ data }) => { if (live) setN(revisionCount(data || [])); }, () => {});
    return () => { live = false; };
  }, [cardId, key]);
  return n;
}

// "Unsent" (nothing waiting) or "Unsent: N" for this job and day.
export function UnsentText({ job, date }) {
  const f = useField();
  const n = f.queue.filter((q) => (!job || q.job === job) && (!date || q.date === date)).length;
  return <span className={`fa-unsent${n ? ' on' : ''}`}>{n ? `Unsent: ${n}` : 'Unsent'}</span>;
}

/*
 * Field time card (HeavyJob Time Card): the day's card for the picked job, touch-sized, with
 * the bottom toolbar. With no card yet: the empty grid with Add Cost Code and Add Crew.
 */
export default function FieldTimeCard() {
  const f = useField();
  const { profile, isOffice, settings } = useSession();
  const [foreman, setForeman] = useState(null);
  const dc = useDayCard({ withFull: true, foreman });
  const [addReq, setAddReq] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [pdfOut, setPdfOut] = useState(null);
  const [warnings, setWarnings] = useState([]);
  const [groundFlag, setGroundFlag] = useState(false);
  const t = todayFn();
  const card = dc.card;
  const full = dc.full && card && dc.full.card.id === card.id ? dc.full : null;
  const revisions = useRevisions(card?.id, f.refreshKey);
  const jobNo = f.job?.job_number || '';
  const linking = useTimeCardLink(f);
  const jobName = useJobName(jobNo, f.job?.job_name || '');

  if (!f.job) return linking ? <p className="fa-muted">Loading…</p> : <NoJob title="Time Card" />;

  const request = (what) => setAddReq({ what, n: Date.now() });
  async function ensureCard(then) {
    if (card) { then?.(); return; }
    setBusy(true); setErr('');
    try { await dc.create(1); then?.(); } catch (e) { setErr(friendly(e)); }
    setBusy(false);
  }

  async function submitNow() {
    setBusy(true); setErr('');
    try { await rpc('submit_card', { p_card: card.id }); setDialog(null); f.notify('Time card sent to the office'); await dc.reload(); } catch (e) { setErr(lockAwareError(e, { locked: dc.locked, fallback: friendly })); }
    setBusy(false);
  }
  async function submit() {
    if (dc.blocked) { setErr(LOCK_MESSAGE); return; }
    if (needsGround(full.card)) { setGroundFlag(true); setErr('Pick the ground conditions before submitting.'); return; }
    let found = [];
    try {
      // The job's warning template comes from its field.job_setup row (the old setting is a fallback).
      const setup = await loadJobSetup(card.job_number, settings?.job_setup);
      const template = templateForJob(settings?.[WARN_KEY], setup ? { [card.job_number]: setup } : settings?.job_setup, card.job_number);
      found = evaluateWarnings(full.card, template, await warningContext(full.card, full, template));
    } catch { found = []; }
    if (found.length) { setWarnings(found); setDialog('warnings'); return; }
    submitNow();
  }

  function pdf() {
    try {
      const doc = dailyReportPdf([full], { payClasses: dc.refs.payClasses, questions: dc.refs.questions });
      setPdfOut(showPdf(doc, `daily_${card.job_number}_${card.work_date}.pdf`));
    } catch (e) { setErr(`Could not build the PDF: ${friendly(e)}`); }
  }

  const canDelete = card?.status === 'draft' && (card.foreman_email === profile.email || isOffice);
  const more = card ? cardMoreItems({
    card, busy, canDelete,
    onNotes: () => setDialog('notes'), onPdf: pdf, onCopy: () => setDialog('copy'), onDelete: () => setDialog('delete'),
    extra: [{ key: 'sep2', divider: true }, { key: 'diary', label: 'Diary', icon: 'book', to: '/field/diary' }, { key: 'mats', label: 'Materials & Subs', icon: 'equipment', to: '/field/materials' }],
  }) : [
    { key: 'diary', label: 'Diary', icon: 'book', to: '/field/diary' },
    { key: 'mats', label: 'Materials & Subs', icon: 'equipment', to: '/field/materials' },
  ];

  const items = [
    {
      key: 'copy', label: 'Copy/Pull Info', icon: 'copy', menu: [
        !card && { key: 'prev', label: 'Copy a previous card here', icon: 'copy', onClick: () => setDialog('prev') },
        card && { key: 'copy-to', label: 'Copy this card to another day', icon: 'copy', onClick: () => setDialog('copy') },
        { key: 'pull', label: 'Pull plant tickets', icon: 'download', disabled: !full || !dc.editable, onClick: () => setDialog('pull') },
      ],
    },
    {
      key: 'add', label: 'Add/Edit', icon: 'pluscircle', menu: [
        { key: 'col', label: 'Cost Code', icon: 'plus', disabled: card && !dc.editable, onClick: () => ensureCard(() => request('col')) },
        { key: 'emp', label: 'Employee', icon: 'user', disabled: card && !dc.editable, onClick: () => ensureCard(() => request('emp')) },
        { key: 'eq', label: 'Equipment', icon: 'equipment', disabled: card && !dc.editable, onClick: () => ensureCard(() => request('eq')) },
      ],
    },
    { key: 'reports', label: 'View Reports', icon: 'chart', to: dailyReportLink(jobNo, f.date, card?.foreman_name || dc.owner.name || '') },
    { key: 'sign', label: 'Sign Time Card', icon: 'pencil', disabled: !full, onClick: () => setDialog('sign') },
    { key: 'more', label: 'More', icon: 'more', menu: more },
  ];

  const nextShift = Math.max(0, ...(dc.cards || []).map((c) => c.shift)) + 1;
  const right = (
    <>
      <FieldMenu
        trigger={<><Icon name="timecard" size={16} />Shift {dc.shift}</>} ariaLabel={`Shift ${dc.shift}`} buttonClass="fa-shift" up
        items={[
          ...(dc.cards || []).map((c) => ({ key: `s${c.id}`, label: `Shift ${c.shift}`, icon: c.shift === dc.shift ? 'check' : undefined, onClick: () => dc.setShift(c.shift) })),
          nextShift <= 4 && { key: 'new', label: '+ New shift', onClick: async () => { try { await dc.create(nextShift); } catch (e) { setErr(friendly(e)); } } },
          card && dc.editable && { key: 'change', label: 'Change shift number', onClick: () => setDialog('shift') },
        ]}
      />
      <span className="fa-tc-meta">
        <span>Revision: {revisions}</span>
        <UnsentText job={jobNo} date={f.date} />
      </span>
    </>
  );

  const headerActions = [
    isOffice && { key: 'foreman', label: foreman ? foreman.name : 'Foreman', icon: 'user', onClick: () => setDialog('foreman') },
    { key: 'refresh', label: 'Refresh', icon: 'refresh', onClick: () => f.openRefresh() },
    { key: 'send', label: 'Send', icon: 'plane', disabled: !full || !dc.editable, onClick: () => setDialog('sign') },
  ];

  return (
    <div className="fa-page fa-timecard">
      <FieldPageHeader title={<span className="fa-tc-title" title={jobDashLabel(jobNo, jobName)}>Time Card ({jobDashLabel(jobNo, jobName)})</span>} actions={headerActions} />
      <JobNotesBanner job={jobNo} date={f.date} />
      {card && card.status !== 'draft' && <div className="fa-statusline" role="status">Status: {card.status.replace(/_/g, ' ')}{card.status === 'rejected' && card.reject_reason ? ` · ${card.reject_reason}` : ''}</div>}
      <ErrorNote error={err || dc.err} />
      <PdfReady pdf={pdfOut} onClose={() => setPdfOut(null)} />
      <div className="fa-body fa-tc-body">
        {dc.cards === null ? <p className="fa-muted">Loading…</p> : !card ? (
          <div className="fa-tc-empty" aria-label="Empty time card">
            <div className="fa-tc-corner"><DateBadge date={f.date} today={t} onClick={() => setDialog('date')} /></div>
            <button type="button" className="fa-dashed fa-add-code" disabled={busy} onClick={() => ensureCard(() => request('col'))}><Icon name="pluscircle" size={22} />Add Cost Code</button>
            <div className="fa-total-head">Total</div>
            <button type="button" className="fa-dashed fa-add-crew" disabled={busy} onClick={() => ensureCard(() => request('emp'))}><Icon name="pluscircle" size={22} />Add Crew</button>
            <div className="fa-tc-fill" />
          </div>
        ) : full ? (
          <HoursTab
            full={full} refs={dc.refs} editable={dc.editable} reload={dc.reload} reloadHeader={dc.reload} setErr={setErr}
            variant="field" addRequest={addReq} onDateClick={() => setDialog('date')}
          />
        ) : <p className="fa-muted">Loading card…</p>}
      </div>
      <FieldToolbar items={items} right={right} />

      {dialog === 'date' && <DatePopover date={f.date} today={t} onPick={f.setDate} onClose={() => setDialog(null)} />}
      {dialog === 'foreman' && (
        <SelectForemanModal onClose={() => setDialog(null)} onPick={(r) => {
          setDialog(null);
          if (!r.email) { setErr(`${r.name || 'This foreman'} has no login, so their cards are kept on the desktop Time Cards page.`); return; }
          setForeman({ email: r.email, name: r.name || `${r.first_name} ${r.last_name}`.trim() });
        }} />
      )}
      {dialog === 'sign' && full && (
        <FieldSheet title="Sign Time Card" onClose={() => setDialog(null)} side="bottom"
          actions={dc.editable ? <button type="button" className="fa-btn primary" disabled={busy || dc.blocked} onClick={submit}>Submit</button> : null}>
          {'ground_conditions' in full.card && <p><GroundConditions card={full.card} editable={dc.editable} onSaved={dc.reload} setErr={setErr} flagged={groundFlag} /></p>}
          <SignoffTab full={full} refs={dc.refs} editable={dc.editable} setErr={setErr} />
          <ErrorNote error={err} />
        </FieldSheet>
      )}
      {dialog === 'warnings' && (
        <Modal title="Time Card Warnings" onClose={() => setDialog(null)}>
          <ul className="tc-warn-list" aria-label="Time card warnings">{warnings.map((w) => <li key={w.key}><Icon name="alert" size={13} /> {w.message}</li>)}</ul>
          <p>Submit anyway?</p>
          <div className="actions"><button className="btn primary" disabled={busy} onClick={submitNow}>Submit anyway</button><button className="btn" onClick={() => setDialog(null)}>Cancel</button></div>
        </Modal>
      )}
      {dialog === 'notes' && full && <Modal title="Cost code notes" onClose={() => setDialog(null)} wide><ProductionTab full={full} refs={dc.refs} editable={dc.editable} reload={dc.reload} reloadHeader={dc.reload} setErr={setErr} isOffice={isOffice} profile={profile} settings={settings} /></Modal>}
      {dialog === 'copy' && card && <CopyDialog card={card} onClose={() => setDialog(null)} onDone={() => { setDialog(null); f.notify('Copied. The new card is on that day.'); }} />}
      {dialog === 'prev' && <CopyPrevious owner={dc.owner} date={f.date} onClose={() => setDialog(null)} onDone={async () => { setDialog(null); await dc.reload(); }} />}
      {dialog === 'pull' && full && <PullTickets full={full} onClose={() => setDialog(null)} onAdded={dc.reload} />}
      {dialog === 'shift' && card && <ShiftDialog card={card} onClose={() => setDialog(null)} onSaved={async () => { setDialog(null); await dc.reload(); }} />}
      {dialog === 'delete' && card && (
        <Modal title="Delete this draft?" onClose={() => setDialog(null)}>
          <p>This removes the card and everything on it. It cannot be undone.</p>
          <div className="actions">
            <button className="btn danger" onClick={async () => { try { must(await db.from('time_card').delete().eq('id', card.id)); setDialog(null); await dc.reload(); } catch (e) { setErr(lockAwareError(e, { locked: dc.locked, fallback: friendly })); } }}>Delete card</button>
            <button className="btn" onClick={() => setDialog(null)}>Cancel</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

// Copy one of the foreman's recent cards onto the Field App day (copy_card, as Copy Previous).
function CopyPrevious({ owner, date, onClose, onDone }) {
  const [rows, setRows] = useState(null);
  const [src, setSrc] = useState('');
  const [withHours, setWithHours] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    db.from('time_card').select('id,job_number,job_name,work_date,shift').eq('foreman_email', owner.email)
      .lt('work_date', date).gte('work_date', addDays(date, -60)).order('work_date', { ascending: false }).limit(15)
      .then(({ data }) => setRows(data || []), () => setRows([]));
  }, [owner.email, date]);
  async function go() {
    try { await rpc('copy_card', { p_source: src, p_work_date: date, p_include_hours: withHours }); onDone(); } catch (e) { setErr(friendly(e)); }
  }
  return (
    <Modal title="Copy a previous card here" onClose={onClose}>
      {rows === null ? <p className="muted">Loading…</p> : rows.length === 0 ? <p className="muted">No cards in the last 60 days.</p> : (
        <div className="tc-copy-list" role="radiogroup" aria-label="Card to copy">
          {rows.map((r) => (
            <label key={r.id} className={`tc-copy-row ${src === r.id ? 'on' : ''}`}>
              <input type="radio" name="fa-copy" checked={src === r.id} onChange={() => setSrc(r.id)} />
              <span>{r.work_date} · {r.job_number} {r.job_name}{r.shift > 1 ? ` · Shift ${r.shift}` : ''}</span>
            </label>
          ))}
        </div>
      )}
      <label className="check"><input type="checkbox" checked={withHours} onChange={(e) => setWithHours(e.target.checked)} /> Copy hours too</label>
      <ErrorNote error={err} />
      <div className="actions"><button className="btn primary" disabled={!src} onClick={go}>Copy</button><button className="btn" onClick={onClose}>Cancel</button></div>
    </Modal>
  );
}

