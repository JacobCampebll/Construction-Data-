import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { db, must, rpc, friendly } from '../../lib/supabase.js';
import { useSession } from '../../lib/session.jsx';
import { today as todayFn } from '../../lib/dates.js';
import { loadCard } from '../../lib/cards.js';
import { useMyCapabilities } from '../../lib/capabilities.js';
import { parseDiary } from '../../lib/digest.js';
import { signoffFlags, signoffBadge, STATUS_LINE } from '../../lib/timecards.js';
import { isLocked, lockBlocks, lockAwareError, PAYROLL_LOCK_KEY } from '../../lib/payrollLock.js';
import {
  TCR_STATUS_OPTIONS, TCR_STATUS_DEFAULT, TCR_DISPLAY, tcrFilter, tcrStatusText, groupCards, monthDay, seesManagerRow,
} from '../../lib/fieldApp.js';
import { ErrorNote, Modal } from '../../components/ui.jsx';
import Icon from '../../components/hj/Icon.jsx';
import SelectJobModal from '../../components/hj/SelectJobModal.jsx';
import { useField } from '../../components/field/context.js';
import FieldPageHeader from '../../components/field/FieldPageHeader.jsx';
import FieldToolbar from '../../components/field/FieldToolbar.jsx';
import FieldSplit, { useMaster, FilterRow, SectionLabel, MasterPicker, MasterFooter } from '../../components/field/FieldSplit.jsx';
import RangePicker, { useJobStart, makeRange, rangeValueText } from '../../components/field/RangePicker.jsx';
import HoursTab from '../card/HoursTab.jsx';
import { fetchCards } from '../timecards/Workspace.jsx';
import { loadRefs, HeaderIcons, ApproveButton, StageButtons, RejectDialog } from '../CardEdit.jsx';
import { useForemenList } from './FieldJobAnalysis.jsx';

const STAGE_COLS = 'id,super_approved_by,super_approved_at,pm_approved_by,pm_approved_at,accounting_reviewed_by,accounting_reviewed_at';
const iconKind = (s) => ({ sent_to_payroll: 'sent', draft: 'pending' }[s] || s);

// Analysis and Daily Digest for the selected card (C8).
export const analysisLink = (c) => `/field/job-analysis?${new URLSearchParams({ job: c.job_number, from: c.work_date, to: c.work_date })}`;
export const digestLink = (c) => `/field/daily-digest?${new URLSearchParams({ job: c.job_number, date: c.work_date, foreman: c.foreman_name || '' })}`;

/*
 * Time Card Review (HeavyJob): filters and the filtered cards on the left, the selected card on
 * the right with Approve ▾ · Reject · Revise. Approving or rejecting moves to the next card.
 */
