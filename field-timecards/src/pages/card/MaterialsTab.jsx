import { coLabel } from './HoursTab.jsx';
import { useEffect, useState } from 'react';
import { db, must, friendly } from '../../lib/supabase.js';
import { qty } from '../../lib/csv.js';
import { niceTime } from '../../lib/dates.js';
import { Modal, ErrorNote } from '../../components/ui.jsx';

// One table row per line (HeavyJob "Materials and Subcontract Items"). Inputs only
// when the card is editable; plain text otherwise. Every cell saves on blur.
export const MAT_COLUMNS = [
  ['item', 'Item', 'text'],
  ['cost_type', 'Cost Type', 'text'],
  ['quantity', 'Qty', 'number'],
  ['unit', 'Unit', 'text'],
  ['card_cost_code_id', 'Cost Code', 'code'],
  ['vendor_name', 'Vendor', 'text'],
  ['po_number', 'PO', 'text'],
  ['ticket_number', 'Ticket #', 'text'],
  ['loads', 'Loads', 'int'],
  ['received_installed', 'Received/Installed', 'ri'],
  ['change_order_id', 'Change Order', 'co'],
];

export const SUB_COLUMNS = [
  ['sub_name', 'Subcontractor', 'text'],
  ['description', 'Work Done', 'text'],
  ['quantity', 'Qty', 'number'],
  ['unit', 'Unit', 'text'],
  ['card_cost_code_id', 'Cost Code', 'code'],
  ['workers', 'Workers', 'int'],
  ['hours', 'Hours', 'number'],
  ['po_number', 'PO', 'text'],
  ['ticket_number', 'Ticket #', 'text'],
  ['note', 'Note', 'text'],
  ['change_order_id', 'Change Order', 'co'],
];

const RI = { received: 'Received', installed: 'Installed' };
const NUMERIC = new Set(['number', 'int']);

function codeText(costCols, refs, id) {
  const c = costCols.find((x) => x.id === id);
  if (!c) return '';
  return `${c.code}${c.change_order_id ? ` (${coLabel(refs, c.change_order_id)})` : ''}`;
}

function coText(refs, id) {
  const co = (refs.changeOrders || []).find((c) => c.id === id);
  return co ? `${co.co_number}: ${co.title}` : '';
}

// Read-only text for a cell.
export function lineText(row, [field, , type], { costCols = [], refs = {} } = {}) {
  const v = row[field];
  if (type === 'code') return codeText(costCols, refs, v);
  if (type === 'co') return coText(refs, v);
  if (type === 'ri') return RI[v] || '';
  if (type === 'number') return v == null || v === '' ? '' : qty(v);
  return v == null ? '' : String(v);
}

