import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { db, must, rpc, friendly } from '../lib/supabase.js';
import { useSession } from '../lib/session.jsx';
import { loadCard } from '../lib/cards.js';
import { dailyReportPdf, showPdf } from '../lib/pdf.js';
import { niceTime, addDays, longDateTime } from '../lib/dates.js';
import { personName, actorName } from '../lib/people.js';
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
import StatusIcon from '../components/hj/StatusIcon.jsx';
import MenuButton from '../components/hj/MenuButton.jsx';
import { RejectButton, ReviseButton } from '../components/hj/Buttons.jsx';
import { Spinner } from '../components/hj/Feedback.jsx';
import { JobNotesBanner } from './JobSetup.jsx';
import { useMyCapabilities } from '../lib/capabilities.js';
import { stageView, GROUND_CONDITIONS, needsGround } from '../lib/fieldOps.js';
import { cardTitleDate, headerStatusLines, signoffFlags, signoffBadge, productionLink } from '../lib/timecards.js';

async function loadRefs(job) {
  const q = (p) => p.then(must);
  const [employees, payClasses, equipment, costCodes, hourCodes, materials, vendors, questions, changeOrders] = await Promise.all([
    q(db.from('employee').select('id,employee_no,first_name,last_name,pay_class_id,active').order('last_name').order('first_name')),
    q(db.from('pay_class').select('id,code,description').eq('active', true).order('code')),
    q(db.from('equipment').select('id,equipment_no,description,default_operator_id,active').order('equipment_no')),
    q(db.from('cost_code').select('id,code,description,unit,budget_qty,budget_hours').eq('job_number', job).eq('active', true).order('code')),
    q(db.from('hour_code').select('id,code,description').eq('active', true).order('sort')),
    q(db.from('material').select('id,code,description,unit,cost_type,default_vendor_id').eq('active', true).order('description')),
    q(db.from('vendor').select('id,vendor_no,name').eq('active', true).order('name')),
    q(db.from('signoff_question').select('id,prompt,sort').eq('active', true).order('sort')),
    q(db.from('change_order').select('id,co_number,title,status').eq('job_number', job).order('co_number')),
  ]);
  return { employees, payClasses, equipment, costCodes, hourCodes, materials, vendors, questions, changeOrders };
}

