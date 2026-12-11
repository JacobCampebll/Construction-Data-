import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { db, must, rpc, friendly } from '../lib/supabase.js';
import { useSession } from '../lib/session.jsx';
import { loadCard } from '../lib/cards.js';
import { dailyReportPdf, showPdf } from '../lib/pdf.js';
import { niceTime, addDays, longDateTime } from '../lib/dates.js';
import { actorName, byLine, isRealEmail } from '../lib/people.js';
import { rememberJob } from '../lib/quantities.js';
import { Modal, ErrorNote, PdfReady } from '../components/ui.jsx';
import HoursTab from './card/HoursTab.jsx';
import ProductionTab from './card/ProductionTab.jsx';
import MaterialsTab from './card/MaterialsTab.jsx';
import DiaryTab from './card/DiaryTab.jsx';
import SignoffTab from './card/SignoffTab.jsx';
import { Section, ActivitySection, ContactCard } from './card/CardSections.jsx';
import { useWorkspace } from './timecards/context.js';
import Icon from '../components/hj/Icon.jsx';
import MenuButton from '../components/hj/MenuButton.jsx';
import { RejectButton, ReviseButton } from '../components/hj/Buttons.jsx';
import { Spinner } from '../components/hj/Feedback.jsx';
import { JobNotesBanner } from './JobSetup.jsx';
import { useMyCapabilities } from '../lib/capabilities.js';
import { stageView, GROUND_CONDITIONS, needsGround } from '../lib/fieldOps.js';
import { cardTitleDate, headerStatusLines, signoffFlags, signoffBadge, productionLink } from '../lib/timecards.js';
import { isLocked, lockBlocks, lockAwareError, LOCK_MESSAGE, PAYROLL_LOCK_KEY } from '../lib/payrollLock.js';
import { loadJobSetup } from './setup/jobData.js';
import { WARN_KEY, templateForJob, evaluateWarnings } from '../lib/cardWarnings.js';

export async function loadRefs(job) {
  const q = (p) => p.then(must);
  const [employees, payClasses, equipment, costCodes, hourCodes, materials, vendors, questions, changeOrders] = await Promise.all([
    q(db.from('employee').select('id,employee_no,first_name,last_name,pay_class_id,active').order('last_name').order('first_name')),
    q(db.from('pay_class').select('id,code,description').eq('active', true).order('code')),
    q(db.from('equipment').select('id,equipment_no,description,default_operator_id,active').order('equipment_no')),
    q(db.from('cost_code').select('id,code,description,unit,budget_qty,budget_hours').eq('job_number', job).eq('active', true).order('code')),
    q(db.from('hour_code').select('id,code,description').eq('active', true).order('sort')),
    q(db.from('material').select('id,code,description,unit,cost_type,default_vendor_id').eq('active', true).order('description')),
    q(db.from('vendor').select('id,vendor_no,name').eq('active', true).order('name')),
    q(db.from('signoff_question').select('id,prompt,sort,answer_type').eq('active', true).order('sort')),
    q(db.from('change_order').select('id,co_number,title,status').eq('job_number', job).order('co_number')),
  ]);
  return { employees, payClasses, equipment, costCodes, hourCodes, materials, vendors, questions, changeOrders };
}

// Display names for the people on a card's workflow lines. The office can read every
// user; a foreman only sees their own row, so the rest fall back to the email's name part.
const PEOPLE_FIELDS = ['submitted_by', 'approved_by', 'rejected_by', 'created_by', 'super_approved_by', 'pm_approved_by', 'accounting_reviewed_by', 'foreman_email'];
async function loadNames(card) {
  // Test and placeholder addresses never become names on the card (see isRealEmail).
  const emails = [...new Set(PEOPLE_FIELDS.map((f) => card?.[f]).filter((v) => isRealEmail(v)))];
  if (!emails.length) return {};
  const { data } = await db.from('app_user').select('email,display_name').in('email', emails);
  return Object.fromEntries((data || []).filter((u) => u.display_name).map((u) => [u.email, u.display_name]));
}