function LineCell({ row, col, editable, costCols, refs, onSave, list }) {
  const [field, label, type] = col;
  const aria = `${label} for ${row.item || row.sub_name || 'line'}`;
  if (!editable) return <td className={NUMERIC.has(type) ? 'num' : ''}>{lineText(row, col, { costCols, refs })}</td>;
  if (type === 'code') {
    return (
      <td><select className="mini" aria-label={aria} defaultValue={row[field] || ''} onChange={(e) => onSave(field, e.target.value)}>
        <option value="" />
        {costCols.map((c) => <option key={c.id} value={c.id}>{c.code} {c.description}{c.change_order_id ? ` (${coLabel(refs, c.change_order_id)})` : ''}</option>)}
      </select></td>
    );
  }
  if (type === 'ri') {
    return (
      <td><select className="mini" aria-label={aria} defaultValue={row[field] || ''} onChange={(e) => onSave(field, e.target.value)}>
        <option value="" /><option value="received">Received</option><option value="installed">Installed</option>
      </select></td>
    );
  }
  if (type === 'co') {
    const cos = (refs.changeOrders || []).filter((c) => c.status === 'open' || c.id === row.change_order_id);
    if (!cos.length) return <td className="muted">Base</td>;
    return (
      <td><select className="mini" aria-label={aria} defaultValue={row[field] || ''} onChange={(e) => onSave(field, e.target.value)}>
        <option value="">Base contract</option>
        {cos.map((c) => <option key={c.id} value={c.id}>{c.co_number}: {c.title}</option>)}
      </select></td>
    );
  }
  return (
    <td>
      <input
        className={`tc-line-in ${NUMERIC.has(type) ? 'num' : ''}`} aria-label={aria} defaultValue={row[field] ?? ''}
        list={list} inputMode={NUMERIC.has(type) ? 'decimal' : undefined}
        onBlur={(e) => onSave(field, e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.target.blur()}
      />
    </td>
  );
}

export function LineTable({ label, columns, rows, editable, costCols, refs, onSave, onRemove, firstList, badge, variant }) {
  if (!rows.length) return <p className="muted tc-empty-row">No matching records found.</p>;
  return (
    <div className={`hj-grid-scroll${variant === 'field' ? ' fa-lines' : ''}`}>
      <table className="hj-table tc-lines" aria-label={label}>
        <thead><tr>{columns.map(([f, l, t]) => <th key={f} className={NUMERIC.has(t) ? 'num' : ''}>{l}</th>)}{editable && <th aria-label="Remove" />}</tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              {columns.map((c, i) => (i === 0 && !editable && badge?.(r)
                ? <td key={c[0]}>{lineText(r, c)} <span className="tag small">{badge(r)}</span></td>
                : <LineCell key={`${c[0]}-${r.vendor_id || ''}-${r.material_id || ''}`} row={r} col={c} editable={editable} costCols={costCols} refs={refs} list={i === 0 ? firstList : undefined} onSave={(f, v) => onSave(r, f, v)} />))}
              {editable && <td><button type="button" className="x" title="Remove line" aria-label="Remove line" onClick={() => onRemove(r)}>×</button></td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const SOURCE_TAG = { plant_ticket: 'plant tickets', aggregate_ticket: 'aggregate tickets' };

// variant 'field' (Field App): no add row on top (the page has Add Items) and touch-sized rows.
export default function MaterialsTab({ full, refs, editable, reload, setErr, variant }) {
  const { card, cols, mats } = full;
  const [pull, setPull] = useState(false);
  const costCols = cols.filter((c) => !c.hour_code_id);

  async function update(m, field, raw) {
    let v = typeof raw === 'string' ? raw.trim() : raw;
    if (v === '') v = null;
    if (v !== null && (field === 'quantity' || field === 'loads')) {
      v = Number(v);
      if (Number.isNaN(v)) { setErr('Enter a number.'); return; }
      if (field === 'loads') v = Math.round(v);
    }
    if (field === 'item' && v === null) v = '';
    if ((m[field] ?? null) === v) return;
    // Typing a library material's name fills its unit, cost type and vendor.
    const lib = field === 'item' && v && refs.materials.find((x) => x.description === v);
    if (lib && lib.id !== m.material_id) { await pickLibrary(m, lib.id); return; }
    try { must(await db.from('card_material').update({ [field]: v }).eq('id', m.id)); m[field] = v; setErr(''); }
    catch (e) { setErr(friendly(e)); }
  }

  function libFields(lib) {
    const vendor = refs.vendors.find((v) => v.id === lib.default_vendor_id);
    return { material_id: lib.id, item: lib.description, unit: lib.unit, cost_type: lib.cost_type, vendor_id: vendor?.id || null, vendor_name: vendor?.name || null };
  }

  async function pickLibrary(m, id) {
    const lib = refs.materials.find((x) => x.id === id);
    if (!lib) return;
    const f = libFields(lib);
    try {
      must(await db.from('card_material').update({ ...f, vendor_name: f.vendor_name || m.vendor_name }).eq('id', m.id));
      await reload();
    } catch (e) { setErr(friendly(e)); }
  }

  async function addLine(libId) {
    const lib = libId && refs.materials.find((x) => x.id === libId);
    try { must(await db.from('card_material').insert({ card_id: card.id, item: '', sort: mats.length, ...(lib ? libFields(lib) : {}) })); await reload(); }
    catch (e) { setErr(friendly(e)); }
  }

  async function remove(m) {
    try { must(await db.from('card_material').delete().eq('id', m.id)); await reload(); } catch (e) { setErr(friendly(e)); }
  }

  // Read-only: one italic line when there is nothing; otherwise the tables, labelled
  // only when both kinds are on the card.
  if (!editable) {
    const subs = full.subs || [];
    if (!mats.length && !subs.length) return <p className="tc-empty-row tc-none">No matching records found.</p>;
    const both = mats.length > 0 && subs.length > 0;
    const noop = () => {};
    return (
      <section className="tc-lines-section">
        {mats.length > 0 && (<>
          {both && <h3>Materials</h3>}
          <LineTable label="Materials" columns={MAT_COLUMNS} rows={mats} editable={false} costCols={costCols} refs={refs} onSave={noop} onRemove={noop} badge={(m) => SOURCE_TAG[m.source]} variant={variant} />
        </>)}
        {subs.length > 0 && (<>
          {both && <h3>Subcontractors</h3>}
          <LineTable label="Subcontractors" columns={SUB_COLUMNS} rows={subs} editable={false} costCols={costCols} refs={refs} onSave={noop} onRemove={noop} variant={variant} />
        </>)}
      </section>
    );
  }

  return (
    <section className="tc-lines-section">
      {editable && variant !== 'field' && (
        <div className="actions compact">
          {refs.materials.length > 0 && (
            <select className="mini tc-pick" aria-label="Pick a material" value="" onChange={(e) => e.target.value && addLine(e.target.value)}>
              <option value="">Pick a material…</option>
              {refs.materials.map((x) => <option key={x.id} value={x.id}>{x.description}</option>)}
            </select>
          )}
          <button className="btn small" onClick={() => addLine()}>+ Material line</button>
          <button className="btn small primary" onClick={() => setPull(true)}>Pull plant tickets</button>
        </div>
      )}
      <h3>Materials</h3>
      {editable && <datalist id={`mat-lib-${card.id}`}>{refs.materials.map((x) => <option key={x.id} value={x.description} />)}</datalist>}
      <LineTable
        label="Materials" columns={MAT_COLUMNS} rows={mats} editable={editable} costCols={costCols} refs={refs}
        onSave={update} onRemove={remove} firstList={`mat-lib-${card.id}`} badge={(m) => SOURCE_TAG[m.source]} variant={variant}
      />
      <SubsSection full={full} refs={refs} editable={editable} reload={reload} setErr={setErr} costCols={costCols} variant={variant} />
      {pull && <PullTickets full={full} onClose={() => setPull(false)} onAdded={reload} />}
    </section>
  );
}

function SubsSection({ full, refs, editable, reload, setErr, costCols, variant }) {
  const { card } = full;
  const subs = full.subs || [];

  async function update(x, field, raw) {
    let v = typeof raw === 'string' ? raw.trim() : raw;
    if (v === '') v = null;
    if (v !== null && ['quantity', 'workers', 'hours'].includes(field)) {
      v = Number(v);
      if (Number.isNaN(v) || v < 0) { setErr('Enter a number of zero or more.'); return; }
      if (field === 'workers') v = Math.round(v);
    }
    if (field === 'sub_name' && v === null) v = '';
    if ((x[field] ?? null) === v) return;
    // Typing a vendor's name links the line to that vendor.
    const vendor = field === 'sub_name' && v && refs.vendors.find((r) => r.name === v);
    if (vendor && vendor.id !== x.vendor_id) { await pickVendor(x, vendor.id); return; }
    try { must(await db.from('card_sub').update({ [field]: v }).eq('id', x.id)); x[field] = v; setErr(''); }
    catch (e) { setErr(friendly(e)); }
  }

  async function pickVendor(x, id) {
    const v = refs.vendors.find((r) => r.id === id);
    try {
      must(await db.from('card_sub').update({ vendor_id: v?.id || null, sub_name: v ? v.name : x.sub_name }).eq('id', x.id));
      await reload();
    } catch (e) { setErr(friendly(e)); }
  }

  async function addLine(vendorId) {
    const v = vendorId && refs.vendors.find((r) => r.id === vendorId);
    try { must(await db.from('card_sub').insert({ card_id: card.id, sub_name: v ? v.name : '', vendor_id: v ? v.id : null, sort: subs.length })); await reload(); }
    catch (e) { setErr(friendly(e)); }
  }

  async function remove(x) {
    try { must(await db.from('card_sub').delete().eq('id', x.id)); await reload(); }
    catch (e) { setErr(friendly(e)); }
  }

  return (
    <>
      <div className="sub-head">
        <h3>Subcontractors</h3>
        {editable && variant !== 'field' && (
          <div className="actions compact">
            {refs.vendors.length > 0 && (
              <select className="mini tc-pick" aria-label="Pick a subcontractor" value="" onChange={(e) => e.target.value && addLine(e.target.value)}>
                <option value="">Pick from vendor list…</option>
                {refs.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            )}
            <button className="btn small" onClick={() => addLine()}>+ Sub line</button>
          </div>
        )}
      </div>
      {editable && <datalist id={`sub-vendors-${card.id}`}>{refs.vendors.map((v) => <option key={v.id} value={v.name} />)}</datalist>}
      <LineTable
        label="Subcontractors" columns={SUB_COLUMNS} rows={subs} editable={editable} costCols={costCols} refs={refs}
        onSave={update} onRemove={remove} firstList={`sub-vendors-${card.id}`} variant={variant}
      />
    </>
  );
}

export function PullTickets({ full, onClose, onAdded }) {
  const { card, mats } = full;
  const [date, setDate] = useState(card.work_date);
  const [plant, setPlant] = useState(null);
  const [agg, setAgg] = useState([]);
  const [mode, setMode] = useState('mix');
  const [sel, setSel] = useState(new Set());
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  // tickets already on the card; a per-mix line stores its tickets as "mix:ref;ref;..."
  const have = new Set(mats.flatMap((m) => (m.source_ref || '').startsWith('mix:') ? m.source_ref.slice(4).split(';') : [m.source_ref]).filter(Boolean));

  useEffect(() => {
    setPlant(null); setErr('');
    Promise.all([
      db.from('v_plant_tickets').select('*').eq('job_number', card.job_number).eq('ticket_date', date).order('date_out'),
      db.from('v_aggregate_tickets').select('*').eq('job_number', card.job_number).eq('ticket_date', date),
    ]).then(([p, a]) => {
      if (p.error || a.error) { setErr(friendly(p.error || a.error)); setPlant([]); return; }
      setPlant(p.data); setAgg(a.data);
      setSel(new Set([...p.data, ...a.data].map((t) => t.ref).filter((r) => !have.has(r))));
    });
  }, [date]);

  const toggle = (ref) => setSel((s) => { const n = new Set(s); n.has(ref) ? n.delete(ref) : n.add(ref); return n; });

  async function add() {
    setBusy(true); setErr('');
    const pick = (plant || []).filter((t) => sel.has(t.ref));
    const pickAgg = agg.filter((t) => sel.has(t.ref));
    let rows = [];
    let sort = mats.length;
    if (mode === 'ticket') {
      rows = pick.map((t) => ({
        card_id: card.id, item: t.mix_description || t.mix_code, cost_type: 'Material', quantity: t.tons, unit: 'TON',
        received_installed: 'received', loads: 1, vendor_name: t.site_name || `Plant ${t.site}`, ticket_number: t.ticket_no,
        source: 'plant_ticket', source_ref: t.ref, sort: sort++,
      }));
    } else {
      const groups = {};
      for (const t of pick) (groups[`${t.site}|${t.mix_code}`] ||= []).push(t);
      rows = Object.values(groups).map((g) => {
        const t0 = g[0];
        const nums = g.map((t) => t.ticket_no).sort();
        return {
          card_id: card.id, item: t0.mix_description || t0.mix_code, cost_type: 'Material',
          quantity: Number(g.reduce((s, t) => s + Number(t.tons), 0).toFixed(2)), unit: 'TON', received_installed: 'received',
          loads: g.length, vendor_name: t0.site_name || `Plant ${t0.site}`,
          ticket_number: g.length === 1 ? nums[0] : `${nums[0]}–${nums[nums.length - 1]} (${g.length})`,
          source: 'plant_ticket', source_ref: `mix:${g.map((t) => t.ref).join(';')}`, sort: sort++,
        };
      });
    }
    rows.push(...pickAgg.map((t) => ({
      card_id: card.id, item: t.product || t.material, cost_type: 'Material', quantity: t.tons, unit: 'TON',
      received_installed: 'received', loads: 1, vendor_name: t.supplier, ticket_number: t.ticket_no,
      source: 'aggregate_ticket', source_ref: t.ref, sort: sort++,
    })));
    rows = rows.filter((r) => !have.has(r.source_ref));
    if (!rows.length) { setErr('Nothing new to add.'); setBusy(false); return; }
    const { error } = await db.from('card_material').insert(rows);
    setBusy(false);
    if (error) setErr(friendly(error)); else { await onAdded(); onClose(); }
  }

  const tons = (plant || []).filter((t) => sel.has(t.ref)).reduce((s, t) => s + Number(t.tons), 0);

  return (
    <Modal title={`Plant tickets · job ${card.job_number}`} onClose={onClose} wide>
      <div className="row-between">
        <label>Ticket date<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <div className="seg">
          <button className={mode === 'mix' ? 'on' : ''} onClick={() => setMode('mix')}>One line per mix</button>
          <button className={mode === 'ticket' ? 'on' : ''} onClick={() => setMode('ticket')}>One line per ticket</button>
        </div>
      </div>
      {plant === null ? <p className="muted">Loading tickets…</p> : (
        <>
          {plant.length === 0 && agg.length === 0 && <p className="muted">No ILS or aggregate tickets for this job on that date.</p>}
          {plant.length > 0 && (
            <div className="grid-scroll">
              <table className="data">
                <thead><tr><th /><th>Ticket</th><th>Time</th><th>Plant</th><th>Mix</th><th className="num">Tons</th><th>Truck</th></tr></thead>
                <tbody>
                  {plant.map((t) => (
                    <tr key={t.ref} className={have.has(t.ref) ? 'dim' : ''}>
                      <td><input type="checkbox" checked={sel.has(t.ref)} disabled={have.has(t.ref)} onChange={() => toggle(t.ref)} /></td>
                      <td>{t.ticket_no}</td><td>{niceTime(t.date_out)}</td><td>{t.site_name || t.site}</td>
                      <td>{t.mix_code} <small className="muted">{t.mix_description}</small></td>
                      <td className="num">{qty(t.tons)}</td><td>{t.truck}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {agg.length > 0 && (
            <>
              <h3>Aggregate tickets</h3>
              <table className="data">
                <tbody>
                  {agg.map((t) => (
                    <tr key={t.ref} className={have.has(t.ref) ? 'dim' : ''}>
                      <td><input type="checkbox" checked={sel.has(t.ref)} disabled={have.has(t.ref)} onChange={() => toggle(t.ref)} /></td>
                      <td>{t.supplier}</td><td>{t.ticket_no}</td><td>{t.product}</td><td className="num">{qty(t.tons)}</td><td>{t.truck}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          <p className="small muted">{sel.size} selected · {qty(tons)} tons of mix</p>
        </>
      )}
      <ErrorNote error={err} />
      <div className="actions">
        <button className="btn primary" disabled={busy || sel.size === 0} onClick={add}>Add to card</button>
        <button className="btn" onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  );
}