// Display names for the people on a card's workflow lines. The office can read every
// user; a foreman only sees their own row, so the rest fall back to the email's name part.
const PEOPLE_FIELDS = ['submitted_by', 'approved_by', 'rejected_by', 'created_by', 'super_approved_by', 'pm_approved_by', 'accounting_reviewed_by', 'foreman_email'];
async function loadNames(card) {
  const emails = [...new Set(PEOPLE_FIELDS.map((f) => card?.[f]).filter((v) => v && String(v).includes('@')))];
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
  const editable = cardEditable(card, { isOffice, mine });
  const canSubmit = ['draft', 'rejected'].includes(card.status) && (isOffice || mine);
  const canApprove = isOffice && card.status === 'submitted';
  const canReject = isOffice && ['submitted', 'approved'].includes(card.status);
  const rejectWhy = {
    draft: 'Not submitted yet. A card can be rejected once the foreman submits it.',
    rejected: 'Already rejected. Waiting for the foreman to fix it and submit again.',
    sent_to_payroll: 'Already sent to payroll. An admin can use Revise to reopen it.',
  }[card.status];
  const canRevise = card.status !== 'draft' && (
    (card.status === 'sent_to_payroll' && isAdmin) ||
    (card.status !== 'sent_to_payroll' && isOffice) ||
    (mine && ['submitted', 'rejected'].includes(card.status))
  );
  const canDelete = card.status === 'draft' && (mine || isAdmin);

  async function act(fn, after) {
    setBusy(true); setErr('');
    try { await fn(); await (after ? after() : reload()); refreshList(); }
    catch (e) { setErr(friendly(e)); }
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
  const moreItems = [
    ...stageItems,
    { key: 'analyze', label: 'Analyze Production', icon: 'chart', to: productionLink(card) },
    { key: 'pdf', label: 'Daily report PDF', icon: 'print', onClick: pdf },
    { key: 'copy', label: 'Copy to another day', icon: 'copy', onClick: () => setDialog('copy') },
    {
      key: 'delete', label: 'Delete', icon: 'trash', danger: true, disabled: busy || !canDelete,
      title: canDelete ? 'Delete this draft' : 'Only a draft can be deleted, by its foreman or an admin.',
      onClick: () => setDialog('delete'),
    },
  ];

  return (
    <div className={`card-page tc-card${editable ? '' : ' tc-readonly'}`}>
      <Link className="tc-phone-back" to={isOffice && !mine ? '/cards' : '/'}><Icon name="back" size={12} /> Back to time cards</Link>
      <section className="tc-panel tc-head" aria-label="Card header">
        <div className="tc-head-main">
          <h1 className="tc-date-title">{cardTitleDate(card.work_date)}</h1>
          <div className="tc-head-job"><Icon name="jobs" size={13} /> <b>{card.job_number}</b> {card.job_name}</div>
          <div className="tc-head-meta">
            <Icon name="user" size={12} /> {card.foreman_name} · Shift {card.shift}
            <GroundConditions card={card} editable={editable} onSaved={reloadHeader} setErr={setErr} flagged={groundFlag} />
          </div>
          <ul className="tc-status-lines" aria-label="Card status">
            {statusLines.map((l, i) => (
              <li key={l.kind} className={i === 0 ? 'tc-status-first' : ''}>
                <StatusIcon status={l.status} label={false} />
                {i === 0 ? <b>{l.text}</b> : <span>{l.text}</span>}
                {l.at && <span className="tc-status-when">{longDateTime(l.at)}</span>}
              </li>
            ))}
            <StageLines card={card} me={me} names={names} />
          </ul>
        </div>
        <div className="tc-head-actions">
          {canSubmit && <button className="btn primary" disabled={busy} onClick={() => { if (needsGround(card)) { setGroundFlag(true); setErr('Pick the ground conditions before submitting.'); } else act(() => rpc('submit_card', { p_card: card.id })); }}>Submit</button>}
          {canApprove && <button className="btn primary" disabled={busy} onClick={() => act(() => rpc('approve_card', { p_card: card.id }))}>Approve</button>}
          <StageButtons card={card} me={me} busy={busy} onSet={(st) => setStage(st, true)} />
          <MenuButton label="More Actions" items={moreItems} variant="link" />
          {isOffice && (
            <RejectButton disabled={busy || !canReject} title={canReject ? 'Send back to the foreman with a reason' : rejectWhy} onClick={() => setDialog('reject')} />
          )}
          {canRevise && <ReviseButton disabled={busy} onClick={() => setDialog('revise')} />}
        </div>
      </section>

      <JobNotesBanner job={card.job_number} date={card.work_date} />
      {card.status === 'rejected' && card.reject_reason && (
        <div className="banner bad">Rejected by {personName(card.rejected_by, names)} {niceTime(card.rejected_at)}: <b>{card.reject_reason}</b></div>
      )}
      {isOffice && !canReject && rejectWhy && <p className="muted small">Reject: {rejectWhy}</p>}
      <ErrorNote error={err} />
      <PdfReady pdf={pdfOut} onClose={() => setPdfOut(null)} />

      <Section title="Hours & Production" className="tc-grid-panel">
        <HoursTab {...ctx} />
        <details className="tc-prod-notes">
          <summary>Cost code notes and budget progress</summary>
          <ProductionTab {...ctx} />
        </details>
      </Section>
      <Section title="Materials and Subcontract Items"><MaterialsTab {...ctx} /></Section>
      <Section title="Diary and Photos" collapsible defaultOpen={false}><DiaryTab {...ctx} /></Section>
      <Section
        title="Sign-off" collapsible defaultOpen={signFlags.no + signFlags.missing > 0}
        badge={signoffBadge(signFlags) || undefined} className={signFlags.no ? 'attention' : ''}
      >
        <SignoffTab {...ctx} />
      </Section>
      <div className="tc-lower-pair">
        <ActivitySection full={full} names={names} />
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

// Ground conditions for the day, inline in the header; Submit asks for it.
export function GroundConditions({ card, editable, onSaved, setErr, flagged = false }) {
  if (!('ground_conditions' in card)) return null;
  const v = card.ground_conditions || '';
  const opts = GROUND_CONDITIONS.includes(v) || !v ? GROUND_CONDITIONS : [v, ...GROUND_CONDITIONS];
  async function save(next) {
    const { error } = await db.from('time_card').update({ ground_conditions: next || null }).eq('id', card.id);
    if (error) setErr(friendly(error)); else { setErr(''); onSaved(); }
  }
  return (
    <span className="tc-ground">
      <span aria-hidden="true">·</span>
      {editable ? (
        <label>Ground
          <select value={v} aria-label="Ground conditions" onChange={(e) => save(e.target.value)} className={!v && flagged ? 'needs' : ''}>
            <option value="">Pick…</option>
            {opts.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        </label>
      ) : <span>Ground: <b>{v || 'Not recorded'}</b></span>}
    </span>
  );
}

const STAGE_STATUSES = ['submitted', 'approved', 'sent_to_payroll'];

// Superintendent / PM / Accounting sign-offs that are done, as extra header status lines.
export function StageLines({ card, me, names = {} }) {
  if (!STAGE_STATUSES.includes(card.status)) return null;
  return stageView(card, me).filter((s) => s.done).map((s) => (
    <li key={`stage-${s.key}`} className="tc-status-stage">
      <Icon name="check" size={12} />
      <span>{s.key === 'accounting' ? 'Accounting reviewed' : `${s.label} approved`} by {personName(s.who, names)}</span>
      {s.when && <span className="tc-status-when">{longDateTime(s.when)}</span>}
    </li>
  ));
}

// Small outlined buttons for the open stages this user can sign, beside Revise.
export function StageButtons({ card, me, busy, onSet }) {
  if (!STAGE_STATUSES.includes(card.status)) return null;
  return stageView(card, me).filter((s) => s.canSet).map((s) => (
    <button key={s.key} type="button" className="btn hj-btn outline small tc-stage-btn" disabled={busy} onClick={() => onSet(s)}>{s.verb}</button>
  ));
}

function RejectDialog({ onClose, onReject }) {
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

function CopyDialog({ card, onClose, onDone }) {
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