// Who may type on a card. Only drafts and rejected cards are editable, by their foreman or
// the office; submitted, approved and sent cards are read-only for everyone until Revise.
export function cardEditable(card, { isOffice = false, mine = false } = {}) {
  return !!card && ['draft', 'rejected'].includes(card.status) && (isOffice || mine);
}


export default function CardEdit() {
  const { id } = useParams();
  const nav = useNavigate();
  const { profile, isOffice, isAdmin, settings } = useSession();
  const [full, setFull] = useState(null);
  const [refs, setRefs] = useState(null);
  const { refreshList } = useWorkspace();
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState(null);
  const [pdfOut, setPdfOut] = useState(null);
  const [names, setNames] = useState({});
  const [groundFlag, setGroundFlag] = useState(false);
  const [warnings, setWarnings] = useState([]);
  const me = useMyCapabilities();

  const reload = useCallback(async () => {
    try {
      const f = await loadCard(id);
      if (!f) {
        const { data: gone } = await db.from('audit_log').select('at,actor,before').eq('table_name', 'time_card').eq('action', 'delete').eq('card_id', id).order('at', { ascending: false }).limit(1);
        const g = gone?.[0];
        setErr(g
          ? `This card was deleted${g.before?.job_number ? ` (${g.before.job_number}, ${g.before.work_date}, ${g.before.foreman_name || ''})` : ''} on ${niceTime(g.at)}${g.actor ? ` by ${actorName(g.actor)}` : ''}.`
          : 'Card not found, or you do not have access to it.');
        return;
      }
      setFull(f);
    } catch (e) { setErr(friendly(e)); }
  }, [id]);

  // refresh only the card header (status can change when hours are edited)
  const reloadHeader = useCallback(async () => {
    const { data } = await db.from('time_card').select('*').eq('id', id).maybeSingle();
    if (data) setFull((f) => ({ ...f, card: data }));
  }, [id]);

  useEffect(() => { reload(); }, [reload]);
  const nameKey = PEOPLE_FIELDS.map((f) => full?.card?.[f] || '').join('|');
  useEffect(() => {
    if (full?.card) loadNames(full.card).then(setNames, () => setNames({}));
  }, [nameKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (full?.card.job_number) {
      rememberJob(full.card.job_number);
      loadRefs(full.card.job_number).then(setRefs, (e) => setErr(friendly(e)));
    }
  }, [full?.card.job_number]);

  if (err && !full) return <div className="page"><ErrorNote error={err} /><Link to="/">Back</Link></div>;
  if (!full || !refs) return <div className="loading"><Spinner label="Loading card" /></div>;

  const { card } = full;
  const mine = card.foreman_email === profile.email;
  // Payroll lock (Preferences): enforced by the database. For everyone but admins the card still
  // opens and nothing on it can change; admins override, so the browser only shows the banner.
  const locked = isLocked(settings?.[PAYROLL_LOCK_KEY], card.work_date);
  const blocked = lockBlocks(settings?.[PAYROLL_LOCK_KEY], card.work_date, { isAdmin });
  const editable = cardEditable(card, { isOffice, mine }) && !blocked;
  const canSubmit = ['draft', 'rejected'].includes(card.status) && (isOffice || mine);
  const canApprove = isOffice && card.status === 'submitted';
  // Reject only shows where it works: submitted or approved cards, for the office.
  const canReject = isOffice && ['submitted', 'approved'].includes(card.status);
  const canRevise = card.status !== 'draft' && (
    (card.status === 'sent_to_payroll' && isAdmin) ||
    (card.status !== 'sent_to_payroll' && isOffice) ||
    (mine && ['submitted', 'rejected'].includes(card.status))
  );
  const canDelete = card.status === 'draft' && (mine || isAdmin);

  async function act(fn, after) {
    setBusy(true); setErr('');
    try { await fn(); await (after ? after() : reload()); refreshList(); }
    catch (e) { setErr(lockAwareError(e, { locked, fallback: friendly })); }
    setBusy(false);
  }

  function pdf() {
    setErr('');
    try {
      const doc = dailyReportPdf([full], { payClasses: refs.payClasses, questions: refs.questions });
      setPdfOut(showPdf(doc, `daily_${card.job_number}_${card.work_date}_${card.foreman_name.replace(/\W+/g, '_')}.pdf`));
    } catch (e) { setErr(`Could not build the PDF: ${friendly(e)}`); }
  }

  const ctx = { full, refs, editable, reload, reloadHeader, setErr, isOffice, profile, settings };

  const statusLines = headerStatusLines(card, names);
  const signFlags = signoffFlags(full.emps, refs.questions, full.signs);
  const setStage = (s, on) => act(async () => must(await db.from('time_card')
    .update({ [s.by]: on ? me.email : null, [s.at]: on ? new Date().toISOString() : null }).eq('id', card.id)), reloadHeader);
  const stageItems = stageView(card, me).filter((s) => s.canClear).map((s) => (
    { key: `clear-${s.key}`, label: `Clear ${s.label} sign-off`, icon: 'x', disabled: busy, onClick: () => setStage(s, false) }
  ));
  // HeavyJob's More Actions holds Analyze Production; Allen extras follow a divider.
  const moreItems = cardMoreItems({ card, busy, stageItems, canDelete, onNotes: () => setDialog('notes'), onPdf: pdf, onCopy: () => setDialog('copy'), onDelete: () => setDialog('delete') });

  const submitNow = () => act(() => rpc('submit_card', { p_card: card.id }), async () => { setDialog(null); await reload(); });
  // Submit: ground conditions first, then the job's Time Card Warnings template; any Warn asks first.
  async function submit() {
    if (blocked) { setErr(LOCK_MESSAGE); return; }
    if (needsGround(card)) { setGroundFlag(true); setErr('Pick the ground conditions before submitting.'); return; }
    let found = [];
    try {
      // The job's warning template comes from its field.job_setup row (the old setting is a fallback).
      const setup = await loadJobSetup(card.job_number, settings?.job_setup);
      const template = templateForJob(settings?.[WARN_KEY], setup ? { [card.job_number]: setup } : settings?.job_setup, card.job_number);
      found = evaluateWarnings(card, template, await warningContext(card, full, template));
    } catch { found = []; }
    if (found.length) { setWarnings(found); setDialog('warnings'); return; }
    submitNow();
  }
  const approve = () => act(() => rpc('approve_card', { p_card: card.id }));
  // Approve, then open the next card waiting for approval (newest first).
  const approveNext = () => act(async () => {
    await rpc('approve_card', { p_card: card.id });
    const { data } = await db.from('time_card').select('id').eq('status', 'submitted').neq('id', card.id)
      .order('work_date', { ascending: false }).limit(1);
    if (data?.[0]) nav(`/card/${data[0].id}`);
  });

  return (
    <div className={`card-page tc-card${editable ? '' : ' tc-readonly'}`}>
      <Link className="tc-phone-back" to={isOffice && !mine ? '/cards' : '/'}><Icon name="back" size={12} /> Back to time cards</Link>
      <section className="tc-panel tc-head" aria-label="Card header">
        <div className="tc-head-main">
          <h1 className="tc-date-title">{cardTitleDate(card.work_date)}</h1>
          <div className="tc-head-status">
            <ul className="tc-status-lines" aria-label="Card status">
              {statusLines.map((l) => (
                <li key={l.kind}>
                  <HeaderIcons kind={l.kind} reviewed={Boolean(card.accounting_reviewed_at)} />
                  <span className="tc-status-text">{l.text}</span>
                  {l.at && <span className="tc-status-when">{longDateTime(l.at)}</span>}
                </li>
              ))}
            </ul>
            {'ground_conditions' in card && (
              <div className="tc-head-meta">
                <GroundConditions card={card} editable={editable} onSaved={reloadHeader} setErr={setErr} flagged={groundFlag} />
              </div>
            )}
          </div>
          <StageLines card={card} me={me} names={names} />
        </div>
        <div className="tc-head-actions">
          <MenuButton label="More Actions" items={moreItems} variant="link" />
          {canSubmit && <button className="btn primary" disabled={busy || blocked} title={locked ? LOCK_MESSAGE : undefined} onClick={submit}>Submit</button>}
          {canApprove && <ApproveButton disabled={busy || blocked} onApprove={approve} onApproveNext={approveNext} />}
          <StageButtons card={card} me={me} busy={busy} onSet={(st) => setStage(st, true)} />
          {canReject && <RejectButton disabled={busy} title="Send back to the foreman with a reason" onClick={() => setDialog('reject')} />}
          {canRevise && <ReviseButton disabled={busy || blocked} onClick={() => setDialog('revise')} />}
        </div>
      </section>

      {locked && <div className="banner warn tc-locked" role="status"><Icon name="ban" size={13} /> {LOCK_MESSAGE}{!blocked && <span className="tc-lock-override"> · Admin override: you can still change this card.</span>}</div>}
      <JobNotesBanner job={card.job_number} date={card.work_date} />
      {card.status === 'rejected' && card.reject_reason && (
        <div className="banner bad">{byLine('Rejected', card.rejected_by, names)} {niceTime(card.rejected_at)}: <b>{card.reject_reason}</b></div>
      )}
      <ErrorNote error={err} />
      <PdfReady pdf={pdfOut} onClose={() => setPdfOut(null)} />

      {/* HeavyJob: the read-only grid is a bare white sheet under the header; drafts keep a thin heading. */}
      {editable
        ? <Section title="Hours & Production" className="tc-grid-panel"><HoursTab {...ctx} /></Section>
        : <section className="tc-grid-sheet" aria-label="Hours"><HoursTab {...ctx} /></section>}
      <Section title="Materials and Subcontract Items"><MaterialsTab {...ctx} /></Section>
      <Section title="Diary and Photos" collapsible defaultOpen={false}><DiaryTab {...ctx} /></Section>
      {/* Allen extra. Drafts open it and count what is missing; read-only cards keep it closed and quiet. */}
      <Section
        title="Sign-off" collapsible defaultOpen={editable && signFlags.no + signFlags.missing > 0}
        badge={(editable && signoffBadge(signFlags)) || undefined}
        summary={!editable && signFlags.missing === 0 && refs.questions.length > 0 && full.emps.length > 0 ? 'All sign-offs answered' : undefined}
        className={editable && signFlags.no ? 'attention' : ''}
      >
        <SignoffTab {...ctx} />
      </Section>
      <div className="tc-lower-pair">
        <ActivitySection full={full} names={names} isOffice={isOffice} />
        <ContactCard card={card} />
      </div>

      {dialog === 'reject' && <RejectDialog onClose={() => setDialog(null)} onReject={(reason) => act(() => rpc('reject_card', { p_card: card.id, p_reason: reason }), async () => { setDialog(null); await reload(); })} />}
      {dialog === 'revise' && (
        <Modal title="Revise this card?" onClose={() => setDialog(null)}>
          <p>Revise this card? It goes back to the foreman as a draft and approvals are cleared.</p>
          <div className="actions">
            <button className="btn primary" disabled={busy} onClick={() => act(() => rpc('revise_card', { p_card: card.id }), async () => { setDialog(null); await reload(); })}>Revise</button>
            <button className="btn" onClick={() => setDialog(null)}>Cancel</button>
          </div>
        </Modal>
      )}
      {dialog === 'warnings' && (
        <Modal title="Time Card Warnings" onClose={() => setDialog(null)}>
          <ul className="tc-warn-list" aria-label="Time card warnings">
            {warnings.map((w) => <li key={w.key}><Icon name="alert" size={13} /> {w.message}</li>)}
          </ul>
          <p>Submit anyway?</p>
          <div className="actions">
            <button className="btn primary" disabled={busy} onClick={submitNow}>Submit anyway</button>
            <button className="btn" onClick={() => setDialog(null)}>Cancel</button>
          </div>
        </Modal>
      )}
      {dialog === 'notes' && (
        <Modal title="Cost code notes" onClose={() => setDialog(null)} wide>
          <ProductionTab {...ctx} />
        </Modal>
      )}
      {dialog === 'copy' && <CopyDialog card={card} onClose={() => setDialog(null)} onDone={(newId) => { setDialog(null); nav(`/card/${newId}`); }} />}
      {dialog === 'delete' && (
        <Modal title="Delete this draft?" onClose={() => setDialog(null)}>
          <p>This removes the card and everything on it. It cannot be undone.</p>
          <div className="actions">
            <button className="btn danger" onClick={() => act(async () => must(await db.from('time_card').delete().eq('id', card.id)), async () => nav(isOffice ? '/cards' : '/'))}>Delete card</button>
            <button className="btn" onClick={() => setDialog(null)}>Cancel</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

// The card's More Actions menu, shared by the card page and the Field App time card.
export function cardMoreItems({ card, busy = false, stageItems = [], canDelete = false, onNotes, onPdf, onCopy, onDelete, extra = [] }) {
  return [
    { key: 'analyze', label: 'Analyze Production', icon: 'chart', to: productionLink(card) },
    { key: 'notes', label: 'Cost code notes', icon: 'editdoc', onClick: onNotes },
    { key: 'sep', divider: true },
    { key: 'pdf', label: 'Daily report PDF', icon: 'print', onClick: onPdf },
    { key: 'copy', label: 'Copy to another day', icon: 'copy', onClick: onCopy },
    ...stageItems,
    canDelete && { key: 'delete', label: 'Delete', icon: 'trash', danger: true, disabled: busy, title: 'Delete this draft', onClick: onDelete },
    ...extra,
  ].filter(Boolean);
}

/*
 * What the warning rules need beyond the loaded card (FB-WARN). Only the rules set to Warn read
 * anything; a refused or missing table leaves that piece out, so its rule stays quiet.
 */
export async function warningContext(card, full, template) {
  const r = template?.rules || {};
  const on = (k) => r[k]?.level === 'warn';
  const ctx = { cols: full.cols, emps: full.emps, eqs: full.eqs, hours: full.hours };
  const soft = async (q) => { try { const res = await q; return res.error ? null : res.data || []; } catch { return null; } };
  const jobs = [];
  if (on('safety_meeting')) {
    jobs.push(soft(db.from('safety_meeting').select('id').eq('job_number', card.job_number).eq('meeting_date', card.work_date).limit(1))
      .then((rows) => { if (rows) ctx.safetyMeeting = rows.length > 0; }));
  }
  if (on('jha')) {
    jobs.push(soft(db.from('safety_form').select('id').eq('kind', 'jsa').eq('job_number', card.job_number).eq('work_date', card.work_date).limit(1))
      .then((rows) => { if (rows) ctx.jha = rows.length > 0; }));
  }
  if (on('equip_inspection') && (full.eqs || []).length) {
    jobs.push(soft(db.from('pre_trip_inspection').select('equipment_id').eq('work_date', card.work_date).in('equipment_id', full.eqs.map((q) => q.equipment_id).filter(Boolean)))
      .then((rows) => { if (rows) ctx.inspected = new Set(rows.map((x) => x.equipment_id)); }));
  }
  if (on('over_100')) {
    jobs.push(soft(db.from('v_cost_code_progress').select('code,pct_complete').eq('job_number', card.job_number))
      .then((rows) => { if (rows) ctx.progress = Object.fromEntries(rows.map((x) => [x.code, x])); }));
  }
  await Promise.all(jobs);
  return ctx;
}

// Ground conditions for the day, inline in the header; Submit asks for it.
export function GroundConditions({ card, editable, onSaved, setErr, flagged = false }) {
  if (!('ground_conditions' in card)) return null;
  const v = card.ground_conditions || '';
  const opts = GROUND_CONDITIONS.includes(v) || !v ? GROUND_CONDITIONS : [v, ...GROUND_CONDITIONS];
  async function save(next) {
    const { error } = await db.from('time_card').update({ ground_conditions: next || null }).eq('id', card.id);
    if (error) setErr(lockAwareError(error, { fallback: friendly })); else { setErr(''); onSaved(); }
  }
  return (
    <span className="tc-ground">
      {editable ? (
        <label>Ground:
          <select value={v} aria-label="Ground conditions" onChange={(e) => save(e.target.value)} className={!v && flagged ? 'needs' : ''}>
            <option value="">Pick…</option>
            {opts.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        </label>
      ) : <span>Ground: {v || 'Not recorded'}</span>}
    </span>
  );
}

const STAGE_STATUSES = ['submitted', 'approved', 'sent_to_payroll'];

// Superintendent / PM / Accounting sign-offs that are done, in a small list under the
// main status lines. Nothing renders until at least one is done.
export function StageLines({ card, me, names = {} }) {
  if (!STAGE_STATUSES.includes(card.status)) return null;
  const done = stageView(card, me).filter((s) => s.done);
  if (!done.length) return null;
  return (
    <ul className="tc-stage-lines" aria-label="Sign-offs">
      {done.map((s) => (
        <li key={`stage-${s.key}`} className="tc-status-stage">
          <Icon name="check" size={12} />
          <span>{byLine(s.key === 'accounting' ? 'Accounting reviewed' : `${s.label} approved`, s.who, names)}</span>
          {s.when && <span className="tc-status-when">{longDateTime(s.when)}</span>}
        </li>
      ))}
    </ul>
  );
}

// Icons before a header status line, in HeavyJob's pairs: plane (submitted),
// check + ring (approved; the ring fills once accounting reviewed), $ (sent), x (rejected).
export function HeaderIcons({ kind, reviewed = false }) {
  if (kind === 'approved') {
    return (
      <span className="tc-status-icons st-approved" aria-hidden="true">
        <Icon name="checkcircle" size={14} /><Icon name={reviewed ? 'checkcirclefill' : 'ring'} size={14} />
      </span>
    );
  }
  const [name, cls] = {
    submitted: ['plane', 'st-submitted-dark'], sent: ['dollar', 'st-sent-dark'], rejected: ['x', 'st-rejected'], pending: ['circle', 'st-draft'],
  }[kind] || ['circle', 'st-draft'];
  return <span className={`tc-status-icons ${cls}`} aria-hidden="true"><Icon name={name} size={14} /></span>;
}

// Green "✔ Approve ▾" split button: the main part approves; the caret offers
// "Approve & open next submitted card".
export function ApproveButton({ disabled, onApprove, onApproveNext }) {
  return (
    <span className="tc-approve-split">
      <button type="button" className="btn hj-btn approve" disabled={disabled} onClick={onApprove}><Icon name="check" size={13} />Approve</button>
      <MenuButton
        label="" className="tc-approve-caret" variant="approve" ariaLabel="Approve options"
        items={[
          { key: 'approve', label: 'Approve', icon: 'check', disabled, onClick: onApprove },
          { key: 'approve-next', label: 'Approve & open next submitted card', icon: 'right', disabled, onClick: onApproveNext },
        ]}
      />
    </span>
  );
}

// Small outlined buttons for the open stages this user can sign, beside Revise.
export function StageButtons({ card, me, busy, onSet }) {
  if (!STAGE_STATUSES.includes(card.status)) return null;
  return stageView(card, me).filter((s) => s.canSet).map((s) => (
    <button key={s.key} type="button" className="btn hj-btn outline small tc-stage-btn" disabled={busy} onClick={() => onSet(s)}>{s.verb}</button>
  ));
}

export function RejectDialog({ onClose, onReject }) {
  const [reason, setReason] = useState('');
  return (
    <Modal title="Reject card" onClose={onClose}>
      <label>Reason (the foreman sees this)
        <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
      </label>
      <div className="actions">
        <button className="btn danger" disabled={!reason.trim()} onClick={() => onReject(reason.trim())}>Reject</button>
        <button className="btn" onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  );
}

export function CopyDialog({ card, onClose, onDone }) {
  const [date, setDate] = useState(addDays(card.work_date, 1));
  const [withHours, setWithHours] = useState(false);
  const [err, setErr] = useState('');
  async function go() {
    try { onDone(await rpc('copy_card', { p_source: card.id, p_work_date: date, p_include_hours: withHours })); }
    catch (e) { setErr(friendly(e)); }
  }
  return (
    <Modal title="Copy card" onClose={onClose}>
      <p className="muted small">Starts a new draft with the same crew, equipment and cost codes.</p>
      <label>New work date<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <label className="check"><input type="checkbox" checked={withHours} onChange={(e) => setWithHours(e.target.checked)} /> Copy hours too</label>
      <ErrorNote error={err} />
      <div className="actions"><button className="btn primary" onClick={go}>Copy</button><button className="btn" onClick={onClose}>Cancel</button></div>
    </Modal>
  );
}
