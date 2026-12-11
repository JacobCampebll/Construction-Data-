import { useEffect, useMemo, useRef, useState } from 'react';
import { db, must, friendly } from '../../lib/supabase.js';
import { empName, hoursMap, hourKey } from '../../lib/cards.js';
import { weekStartOf, addDays } from '../../lib/dates.js';
import { useSession } from '../../lib/session.jsx';
import { hrs } from '../../lib/csv.js';
import { Modal, ErrorNote } from '../../components/ui.jsx';
import Icon from '../../components/hj/Icon.jsx';
import { interleaveRows, columnBadges, quantityLabel, gridStep, weeklyRow, otSplit, checkOtSplit, clampOt, otTotals, CARD_SHIFTS } from '../../lib/timecards.js';
import { mustChange } from '../../lib/payrollLock.js';
import { reportPath } from '../../lib/reportList.js';
import WeeklyHoursModal from './WeeklyHoursModal.jsx';
import TxnTags from './TxnTags.jsx';
import DateBadge from '../../components/field/DateBadge.jsx';
import { today as todayFn } from '../../lib/dates.js';
import { isLocked, lockAwareError, PAYROLL_LOCK_KEY } from '../../lib/payrollLock.js';

// Hours grid as HeavyJob draws it: foreman block, black job bar over the cost code
// columns, employees with their equipment underneath, gray Start/End and Total
// columns. Read-only cards show plain numbers; drafts get borderless inputs in the
// same cells, add links under the rows and a production quantity footer.
// variant 'field' (Field App): the date badge sits in the corner cell, the add links move to the
// page's bottom toolbar, and addRequest ({ what: 'col'|'emp'|'eq', n }) opens an add dialog.
export default function HoursTab({ full, refs, editable, reload, reloadHeader, setErr, variant, addRequest, onDateClick }) {
  const field = variant === 'field';
  const { card, cols, emps, eqs } = full;
  const { weekStart, settings } = useSession();
  // Server payroll lock: an RLS refusal / 0-row save on a locked date reads as the lock message.
  const locked = isLocked(settings?.[PAYROLL_LOCK_KEY], card.work_date);
  const saveErr = (e) => lockAwareError(e, { locked, fallback: friendly });
  const [hm, setHm] = useState(() => hoursMap(full.hours));
  const [week, setWeek] = useState({});
  const [adding, setAdding] = useState(null);
  const [weeklyOpen, setWeeklyOpen] = useState(false);
  const [shiftOpen, setShiftOpen] = useState(false);
  const [otOpen, setOtOpen] = useState(false);

  useEffect(() => setHm(hoursMap(full.hours)), [full.hours]);
  useEffect(() => { if (addRequest?.what && editable) setAdding(addRequest.what); }, [addRequest?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  const ws = weekStartOf(card.work_date, weekStart);
  // Hours on this person / machine from other cards in the same pay week, split into
  // Worked (cost codes) and Other (hour codes) by v_hours_detail.is_hour_code.
  useEffect(() => {
    const empIds = emps.map((e) => e.employee_id);
    const eqIds = eqs.map((q) => q.equipment_id);
    if (!empIds.length && !eqIds.length) { setWeek({}); return; }
    const ors = [];
    if (empIds.length) ors.push(`employee_id.in.(${empIds.join(',')})`);
    if (eqIds.length) ors.push(`equipment_id.in.(${eqIds.join(',')})`);
    db.from('v_hours_detail').select('employee_id,equipment_id,hours,is_hour_code')
      .gte('work_date', ws).lte('work_date', addDays(ws, 6))
      .neq('card_id', card.id).neq('status', 'rejected')
      .or(ors.join(','))
      .then(({ data }) => {
        const w = {};
        for (const r of data || []) {
          const k = r.employee_id ? `e:${r.employee_id}` : `q:${r.equipment_id}`;
          const cur = w[k] || (w[k] = { worked: 0, other: 0 });
          cur[r.is_hour_code ? 'other' : 'worked'] += Number(r.hours);
        }
        setWeek(w);
      });
  }, [card.id, ws, emps.length, eqs.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const pc = useMemo(() => Object.fromEntries(refs.payClasses.map((p) => [p.id, p])), [refs.payClasses]);
  const defaultOp = useMemo(() => Object.fromEntries((refs.equipment || []).filter((x) => x.default_operator_id).map((x) => [x.id, x.default_operator_id])), [refs.equipment]);
  // HeavyJob has no "Unassigned Equipment" divider; drafts keep it to show where a machine goes.
  const rows = useMemo(() => interleaveRows(emps, eqs, defaultOp).filter((r) => editable || r.type !== 'group'), [emps, eqs, defaultOp, editable]);
  const val = (colId, kind, rowId) => Number(hm[hourKey(colId, kind, rowId)]?.hours || 0);
  const rowTotal = (kind, rowId) => cols.reduce((s, c) => s + val(c.id, kind, rowId), 0);
  const colTotal = (colId, kind, list) => list.reduce((s, r) => s + val(colId, kind, r.id), 0);
  const daySplit = (kind, rowId) => cols.reduce((s, c) => {
    s[c.hour_code_id ? 'other' : 'worked'] += val(c.id, kind, rowId);
    return s;
  }, { worked: 0, other: 0 });
  const weekSum = (k) => (week[k]?.worked || 0) + (week[k]?.other || 0);

  async function saveCell(col, kind, row, raw) {
    const k = hourKey(col.id, kind, row.id);
    const cur = hm[k];
    const v = raw === '' ? 0 : Number(raw);
    if (Number.isNaN(v) || v < 0 || v > 24) { setErr('Hours must be between 0 and 24.'); return; }
    if ((cur && v === Number(cur.hours)) || (!cur && v === 0)) return;
    setErr('');
    try {
      if (cur && v === 0) {
        must(await db.from('card_hours').delete().eq('id', cur.id));
        setHm((m) => { const n = { ...m }; delete n[k]; return n; });
      } else if (cur) {
        // Lower hours trim the OT / 2nd OT split so ot_hours + ot2_hours <= hours stays true.
        const row2 = must(await db.from('card_hours').update({ hours: v, ...(clampOt(cur, v) || {}) }).eq('id', cur.id).select().single());
        setHm((m) => ({ ...m, [k]: row2 }));
      } else {
        const ins = { card_id: card.id, card_cost_code_id: col.id, hours: v };
        if (kind === 'e') ins.card_employee_id = row.id; else ins.card_equipment_id = row.id;
        const row2 = must(await db.from('card_hours').insert(ins).select().single());
        setHm((m) => ({ ...m, [k]: row2 }));
      }
      if (card.status === 'approved') reloadHeader();
    } catch (e) { setErr(saveErr(e)); }
  }

  // Production quantity and unit live on the card's cost code column.
  async function saveProd(c, field, raw) {
    let v = typeof raw === 'string' ? raw.trim() : raw;
    if (field === 'quantity') v = v === '' ? null : Number(v);
    else if (v === '') v = null;
    if (field === 'quantity' && v !== null && Number.isNaN(v)) { setErr('Quantity must be a number.'); return; }
    if ((c[field] ?? null) === v || (field === 'quantity' && v !== null && Number(c[field]) === v)) return;
    try {
      must(await db.from('card_cost_code').update({ [field]: v }).eq('id', c.id));
      c[field] = v;
      setErr('');
    } catch (e) { setErr(saveErr(e)); }
  }

  // Enter / arrows move to the same column on the next or previous row; the
  // cell being left still saves on blur.
  const tableRef = useRef();
  function moveFrom(e) {
    const step = gridStep(e.key, e.shiftKey);
    if (!step) return;
    e.preventDefault();
    const all = [...(tableRef.current?.querySelectorAll('input.hours-in') || [])];
    const col = e.target.dataset.col;
    const same = all.filter((x) => x.dataset.col === col);
    const next = same[same.indexOf(e.target) + step];
    if (next) next.focus(); else e.target.blur();
  }

  async function run(p) {
    try { must(await p); await reload(); } catch (e) { setErr(saveErr(e)); }
  }

  const cell = (col, kind, row) => {
    const cur = hm[hourKey(col.id, kind, row.id)];
    // Read-only: the number as text, 0 when empty (HeavyJob prints 0 in every cell).
    if (!editable) {
      const h = Number(cur?.hours || 0);
      return <td key={col.id} className="cell tc-hrs"><b>{hrs(h) || '0'}</b></td>;
    }
    return (
      <td key={col.id} className="cell tc-hrs">
        <input
          key={`${cur?.id || 'n'}:${cur?.hours ?? ''}`}
          className="hours-in"
          type="text"
          inputMode="decimal"
          defaultValue={hrs(cur?.hours)}
          data-col={col.id}
          aria-label={`${col.code} hours for ${kind === 'e' ? empName(row.employee) : row.equipment?.equipment_no || 'equipment'}`}
          onFocus={(e) => e.target.select()}
          onBlur={(e) => saveCell(col, kind, row, e.target.value.trim())}
          onKeyDown={moveFrom}
        />
      </td>
    );
  };

  // Bold day hours; for people, the pay-week hours in a white pill underneath (red over 40).
  // Equipment shows the day only.
  const totalCell = (day, wk, ot) => (
    <td className="tc-total-col">
      <div className={`tc-tot ${wk != null && wk > 40 ? 'over' : ''}`} title={wk == null ? 'Day total' : 'Day total, then pay week total'}>
        <b>{hrs(day) || '0'}</b>{wk != null && <span className="tc-wk-pill">{hrs(wk) || '0'}</span>}
        {ot && (ot.ot > 0 || ot.ot2 > 0) && <span className="tc-ot-tag" title="Overtime in the day total">OT {hrs(ot.ot) || '0'}{ot.ot2 > 0 ? ` · 2nd ${hrs(ot.ot2)}` : ''}</span>}
      </div>
    </td>
  );
  const empHours = (e) => Object.values(hm).filter((h) => h && h.card_employee_id === e.id);
  const startEnd = <td className="tc-se-col" />;
  const addCol = editable ? <td className="tc-addcol" aria-hidden="true" /> : null;

  const empRow = (e) => {
    const day = rowTotal('e', e.id);
    const wk = weekSum(`e:${e.employee_id}`) + day;
    const cls = pc[e.pay_class_id];
    return (
      <tr key={`e:${e.id}`} className="tc-emp-row">
        <th className="sticky rowhead">
          {editable ? (<>
            <div className="rowname">
              <Icon name="user" size={13} className="tc-row-icon" />
              {e.employee?.employee_no && <span className="tc-empno">{e.employee.employee_no}</span>}
              <span className="tc-row-label">{empName(e.employee)}</span>
              <button className="x" title="Remove from card" onClick={() => confirm(`Remove ${empName(e.employee)} from this card?`) && run(db.from('card_employee').delete().eq('id', e.id))}>×</button>
            </div>
            <select className="mini" aria-label={`Pay class for ${empName(e.employee)}`} value={e.pay_class_id || ''} onChange={(ev) => run(db.from('card_employee').update({ pay_class_id: ev.target.value || null }).eq('id', e.id))}>
              <option value="">(no class)</option>
              {refs.payClasses.map((p) => <option key={p.id} value={p.id}>{p.code}{p.description ? ` · ${p.description}` : ''}</option>)}
            </select>
          </>) : (
            // HeavyJob's employee cell: icon + bold number, name, pay class code, class description.
            <div className="tc-person">
              <div className="tc-person-top">
                <Icon name="user" size={13} className="tc-row-icon" />
                {e.employee?.employee_no && <b className="tc-person-no">{e.employee.employee_no}</b>}
              </div>
              <span className="tc-person-name">{empName(e.employee)}</span>
              {cls && <span className="tc-person-class">{cls.code}</span>}
              {cls?.description && <span className="tc-person-desc" title={cls.description}>{cls.description}</span>}
            </div>
          )}
        </th>
        {cols.map((c) => cell(c, 'e', e))}
        {addCol}
        {startEnd}
        {totalCell(day, wk, otTotals(empHours(e)))}
      </tr>
    );
  };

  const eqRow = (q, linked) => {
    const day = rowTotal('q', q.id);
    const crew = emps.map((e) => e.employee).filter(Boolean);
    if (q.operator && !crew.some((x) => x.id === q.operator.id)) crew.push(q.operator);
    return (
      <tr key={`q:${q.id}`} className={`tc-eq-row ${linked ? 'linked' : 'unassigned'}`}>
        <th className="sticky rowhead">
          {/* Unit id (bold bronze) over its description; the row's position says who runs it. */}
          <div className="tc-eq-cell">
            {linked && <span className="tc-eq-elbow" aria-hidden="true">└</span>}
            <Icon name="equipment" size={13} className="tc-row-icon" />
            <div className="tc-eq-lines">
              <b className="tc-eq-no">{q.equipment?.equipment_no}</b>
              <span className="tc-eq-desc" title={q.equipment?.description || ''}>{q.equipment?.description}</span>
            </div>
            {editable && <button className="x" title="Remove from card" onClick={() => confirm('Remove this equipment from the card?') && run(db.from('card_equipment').delete().eq('id', q.id))}>×</button>}
          </div>
          {editable && (
            <select className="mini" aria-label={`Operator for ${q.equipment?.equipment_no || 'equipment'}`} value={q.operator_employee_id || ''} onChange={(ev) => run(db.from('card_equipment').update({ operator_employee_id: ev.target.value || null }).eq('id', q.id))}>
              <option value="">(no operator)</option>
              {crew.map((x) => <option key={x.id} value={x.id}>{empName(x)}</option>)}
            </select>
          )}
        </th>
        {cols.map((c) => cell(c, 'q', q))}
        {addCol}
        {startEnd}
        {totalCell(day, null)}
      </tr>
    );
  };

  const empTotal = emps.reduce((s, e) => s + rowTotal('e', e.id), 0);
  const eqTotal = eqs.reduce((s, q) => s + rowTotal('q', q.id), 0);
  const empLink = (e) => (e.employee?.employee_no
    ? `${reportPath('employee-detail')}?employee=${encodeURIComponent(e.employee.employee_no)}&from=${ws}&to=${addDays(ws, 6)}`
    : null);
  const weeklyRows = () => ({
    employees: emps.map((e) => ({
      key: `e${e.id}`, name: empName(e.employee), href: empLink(e),
      ...weeklyRow(daySplit('e', e.id), week[`e:${e.employee_id}`]),
    })),
    // Equipment carries no Other: all of a machine's hours count as worked.
    equipment: eqs.map((q) => ({
      key: `q${q.id}`, name: `${q.equipment?.equipment_no || ''} ${q.equipment?.description || ''}`.trim(),
      ...weeklyRow({ worked: rowTotal('q', q.id) }, { worked: weekSum(`q:${q.equipment_id}`) }),
    })),
  });

  const addLink = (what, label) => (
    <button type="button" className="hj-link-btn tc-add-link" onClick={() => setAdding(what)}>
      <Icon name="pluscircle" size={13} />{label}
    </button>
  );
  const span = cols.length + 3 + (editable ? 1 : 0);

  return (
    <div className={`tc-grid-wrap tc-sheet${field ? ' fa-sheet' : ''}`}>
      {cols.length === 0 ? (
        <div className="tc-pad">
          <p className="muted">Add a cost code (or an hour code like Weather or PTO) to start entering hours.</p>
          {editable && !field && <div className="tc-add-links">{addLink('col', 'Add Cost Code')}{addLink('emp', 'Add Employee')}{addLink('eq', 'Add Equipment')}</div>}
        </div>
      ) : (
        <div className="grid-scroll">
          <table className="hours-grid tc-grid" ref={tableRef}>
            <thead>
              <tr className="tc-jobbar-row">
                <th className="sticky tc-foreman-cell" rowSpan={2}>
                  <div className={`tc-foreman${field ? ' fa-corner' : ''}`}>
                    {field
                      ? <DateBadge date={card.work_date} today={todayFn()} onClick={onDateClick} />
                      : <span className="tc-foreman-avatar" aria-hidden="true"><Icon name="people" size={32} /></span>}
                    <span className="tc-foreman-name">{card.foreman_name}</span>
                    {editable
                      ? <button type="button" className="tc-shift-link" onClick={() => setShiftOpen(true)}><Icon name="timecard" size={12} />Shift {card.shift}</button>
                      : <span className="tc-shift-link static"><Icon name="timecard" size={12} />Shift {card.shift}</span>}
                  </div>
                </th>
                <th colSpan={cols.length} className="tc-jobbar" title={`${card.job_number}: ${card.job_name || ''}`}>
                  <span className="tc-jobbar-text">{card.job_number}: {(card.job_name || '').toUpperCase()}</span>
                </th>
                {editable && (
                  <th className="tc-addcol tc-addcol-head" rowSpan={2}>{addLink('col', 'Add Cost Code')}</th>
                )}
                <th className="tc-se-col tc-se-head" rowSpan={2}>Start/End</th>
                <th className="tc-total-col tc-total-head" rowSpan={2}>
                  <span>Total</span>
                  <button type="button" className="tc-weekly-btn" onClick={() => setWeeklyOpen(true)}>
                    <Icon name="search" size={12} />Weekly Hours
                  </button>
                  {emps.length > 0 && (
                    <button type="button" className="tc-weekly-btn" onClick={() => setOtOpen(true)}>
                      <Icon name="timecard" size={12} />OT / 2nd OT
                    </button>
                  )}
                </th>
              </tr>
              <tr className="tc-code-row">
                {cols.map((c) => {
                  const badges = columnBadges(c, full.mats, full.subs);
                  return (
                    <th key={c.id} className={c.hour_code_id ? 'hourcode' : c.change_order_id ? 'co-col' : ''} title={c.description || ''}>
                      <div className="tc-col-head">
                        {c.change_order_id && <div className="co-badge">{coLabel(refs, c.change_order_id)}</div>}
                        <div className="col-code">{c.code}</div>
                        <div className="col-desc">{c.description}</div>
                        {badges.length > 0 && (
                          <div className="tc-badges">
                            {badges.map((b) => <span key={b} className={`tc-badge b-${b}`} title={b === 'N' ? 'Has notes' : 'Has materials or subs'}>{b}</span>)}
                          </div>
                        )}
                        {!c.hour_code_id && <TxnTags lineId={c.id} code={c.code} editable={editable} />}
                        {editable && <button className="x" title="Remove column" onClick={() => confirm(`Remove ${c.code} and its hours from this card?`) && run(db.from('card_cost_code').delete().eq('id', c.id))}>×</button>}
                      </div>
                      {!editable && <div className="tc-col-qtybar">{(!c.hour_code_id && quantityLabel(c)) || ' '}</div>}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {emps.length === 0 && eqs.length === 0 && <tr><td className="sticky muted" colSpan={span}>No employees yet.</td></tr>}
              {rows.map((r) => (r.type === 'emp' ? empRow(r.row)
                : r.type === 'eq' ? eqRow(r.row, r.linked)
                  : <tr key={r.key} className="tc-group-row"><th className="sticky" colSpan={1}>{r.label}</th><td colSpan={span - 1} /></tr>))}
              {editable && !field && (
                <tr className="tc-add-row">
                  <th className="sticky">
                    <div className="tc-add-links">{addLink('emp', 'Add Employee')}{addLink('eq', 'Add Equipment')}</div>
                  </th>
                  <td colSpan={span - 1} />
                </tr>
              )}
              {/* Labor / Equipment subtotals help while typing; HeavyJob's read-only card has none. */}
              {editable && emps.length > 0 && (
                <tr className="subtotal">
                  <th className="sticky">Labor</th>
                  {cols.map((c) => <td key={c.id}>{hrs(colTotal(c.id, 'e', emps))}</td>)}
                  {addCol}<td className="tc-se-col" /><td className="tot">{hrs(empTotal) || '0'}</td>
                </tr>
              )}
              {editable && eqs.length > 0 && (
                <tr className="subtotal">
                  <th className="sticky">Equipment</th>
                  {cols.map((c) => <td key={c.id}>{hrs(colTotal(c.id, 'q', eqs))}</td>)}
                  {addCol}<td className="tc-se-col" /><td className="tot">{hrs(eqTotal) || '0'}</td>
                </tr>
              )}
            </tbody>
            {editable && (
            <tfoot>
              <tr className="tc-qty-row">
                <th className="sticky">Quantity</th>
                {cols.map((c) => (
                  <td key={c.id} className="tc-qty-cell">
                    {c.hour_code_id ? null : (
                      <span className="tc-qty-edit">
                        <input className="tc-qty-in" inputMode="decimal" defaultValue={c.quantity ?? ''} aria-label={`${c.code} quantity`} onBlur={(e) => saveProd(c, 'quantity', e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.target.blur()} />
                        <input className="tc-unit-in" defaultValue={c.unit ?? ''} aria-label={`${c.code} unit`} placeholder="unit" onBlur={(e) => saveProd(c, 'unit', e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.target.blur()} />
                      </span>
                    )}
                  </td>
                ))}
                {addCol}<td className="tc-se-col" /><td />
              </tr>
            </tfoot>
            )}
          </table>
        </div>
      )}

      {weeklyOpen && <WeeklyHoursModal workDate={card.work_date} weekStartDate={ws} rows={weeklyRows()} onClose={() => setWeeklyOpen(false)} />}
      {adding === 'col' && <AddColumn full={full} refs={refs} onClose={() => setAdding(null)} onAdded={reload} />}
      {adding === 'emp' && <AddEmployee full={full} refs={refs} onClose={() => setAdding(null)} onAdded={reload} />}
      {adding === 'eq' && <AddEquipment full={full} refs={refs} onClose={() => setAdding(null)} onAdded={reload} />}
      {otOpen && (
        <OvertimeModal
          entries={emps.flatMap((e) => cols.map((c) => ({ e, c, h: hm[hourKey(c.id, 'e', e.id)] })).filter((x) => x.h && Number(x.h.hours) > 0))}
          editable={editable} saveErr={saveErr}
          onSaved={(row) => setHm((m) => { const k = Object.keys(m).find((x) => m[x]?.id === row.id); return k ? { ...m, [k]: { ...m[k], ...row } } : m; })}
          onClose={() => setOtOpen(false)}
        />
      )}
      {shiftOpen && <ShiftDialog card={card} onClose={() => setShiftOpen(false)} onSaved={async () => { setShiftOpen(false); await reload(); }} />}
    </div>
  );
}

export function ShiftDialog({ card, onClose, onSaved }) {
  const [shift, setShift] = useState(card.shift);
  const [err, setErr] = useState('');
  async function save() {
    if (Number(shift) === card.shift) { onClose(); return; }
    const { error } = await db.from('time_card').update({ shift: Number(shift) }).eq('id', card.id);
    if (error) setErr(lockAwareError(error, { fallback: friendly })); else onSaved();
  }
  return (
    <Modal title="Change shift" onClose={onClose}>
      <label>Shift
        <select value={shift} onChange={(e) => setShift(e.target.value)}>
          {CARD_SHIFTS.map((n) => <option key={n} value={n}>Shift {n}</option>)}
        </select>
      </label>
      <ErrorNote error={err} />
      <div className="actions"><button className="btn primary" onClick={save}>Save</button><button className="btn" onClick={onClose}>Cancel</button></div>
    </Modal>
  );
}

/*
 * OT / 2nd OT for each employee entry on the card (card_hours.ot_hours / ot2_hours). Hours stays
 * the entry's total; Regular is what is left. Saves only the rows that changed.
 */
export function OvertimeModal({ entries, editable, saveErr, onSaved, onClose }) {
  const [vals, setVals] = useState(() => Object.fromEntries(entries.map(({ h }) => [h.id, { ot: hrs(h.ot_hours) || '', ot2: hrs(h.ot2_hours) || '' }])));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function save() {
    setErr('');
    const changed = entries.filter(({ h }) => {
      const v = vals[h.id];
      return Number(v.ot || 0) !== Number(h.ot_hours || 0) || Number(v.ot2 || 0) !== Number(h.ot2_hours || 0);
    });
    for (const { h, e, c } of changed) {
      const problem = checkOtSplit(h.hours, vals[h.id].ot, vals[h.id].ot2);
      if (problem) { setErr(`${empName(e.employee)} · ${c.code}: ${problem}`); return; }
    }
    setBusy(true);
    try {
      for (const { h } of changed) {
        const patch = { ot_hours: Number(vals[h.id].ot || 0), ot2_hours: Number(vals[h.id].ot2 || 0) };
        const rows = mustChange(await db.from('card_hours').update(patch).eq('id', h.id).select(), { fallback: saveErr });
        onSaved({ ...patch, ...(Array.isArray(rows) ? rows[0] : rows), id: h.id });
      }
      onClose();
    } catch (e) { setErr(saveErr ? saveErr(e) : friendly(e)); }
    setBusy(false);
  }
  const set = (id, k, v) => setVals((x) => ({ ...x, [id]: { ...x[id], [k]: v } }));
  return (
    <Modal title="OT / 2nd OT" onClose={onClose}>
      {entries.length === 0 ? <p className="muted">No employee hours on this card yet.</p> : (
        <table className="data tc-ot-table" aria-label="Overtime split">
          <thead><tr><th>Employee</th><th>Cost code</th><th className="num">Hours</th><th className="num">Regular</th><th className="num">OT</th><th className="num">2nd OT</th></tr></thead>
          <tbody>
            {entries.map(({ e, c, h }) => {
              const v = vals[h.id];
              const s = otSplit({ hours: h.hours, ot_hours: v.ot, ot2_hours: v.ot2 });
              const who = `${empName(e.employee)} ${c.code}`;
              return (
                <tr key={h.id}>
                  <td>{empName(e.employee)}</td><td>{c.code}</td>
                  <td className="num">{hrs(s.hours)}</td>
                  <td className="num">{Number.isNaN(s.reg) ? '' : hrs(s.reg) || '0'}</td>
                  <td className="num">{editable ? <input className="hours-in" inputMode="decimal" aria-label={`OT for ${who}`} value={v.ot} onChange={(ev) => set(h.id, 'ot', ev.target.value)} /> : hrs(s.ot) || '0'}</td>
                  <td className="num">{editable ? <input className="hours-in" inputMode="decimal" aria-label={`2nd OT for ${who}`} value={v.ot2} onChange={(ev) => set(h.id, 'ot2', ev.target.value)} /> : hrs(s.ot2) || '0'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <ErrorNote error={err} />
      <div className="actions">
        {editable && <button className="btn primary" disabled={busy} onClick={save}>Save</button>}
        <button className="btn" onClick={onClose}>{editable ? 'Cancel' : 'Close'}</button>
      </div>
    </Modal>
  );
}

// "CO 3" label for a change order id.
export function coLabel(refs, id) {
  const co = (refs.changeOrders || []).find((x) => x.id === id);
  return co ? `CO ${co.co_number}` : 'CO';
}

function AddColumn({ full, refs, onClose, onAdded }) {
  const openCos = (refs.changeOrders || []).filter((c) => c.status === 'open');
  const [coId, setCoId] = useState('');
  const have = new Set(full.cols.filter((c) => (c.change_order_id || '') === coId).map((c) => c.code));
  const [free, setFree] = useState({ code: '', description: '', unit: '' });
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const sort = full.cols.length;

  async function add(row) {
    setErr('');
    const { error } = await db.from('card_cost_code').insert({ card_id: full.card.id, sort, change_order_id: coId || null, ...row });
    if (error) setErr(friendly(error)); else { await onAdded(); onClose(); }
  }
  const s = q.trim().toLowerCase();
  const codes = refs.costCodes.filter((c) => !have.has(c.code) && (!s || `${c.code} ${c.description}`.toLowerCase().includes(s)));

  return (
    <Modal title="Add a column" onClose={onClose}>
      {openCos.length > 0 && (
        <label>Charge to
          <select value={coId} onChange={(e) => setCoId(e.target.value)}>
            <option value="">Base contract</option>
            {openCos.map((c) => <option key={c.id} value={c.id}>Change order {c.co_number}: {c.title}</option>)}
          </select>
          {coId && <span className="small muted">Hours in this column are extra work on the change order. The same cost code can be on the card twice: once for base work, once for the change order.</span>}
        </label>
      )}
      <h3>Job cost codes</h3>
      {refs.costCodes.length === 0 ? (
        <p className="muted small">No cost codes are loaded for job {full.card.job_number} yet. Type one in below, or an admin can import them under Setup.</p>
      ) : (
        <>
          <input placeholder="Search cost codes" value={q} onChange={(e) => setQ(e.target.value)} />
          <ul className="list pick scroll">
            {codes.map((c) => (
              <li key={c.id}><button className="linkish" onClick={() => add({ cost_code_id: c.id, code: c.code, description: c.description, unit: c.unit })}>
                <b>{c.code}</b> {c.description} <small className="muted">{c.unit}</small></button></li>
            ))}
          </ul>
        </>
      )}
      {!coId && (<>
        <h3>Hour codes</h3>
        <div className="chips">
          {refs.hourCodes.filter((h) => !have.has(h.code)).map((h) => (
            <button key={h.id} className="chip" onClick={() => add({ hour_code_id: h.id, code: h.code, description: h.description })}>{h.description}</button>
          ))}
        </div>
      </>)}
      <h3>Other cost code</h3>
      <div className="grid3">
        <input placeholder="Code" value={free.code} onChange={(e) => setFree({ ...free, code: e.target.value })} />
        <input placeholder="Description" value={free.description} onChange={(e) => setFree({ ...free, description: e.target.value })} />
        <input placeholder="Unit" value={free.unit} onChange={(e) => setFree({ ...free, unit: e.target.value })} />
      </div>
      <button className="btn" disabled={!free.code.trim()} onClick={() => add({ code: free.code.trim(), description: free.description.trim() || null, unit: free.unit.trim() || null })}>Add</button>
      <ErrorNote error={err} />
    </Modal>
  );
}

function AddEmployee({ full, refs, onClose, onAdded }) {
  const [q, setQ] = useState('');
  const [err, setErr] = useState('');
  const [added, setAdded] = useState(new Set(full.emps.map((e) => e.employee_id)));
  const s = q.trim().toLowerCase();
  const list = refs.employees.filter((e) => e.active && !added.has(e.id) &&
    (!s || `${e.employee_no} ${e.first_name} ${e.last_name}`.toLowerCase().includes(s))).slice(0, 60);

  async function add(e) {
    setErr('');
    const { error } = await db.from('card_employee').insert({ card_id: full.card.id, employee_id: e.id, pay_class_id: e.pay_class_id, sort: full.emps.length + added.size });
    if (error) setErr(friendly(error)); else setAdded(new Set([...added, e.id]));
  }
  const close = async () => { await onAdded(); onClose(); };

  return (
    <Modal title="Add employees" onClose={close}>
      <input placeholder="Name or employee number" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      <ul className="list pick scroll">
        {list.map((e) => (
          <li key={e.id}><button className="linkish" onClick={() => add(e)}>{empName(e)} <small className="muted">#{e.employee_no}</small></button></li>
        ))}
        {list.length === 0 && <li className="muted small">No matches. Employees are loaded under Setup.</li>}
      </ul>
      <ErrorNote error={err} />
      <button className="btn primary" onClick={close}>Done</button>
    </Modal>
  );
}

function AddEquipment({ full, refs, onClose, onAdded }) {
  const [q, setQ] = useState('');
  const [err, setErr] = useState('');
  const [added, setAdded] = useState(new Set(full.eqs.map((e) => e.equipment_id)));
  const s = q.trim().toLowerCase();
  const list = refs.equipment.filter((e) => e.active && !added.has(e.id) &&
    (!s || `${e.equipment_no} ${e.description}`.toLowerCase().includes(s))).slice(0, 60);

  async function add(e) {
    setErr('');
    const { error } = await db.from('card_equipment').insert({ card_id: full.card.id, equipment_id: e.id, operator_employee_id: e.default_operator_id, sort: full.eqs.length + added.size });
    if (error) setErr(friendly(error)); else setAdded(new Set([...added, e.id]));
  }
  const close = async () => { await onAdded(); onClose(); };

  return (
    <Modal title="Add equipment" onClose={close}>
      <input placeholder="Equipment number or description" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      <ul className="list pick scroll">
        {list.map((e) => (
          <li key={e.id}><button className="linkish" onClick={() => add(e)}><b>{e.equipment_no}</b> {e.description}</button></li>
        ))}
        {list.length === 0 && <li className="muted small">No matches. Equipment is loaded under Setup.</li>}
      </ul>
      <ErrorNote error={err} />
      <button className="btn primary" onClick={close}>Done</button>
    </Modal>
  );
}