export default function FieldTimeCardReview() {
  const f = useField();
  const { profile, isOffice, weekStart = 1 } = useSession();
  const me = useMyCapabilities();
  const [params] = useSearchParams();
  const t = todayFn();
  const [job, setJob] = useState(f.job);
  const [foreman, setForeman] = useState('');
  const [range, setRange] = useState(() => makeRange('last30', t, weekStart));
  const [status, setStatus] = useState(TCR_STATUS_DEFAULT);
  const [display, setDisplay] = useState('date');
  const [pushed, setPushed] = useState(null);
  const [cards, setCards] = useState(null);
  const [sel, setSel] = useState(params.get('card') || null);
  const [tick, setTick] = useState(0);
  const [err, setErr] = useState('');
  const ctl = useMaster('pinned');
  const foremen = useForemenList();
  const start = useJobStart(job?.job_number);
  const allowed = seesManagerRow({ isOffice, caps: me.caps });
  const fm = foremen.find((x) => x.foreman_key === foreman) || null;

  useEffect(() => {
    let live = true;
    if (!allowed) return undefined;
    setErr('');
    const filter = {
      date: { from: range.from, to: range.to }, jobs: job ? 'custom' : 'all', job, tags: [],
      foremen: fm ? 'custom' : 'all', foreman: fm?.foreman_key || '',
      status: { submitted: 'both', approved: 'both', reviewed: 'both', sent: 'both' }, rejected: true, max: 500, sort: 'date',
    };
    (async () => {
      const rows = await fetchCards(filter, 'all', profile, foremen);
      const ids = rows.map((r) => r.id);
      const stages = ids.length ? await db.from('time_card').select(STAGE_COLS).in('id', ids).then(({ data }) => data || [], () => []) : [];
      const byId = Object.fromEntries(stages.map((s) => [s.id, s]));
      if (live) setCards(rows.map((r) => ({ ...r, ...(byId[r.id] || {}) })));
    })().catch((e) => { if (live) { setErr(friendly(e)); setCards([]); } });
    return () => { live = false; };
  }, [allowed, job?.job_number, fm?.foreman_key, range.from, range.to, tick, f.refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(() => tcrFilter(cards || [], status), [cards, status]);
  const groups = useMemo(() => groupCards(shown, display), [shown, display]);
  const order = groups.flatMap((g) => g.cards);
  const selected = order.find((c) => c.id === sel) || null;
  useEffect(() => { if (cards && !selected && order[0] && !sel) setSel(order[0].id); }, [cards, order.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // After approve / reject: reload the list and move to the card after this one.
  const advance = useCallback((id) => {
    const i = order.findIndex((c) => c.id === id);
    const next = order[i + 1] || order[i - 1] || null;
    setSel(next ? next.id : null);
    setTick((n) => n + 1);
  }, [order]);

  if (!allowed && !me.loading) {
    return (
      <div className="fa-page">
        <FieldPageHeader title="Time Card Review" />
        <div className="fa-body fa-bridge"><p>Time Card Review is for the office, project managers and superintendents.</p></div>
      </div>
    );
  }

  const master = pushed === 'foreman' ? (
    <MasterPicker title="Foreman" options={[['', 'All Foremen'], ...foremen.map((x) => [x.foreman_key, String(x.foreman_name).toUpperCase()])]}
      value={foreman} onChange={setForeman} onBack={() => setPushed(null)} />
  ) : pushed === 'range' ? (
    <RangePicker value={range} today={t} weekStart={weekStart} start={start} onChange={setRange} onBack={() => setPushed(null)} />
  ) : pushed === 'status' ? (
    <MasterPicker title="Status" options={TCR_STATUS_OPTIONS} value={status} multi onChange={setStatus} onBack={() => setPushed(null)} />
  ) : pushed === 'display' ? (
    <MasterPicker title="Display by" options={TCR_DISPLAY} value={display} onChange={setDisplay} onBack={() => setPushed(null)} />
  ) : (
    <>
      <h2 className="fa-master-title">Time Cards</h2>
      <SectionLabel>FILTERS</SectionLabel>
      <div className="fa-group">
        <FilterRow icon="cone" label="Job" value={job ? job.job_number : 'All'} onClick={() => setPushed('job')} />
        <FilterRow icon="user" label="Foreman" value={fm ? String(fm.foreman_name).toUpperCase() : 'All'} onClick={() => setPushed('foreman')} />
        <FilterRow icon="calendar" label="Date Range" value={rangeValueText(range)} onClick={() => setPushed('range')} />
        <FilterRow icon="checkcircle" label="Status" value={tcrStatusText(status)} onClick={() => setPushed('status')} />
        <FilterRow icon="options" label="Display by" value={TCR_DISPLAY.find(([k]) => k === display)[1]} onClick={() => setPushed('display')} />
      </div>
      <SectionLabel>FILTERED TIME CARDS</SectionLabel>
      {cards === null ? <p className="fa-muted fa-pad">Loading…</p> : shown.length === 0 ? <p className="fa-muted fa-pad">No time cards match these filters.</p> : groups.map((g) => (
        <div key={g.key} className="fa-group" role="list" aria-label={display === 'date' ? g.label : g.label}>
          {display !== 'date' && <div className="fa-group-head">{g.label}</div>}
          {g.cards.map((c) => (
            <button key={c.id} type="button" role="listitem" className={`fa-card-row${c.id === sel ? ' on' : ''}`} aria-current={c.id === sel || undefined}
              onClick={() => { setSel(c.id); ctl.close(); }}>
              <span className="fa-card-date">{monthDay(c.work_date)}</span>
              <span className="fa-card-who"><b>{String(c.foreman_name || '').toUpperCase()}</b><span>{String(c.job_name || c.job_number).toUpperCase()}</span></span>
              <span className="fa-card-status" title={STATUS_LINE[c.status] || c.status}><HeaderIcons kind={iconKind(c.status)} reviewed={Boolean(c.accounting_reviewed_at)} /></span>
            </button>
          ))}
        </div>
      ))}
    </>
  );

  return (
    <div className="fa-page fa-tcr">
      {selected
        ? <ReviewDetail key={selected.id} card={selected} isOffice={isOffice} me={me} ctl={ctl} master={master} onDone={() => advance(selected.id)} onReload={() => setTick((n) => n + 1)} />
        : (
          <>
            <FieldPageHeader title="Time Card Review" onToggleMaster={ctl.toggle} />
            <FieldSplit ctl={ctl} masterTitle="Time Cards" master={master} footer={<MasterFooter />}
              detail={<div className="fa-empty-detail"><Icon name="timecard" size={44} /><p>{cards === null ? 'Loading…' : 'Pick a time card.'}</p><ErrorNote error={err} /></div>} />
          </>
        )}
      {pushed === 'job' && (
        <SelectJobModal value={job?.job_number} onClose={() => setPushed(null)} onPick={(j) => { setJob(j); setPushed(null); }}
          footLeft={<button type="button" className="hj-link-btn small" onClick={() => { setJob(null); setPushed(null); }}>All jobs</button>} />
      )}
    </div>
  );
}

/*
 * The selected card: header buttons (Approve ▾, Reject, Revise; stage sign-offs on a second
 * row), the read-only grid with Start/End and Total, then Materials, Diary and Sign-off.
 */
function ReviewDetail({ card, isOffice, me, ctl, master, onDone, onReload }) {
  const { settings, isAdmin } = useSession();
  const [full, setFull] = useState(null);
  const [refs, setRefs] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState(null);

  const reload = useCallback(async () => {
    try {
      const fc = await loadCard(card.id);
      setFull(fc);
      if (fc) setRefs(await loadRefs(fc.card.job_number));
    } catch (e) { setErr(friendly(e)); }
  }, [card.id]);
  useEffect(() => { reload(); }, [reload]);

  const c = full?.card || card;
  // Visual hint only; the database enforces the lock and lets admins override it.
  const locked = isLocked(settings?.[PAYROLL_LOCK_KEY], c.work_date);
  const blocked = lockBlocks(settings?.[PAYROLL_LOCK_KEY], c.work_date, { isAdmin });
  const canApprove = isOffice && c.status === 'submitted';
  const canReject = isOffice && ['submitted', 'approved'].includes(c.status);
  const canRevise = c.status !== 'draft' && ((c.status === 'sent_to_payroll' && isAdmin) || (c.status !== 'sent_to_payroll' && isOffice));

  async function act(fn, after) {
    setBusy(true); setErr('');
    try { await fn(); setDialog(null); await after(); } catch (e) { setErr(lockAwareError(e, { locked, fallback: friendly })); }
    setBusy(false);
  }
  const approve = () => act(() => rpc('approve_card', { p_card: c.id }), onDone);
  const reject = (reason) => act(() => rpc('reject_card', { p_card: c.id, p_reason: reason }), onDone);
  const revise = () => act(() => rpc('revise_card', { p_card: c.id }), async () => { await reload(); onReload(); });
  const setStage = (s) => act(async () => must(await db.from('time_card').update({ [s.by]: me.email, [s.at]: new Date().toISOString() }).eq('id', c.id)), async () => { await reload(); onReload(); });

  const actions = [
    canApprove && { key: 'approve', node: <ApproveButton disabled={busy || blocked} onApprove={approve} onApproveNext={approve} /> },
    canReject && { key: 'reject', label: 'Reject', icon: 'x', disabled: busy, onClick: () => setDialog('reject') },
    canRevise && { key: 'revise', label: 'Revise', icon: 'pencil', disabled: busy || blocked, onClick: () => setDialog('revise') },
  ];
  const diary = parseDiary(c.diary);
  const flags = full && refs ? signoffFlags(full.emps, refs.questions, full.signs) : null;
  const stageRow = full ? StageButtons({ card: c, me, busy, onSet: setStage }) : null;

  const detail = (
    <div className="fa-review">
      <div className="fa-review-head">
        <span className="fa-review-who"><b>{String(c.foreman_name || '').toUpperCase()}</b> · {c.job_number} {c.job_name} · {monthDay(c.work_date)}{c.shift > 1 ? ` · Shift ${c.shift}` : ''}</span>
        <span className="fa-review-status"><HeaderIcons kind={iconKind(c.status)} reviewed={Boolean(c.accounting_reviewed_at)} />{STATUS_LINE[c.status] || c.status}</span>
      </div>
      {stageRow && stageRow.length > 0 && <div className="fa-stage-row" aria-label="Sign-off stages">{stageRow}</div>}
      {c.status === 'rejected' && c.reject_reason && <div className="fa-statusline">Rejected: {c.reject_reason}</div>}
      <ErrorNote error={err} />
      {!full || !refs ? <p className="fa-muted">Loading card…</p> : (
        <>
          <section className="fa-review-grid" aria-label="Hours">
            <HoursTab full={full} refs={refs} editable={false} reload={reload} reloadHeader={reload} setErr={setErr} variant="field" />
          </section>
          <details className="fa-fold">
            <summary>Materials ({full.mats.length + full.subs.length})</summary>
            {full.mats.length + full.subs.length === 0 ? <p className="fa-muted">No materials or subcontract items.</p> : (
              <ul className="fa-list">
                {full.mats.map((m) => <li key={m.id}>{m.item} · {m.quantity ?? ''} {m.unit || ''}{m.vendor_name ? ` · ${m.vendor_name}` : ''}</li>)}
                {full.subs.map((s) => <li key={s.id}>{s.sub_name} · {s.quantity ?? ''} {s.unit || ''}</li>)}
              </ul>
            )}
          </details>
          <details className="fa-fold">
            <summary>Diary</summary>
            {!diary.conditions && !diary.notes && !diary.tags.length ? <p className="fa-muted">No diary entry.</p> : (
              <div>
                {diary.conditions && <p><b>Working conditions:</b> {diary.conditions}</p>}
                {diary.notes && <p>{diary.notes}</p>}
                {diary.tags.length > 0 && <p className="fa-muted">Tags: {diary.tags.join(', ')}</p>}
              </div>
            )}
          </details>
          <details className="fa-fold">
            <summary>Sign-off{flags && signoffBadge(flags) ? ` · ${signoffBadge(flags)}` : ''}</summary>
            <p>{!flags || !refs.questions.length ? 'No sign-off questions.' : flags.no + flags.missing === 0 ? 'All sign-offs answered.' : signoffBadge(flags)}</p>
          </details>
        </>
      )}
    </div>
  );

  return (
    <>
      <FieldPageHeader title="Time Card Review" onToggleMaster={ctl.toggle} actions={actions} />
      <FieldSplit ctl={ctl} masterTitle="Time Cards" master={master} detail={detail} footer={<MasterFooter />} />
      <FieldToolbar label="Review shortcuts" items={[
        { key: 'analysis', label: 'Analysis', icon: 'chart', to: analysisLink(c) },
        { key: 'digest', label: 'Daily Digest', icon: 'newspaper', to: digestLink(c) },
      ]} />
      {dialog === 'reject' && <RejectDialog onClose={() => setDialog(null)} onReject={reject} />}
      {dialog === 'revise' && (
        <Modal title="Revise this card?" onClose={() => setDialog(null)}>
          <p>Revise this card? It goes back to the foreman as a draft and approvals are cleared.</p>
          <div className="actions">
            <button className="btn primary" disabled={busy} onClick={revise}>Revise</button>
            <button className="btn" onClick={() => setDialog(null)}>Cancel</button>
          </div>
        </Modal>
      )}
    </>
  );
}
