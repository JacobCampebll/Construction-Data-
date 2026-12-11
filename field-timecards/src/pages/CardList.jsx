import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { rpc, friendly } from '../lib/supabase.js';
import { niceDate } from '../lib/dates.js';
import { hrs, toCsv, download } from '../lib/csv.js';
import { Status, ErrorNote, STATUS_LABEL } from '../components/ui.jsx';
import { Spinner } from '../components/hj/Feedback.jsx';
import { useHideTestData, withoutTest } from '../lib/testData.js';
import { useSession } from '../lib/session.jsx';
import { lockBlocks, lockAwareError, isLocked, LOCK_MESSAGE, PAYROLL_LOCK_KEY } from '../lib/payrollLock.js';

// HeavyJob time card list order: Date, Foreman, Job, Job Description, Shift, Status, Hours.
export const LIST_COLUMNS = [
  ['date', 'Date'], ['foreman', 'Foreman'], ['job', 'Job'], ['job_name', 'Job Description'],
  ['shift', 'Shift'], ['status', 'Status'], ['hours', 'Labor Hours'],
];

/*
 * Table view of the Time Cards list (/cards?view=table). It shows the same cards as the
 * right-hand list: the workspace fetches them with the list's filter and passes them in,
 * so the list's Filter drives both. Office extras: select + Approve selected, Download list.
 */
export default function CardList({ cards = null, loading = false, error = '', filter = {}, onRefresh }) {
  const [hideTest] = useHideTestData();
  const { settings, isAdmin } = useSession() || {};
  const lock = settings?.[PAYROLL_LOCK_KEY];
  const rows = loading || cards === null ? null : withoutTest(cards, hideTest);
  const [sel, setSel] = useState(new Set());
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const rowKey = (rows || []).map((r) => r.id).join();
  useEffect(() => { setSel(new Set()); }, [rowKey]);
  const from = filter.date?.from || '';
  const to = filter.date?.to || '';

  const labor = (c) => (c.card_hours || []).filter((h) => h.card_employee_id).reduce((s, h) => s + Number(h.hours), 0);
  const submittedSel = (rows || []).filter((r) => sel.has(r.id) && r.status === 'submitted');

  async function approveSelected() {
    setBusy(true); setErr('');
    const fails = [];
    for (const r of submittedSel) {
      // Admins override the payroll lock (the database lets them); everyone else is told at once.
      if (lockBlocks(lock, r.work_date, { isAdmin })) { fails.push(`${r.job_number} ${r.work_date}: ${LOCK_MESSAGE}`); continue; }
      try { await rpc('approve_card', { p_card: r.id }); } catch (e) { fails.push(`${r.job_number} ${r.work_date}: ${lockAwareError(e, { locked: isLocked(lock, r.work_date), fallback: friendly })}`); }
    }
    if (fails.length) setErr(fails.join('\n'));
    setBusy(false);
    onRefresh?.();
  }

  function exportList() {
    download(`time_cards_${from || 'list'}_${to || ''}.csv`, toCsv(rows, [
      { label: 'Date', key: 'work_date' }, { label: 'Shift', key: 'shift' }, { label: 'Job', key: 'job_number' },
      { label: 'Job name', key: 'job_name' }, { label: 'Foreman', key: 'foreman_name' },
      { label: 'Status', get: (r) => STATUS_LABEL[r.status] }, { label: 'Labor hours', get: labor },
    ]));
  }

  return (
    <div className="page">
      <div className="page-head"><h1>Time cards</h1><span className="muted small">{from && to ? `${niceDate(from)} – ${niceDate(to)} · ` : ''}Use Filter in the Time Cards list to change what shows.</span></div>
      <ErrorNote error={err || error} />
      <div className="actions">
        <button className="btn primary" disabled={busy || !submittedSel.length} onClick={approveSelected}>Approve selected ({submittedSel.length})</button>
        <button className="btn" disabled={!rows?.length} onClick={exportList}>Download list</button>
        <span className="muted small">{rows ? `${rows.length} cards · ${hrs(rows.reduce((s, r) => s + labor(r), 0)) || 0} labor hours` : ''}</span>
      </div>

      {rows === null ? <Spinner /> : rows.length === 0 ? <p className="muted">No cards match.</p> : (
        <div className="grid-scroll">
          <table className="data" aria-label="Time cards">
            <thead>
              <tr>
                <th><input type="checkbox" aria-label="Select all" checked={sel.size > 0 && sel.size === rows.length} onChange={(e) => setSel(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} /></th>
                {LIST_COLUMNS.map(([k, l]) => <th key={k} className={k === 'hours' ? 'num' : undefined}>{l}</th>)}<th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td><input type="checkbox" aria-label={`Select ${r.job_number} ${r.work_date}`} checked={sel.has(r.id)} onChange={() => setSel((s) => { const n = new Set(s); n.has(r.id) ? n.delete(r.id) : n.add(r.id); return n; })} /></td>
                  <td className="nowrap"><Link to={`/card/${r.id}`}>{niceDate(r.work_date)}</Link></td>
                  <td>{r.foreman_name}</td>
                  <td><b>{r.job_number}</b></td>
                  <td className="small">{r.job_name}</td>
                  <td>{r.shift || 1}</td>
                  <td><Status value={r.status} />{r.status === 'rejected' && <div className="small error-text">{r.reject_reason}</div>}</td>
                  <td className="num">{hrs(labor(r)) || '0'}</td>
                  <td><Link className="btn small" to={`/card/${r.id}`}>Open</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
