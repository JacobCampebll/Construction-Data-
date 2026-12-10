import { useState } from 'react';
import { Modal } from '../../components/ui.jsx';
import Icon from '../../components/hj/Icon.jsx';
import { db } from '../../lib/supabase.js';
import { mdy } from '../../lib/quantities.js';
import { q3, h2 } from '../reports/kit.jsx';
import { loadTargets, saveTargets, mergeTargets, targetRows, targetSummary, validTarget } from '../../lib/productionTargets.js';

const dash = (v, f) => (v == null || Number.isNaN(v) ? '—' : f(v));
const pct1 = (v) => `${v.toFixed(1)} %`;

/*
 * "Production Targets" modal for one cost code: the Budget / To-Date / Remaining / % Complete
 * summary, then 14 days of targets from today (Target Quantity, Target Labor Hours, Notes).
 * Save stays off until something changes. Only admins can save (settings rules).
 */
export default function TargetsModal({ row, jobNo, targets, today, canSave, onClose, onSaved }) {
  const unit = row.unit || '';
  const sum = targetSummary(row);
  const [rows, setRows] = useState(() => targetRows(targets, row.code, today).map((r) => ({ ...r, qty: r.qty.toFixed(3), hours: r.hours.toFixed(2) })));
  const [start] = useState(() => JSON.stringify(rows));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const dirty = JSON.stringify(rows) !== start;
  const bad = rows.some((r) => !validTarget(r));
  const set = (i, k, v) => setRows((list) => list.map((r, j) => (j === i ? { ...r, [k]: v } : r)));

  async function save() {
    setBusy(true); setErr('');
    try {
      // Merge into the latest saved sheet so another code's targets are not lost.
      const latest = await loadTargets(db, jobNo);
      const next = mergeTargets(latest, row.code, rows);
      await saveTargets(db, jobNo, next);
      onSaved(next);
    } catch (e) {
      setErr(`Couldn't save the targets: ${e?.message || e}`);
      setBusy(false);
    }
  }

  const q = (v) => dash(v, (x) => `${q3(x)} ${unit}`.trim());
  const h = (v) => dash(v, (x) => `${h2(x)} Hours`);
  const r = (v) => dash(v, (x) => `${q3(x)} ${unit ? `${unit}/Hour` : 'per Hour'}`);
  return (
    <Modal title="Production Targets" onClose={onClose} className="qt-targets-modal" wide>
      <h3 className="qt-targets-title">{row.code}: {row.description}</h3>
      <table className="qt-targets-sum" aria-label="Budget summary">
        <thead><tr><th /><th>Budget</th><th>To-Date</th><th>Remaining</th><th>% Complete</th></tr></thead>
        <tbody>
          <tr><th>Quantity</th><td>{q(sum.qty.budget)}</td><td>{q(sum.qty.toDate)}</td><td>{q(sum.qty.remaining)}</td><td>{dash(sum.qty.pct, pct1)}</td></tr>
          <tr><th>Hours</th><td>{h(sum.hours.budget)}</td><td>{h(sum.hours.toDate)}</td><td>{h(sum.hours.remaining)}</td><td>{dash(sum.hours.pct, pct1)}</td></tr>
          <tr><th>Rate</th><td>{r(sum.rate.budget)}</td><td>{r(sum.rate.toDate)}</td><td>{r(sum.rate.remaining)}</td><td /></tr>
        </tbody>
      </table>
      {!canSave && <p className="small muted qt-targets-note">Only admins can save targets in TACCon today.</p>}
      <div className="qt-targets-scroll">
        <table className="qt-targets-grid" aria-label="Daily targets">
          <thead><tr><th>Date</th><th className="num">Target Quantity</th><th className="num">Target Labor Hours</th><th>Notes</th></tr></thead>
          <tbody>
            {rows.map((t, i) => (
              <tr key={t.date} className={validTarget(t) ? '' : 'bad'}>
                <th scope="row">{mdy(t.date)}</th>
                <td><input aria-label={`Target quantity ${mdy(t.date)}`} inputMode="decimal" value={t.qty} disabled={!canSave} onChange={(e) => set(i, 'qty', e.target.value)} /></td>
                <td><input aria-label={`Target labor hours ${mdy(t.date)}`} inputMode="decimal" value={t.hours} disabled={!canSave} onChange={(e) => set(i, 'hours', e.target.value)} /></td>
                <td><input aria-label={`Notes ${mdy(t.date)}`} className="txt" value={t.note} disabled={!canSave} onChange={(e) => set(i, 'note', e.target.value)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {bad && <p className="error small">Targets must be numbers of zero or more.</p>}
      {err && <p className="error small">{err}</p>}
      <div className="hj-pick-foot">
        <div />
        <div className="hj-pick-foot-btns">
          <button type="button" className="btn hj-btn outline" onClick={onClose}><Icon name="close" size={12} /> Cancel</button>
          <button type="button" className="btn hj-btn run" disabled={!canSave || !dirty || bad || busy} onClick={save}><Icon name="check" size={12} /> Save</button>
        </div>
      </div>
    </Modal>
  );
}
