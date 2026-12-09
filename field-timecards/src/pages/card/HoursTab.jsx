import { useEffect, useMemo, useState } from 'react';
import { db, must, friendly } from '../../lib/supabase.js';
import { empName, hoursMap, hourKey } from '../../lib/cards.js';
import { weekStartOf, addDays } from '../../lib/dates.js';
import { useSession } from '../../lib/session.jsx';
import { hrs } from '../../lib/csv.js';
import { Modal, ErrorNote } from '../../components/ui.jsx';

export default function HoursTab({ full, refs, editable, reload, reloadHeader, setErr }) {
  const { card, cols, emps, eqs } = full;
  const { weekStart, isOffice } = useSession();
  const [hm, setHm] = useState(() => hoursMap(full.hours));
  const [week, setWeek] = useState({});
  const [adding, setAdding] = useState(null);

  useEffect(() => setHm(hoursMap(full.hours)), [full.hours]);

  // hours on this person / machine from other cards in the same pay week
  useEffect(() => {
    const ws = weekStartOf(card.work_date, weekStart);
    const empIds = emps.map((e) => e.employee_id);
    const eqIds = eqs.map((q) => q.equipment_id);
    if (!empIds.length && !eqIds.length) { setWeek({}); return; }
    const ors = [];
    if (empIds.length) ors.push(`employee_id.in.(${empIds.join(',')})`);
    if (eqIds.length) ors.push(`equipment_id.in.(${eqIds.join(',')})`);
    db.from('v_hours_detail').select('employee_id,equipment_id,hours')
      .gte('work_date', ws).lte('work_date', addDays(ws, 6))
      .neq('card_id', card.id).neq('status', 'rejected')
      .or(ors.join(','))
      .then(({ data }) => {
        const w = {};
        for (const r of data || []) {
          const k = r.employee_id ? `e:${r.employee_id}` : `q:${r.equipment_id}`;
          w[k] = (w[k] || 0) + Number(r.hours);
        }
        setWeek(w);
      });
  }, [card.id, card.work_date, weekStart, emps.length, eqs.length]);

  const pcCode = useMemo(() => Object.fromEntries(refs.payClasses.map((p) => [p.id, p.code])), [refs.payClasses]);
  const val = (colId, kind, rowId) => Number(hm[hourKey(colId, kind, rowId)]?.hours || 0);
  const rowTotal = (kind, rowId) => cols.reduce((s, c) => s + val(c.id, kind, rowId), 0);
  const colTotal = (colId, kind, rows) => rows.reduce((s, r) => s + val(colId, kind, r.id), 0);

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
        const row2 = must(await db.from('card_hours').update({ hours: v }).eq('id', cur.id).select().single());
        setHm((m) => ({ ...m, [k]: row2 }));
      } else {
        const ins = { card_id: card.id, card_cost_code_id: col.id, hours: v };
        if (kind === 'e') ins.card_employee_id = row.id; else ins.card_equipment_id = row.id;
        const row2 = must(await db.from('card_hours').insert(ins).select().single());
        setHm((m) => ({ ...m, [k]: row2 }));
      }
      if (card.status === 'approved') reloadHeader();
    } catch (e) { setErr(friendly(e)); }
  }

  async function run(p) {
    try { must(await p); await reload(); } catch (e) { setErr(friendly(e)); }
  }

  const cell = (col, kind, row) => {
    const cur = hm[hourKey(col.id, kind, row.id)];
    return (
      <td key={col.id} className="cell">
        <input
          key={`${cur?.id || 'n'}:${cur?.hours ?? ''}`}
          className="hours-in"
          type="text"
          inputMode="decimal"
          defaultValue={hrs(cur?.hours)}
          disabled={!editable}
          aria-label={`${col.code} hours`}
          onFocus={(e) => e.target.select()}
          onBlur={(e) => saveCell(col, kind, row, e.target.value.trim())}
          onKeyDown={(e) => e.key === 'Enter' && e.target.blur()}
        />
      </td>
    );
  };

  const empTotal = emps.reduce((s, e) => s + rowTotal('e', e.id), 0);
  const eqTotal = eqs.reduce((s, q) => s + rowTotal('q', q.id), 0);

  return (
    <section className="panel">
      {editable && (
        <div className="actions compact">
          <button className="btn small" onClick={() => setAdding('col')}>+ Cost code</button>
          <button className="btn small" onClick={() => setAdding('emp')}>+ Employee</button>
          <button className="btn small" onClick={() => setAdding('eq')}>+ Equipment</button>
        </div>
      )}

      {cols.length === 0 ? (
        <p className="muted">Add a cost code (or an hour code like Weather or PTO) to start entering hours.</p>
      ) : (
        <div className="grid-scroll">
          <table className="hours-grid">
            <thead>
              <tr>
                <th className="sticky">Crew</th>
                {cols.map((c) => (
                  <th key={c.id} className={c.hour_code_id ? 'hourcode' : c.change_order_id ? 'co-col' : ''} title={c.description || ''}>
                    {c.change_order_id && <div className="co-badge">{coLabel(refs, c.change_order_id)}</div>}
                    <div className="col-code">{c.code}</div>
                    <div className="col-desc">{c.description}</div>
                    {editable && <button className="x" title="Remove column" onClick={() => confirm(`Remove ${c.code} and its hours from this card?`) && run(db.from('card_cost_code').delete().eq('id', c.id))}>×</button>}
                  </th>
                ))}
                <th className="tot">Day</th>
                <th className="tot" title={isOffice ? 'Pay week, all cards' : 'Pay week, your cards'}>Week</th>
              </tr>
            </thead>
            <tbody>
              {emps.length === 0 && <tr><td className="sticky muted" colSpan={cols.length + 3}>No employees yet.</td></tr>}
              {emps.map((e) => {
                const day = rowTotal('e', e.id);
                const wk = (week[`e:${e.employee_id}`] || 0) + day;
                return (
                  <tr key={e.id}>
                    <th className="sticky rowhead">
                      <div className="rowname">{empName(e.employee)}
                        {editable && <button className="x" title="Remove from card" onClick={() => confirm(`Remove ${empName(e.employee)} from this card?`) && run(db.from('card_employee').delete().eq('id', e.id))}>×</button>}
                      </div>
                      {editable ? (
                        <select className="mini" value={e.pay_class_id || ''} onChange={(ev) => run(db.from('card_employee').update({ pay_class_id: ev.target.value || null }).eq('id', e.id))}>
                          <option value="">(no class)</option>
                          {refs.payClasses.map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}
                        </select>
                      ) : <div className="muted small">{pcCode[e.pay_class_id] || ''}</div>}
                    </th>
                    {cols.map((c) => cell(c, 'e', e))}
                    <td className="tot">{hrs(day) || '0'}</td>
                    <td className={`tot ${wk > 40 ? 'over' : ''}`}>{hrs(wk) || '0'}</td>
                  </tr>
                );
              })}
              {emps.length > 0 && (
                <tr className="subtotal">
                  <th className="sticky">Labor</th>
                  {cols.map((c) => <td key={c.id}>{hrs(colTotal(c.id, 'e', emps))}</td>)}
                  <td className="tot">{hrs(empTotal) || '0'}</td><td />
                </tr>
              )}

              {eqs.length > 0 && <tr className="section"><th className="sticky" colSpan={1}>Equipment</th><td colSpan={cols.length + 2} /></tr>}
              {eqs.map((q) => {
                const day = rowTotal('q', q.id);
                const wk = (week[`q:${q.equipment_id}`] || 0) + day;
                const crew = emps.map((e) => e.employee).filter(Boolean);
                if (q.operator && !crew.some((x) => x.id === q.operator.id)) crew.push(q.operator);
                return (
                  <tr key={q.id}>
                    <th className="sticky rowhead">
                      <div className="rowname">{q.equipment?.equipment_no} <small>{q.equipment?.description}</small>
                        {editable && <button className="x" title="Remove from card" onClick={() => confirm('Remove this equipment from the card?') && run(db.from('card_equipment').delete().eq('id', q.id))}>×</button>}
                      </div>
                      {editable ? (
                        <select className="mini" value={q.operator_employee_id || ''} onChange={(ev) => run(db.from('card_equipment').update({ operator_employee_id: ev.target.value || null }).eq('id', q.id))}>
                          <option value="">(no operator)</option>
                          {crew.map((x) => <option key={x.id} value={x.id}>{empName(x)}</option>)}
                        </select>
                      ) : <div className="muted small">{q.operator ? empName(q.operator) : ''}</div>}
                    </th>
                    {cols.map((c) => cell(c, 'q', q))}
                    <td className="tot">{hrs(day) || '0'}</td>
                    <td className="tot">{hrs(wk) || '0'}</td>
                  </tr>
                );
              })}
              {eqs.length > 0 && (
                <tr className="subtotal">
                  <th className="sticky">Equipment</th>
                  {cols.map((c) => <td key={c.id}>{hrs(colTotal(c.id, 'q', eqs))}</td>)}
                  <td className="tot">{hrs(eqTotal) || '0'}</td><td />
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {adding === 'col' && <AddColumn full={full} refs={refs} onClose={() => setAdding(null)} onAdded={reload} />}
      {adding === 'emp' && <AddEmployee full={full} refs={refs} onClose={() => setAdding(null)} onAdded={reload} />}
      {adding === 'eq' && <AddEquipment full={full} refs={refs} onClose={() => setAdding(null)} onAdded={reload} />}
    </section>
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
