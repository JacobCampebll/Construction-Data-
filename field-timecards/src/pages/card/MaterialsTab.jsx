import { coLabel } from './HoursTab.jsx';
import { useEffect, useState } from 'react';
import { db, must, friendly } from '../../lib/supabase.js';
import { qty } from '../../lib/csv.js';
import { niceTime } from '../../lib/dates.js';
import { Modal, ErrorNote } from '../../components/ui.jsx';

const FIELDS = [
  ['item', 'Item', 'text', 'wide'],
  ['cost_type', 'Cost type', 'text'],
  ['quantity', 'Qty', 'number'],
  ['unit', 'Unit', 'text'],
  ['loads', 'Loads', 'int'],
  ['po_number', 'PO', 'text'],
  ['vendor_name', 'Vendor', 'text'],
  ['ticket_number', 'Ticket #', 'text'],
];

export default function MaterialsTab({ full, refs, editable, reload, setErr }) {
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
    try { must(await db.from('card_material').update({ [field]: v }).eq('id', m.id)); m[field] = v; setErr(''); }
    catch (e) { setErr(friendly(e)); }
  }

  async function pickLibrary(m, id) {
    const lib = refs.materials.find((x) => x.id === id);
    if (!lib) return;
    const vendor = refs.vendors.find((v) => v.id === lib.default_vendor_id);
    try {
      must(await db.from('card_material').update({
        material_id: lib.id, item: lib.description, unit: lib.unit, cost_type: lib.cost_type,
        vendor_id: vendor?.id || null, vendor_name: vendor?.name || m.vendor_name,
      }).eq('id', m.id));
      await reload();
    } catch (e) { setErr(friendly(e)); }
  }

  async function addLine() {
    try { must(await db.from('card_material').insert({ card_id: card.id, item: '', sort: mats.length })); await reload(); }
    catch (e) { setErr(friendly(e)); }
  }

  return (
    <section className="panel">
      {editable && (
        <div className="actions compact">
          <button className="btn small" onClick={addLine}>+ Material line</button>
          <button className="btn small primary" onClick={() => setPull(true)}>Pull plant tickets</button>
        </div>
      )}
      <h3>Materials</h3>
      {mats.length === 0 && <p className="muted">No materials. Add a line, or pull the plant tickets for this job and date.</p>}
      <div className="mat-list">
        {mats.map((m) => (
          <div key={m.id} className="mat-card">
            {m.source !== 'manual' && <div className="tag">{m.source === 'plant_ticket' ? 'from plant tickets' : 'from aggregate tickets'}</div>}
            {editable && refs.materials.length > 0 && (
              <select className="mini" value={m.material_id || ''} onChange={(e) => pickLibrary(m, e.target.value)}>
                <option value="">Material library…</option>
                {refs.materials.map((x) => <option key={x.id} value={x.id}>{x.description}</option>)}
              </select>
            )}
            <div className="mat-grid">
              {FIELDS.map(([f, label, type, cls]) => (
                <label key={f} className={cls || ''}>{label}
                  <input defaultValue={m[f] ?? ''} inputMode={type === 'text' ? undefined : 'decimal'} disabled={!editable} onBlur={(e) => update(m, f, e.target.value)} />
                </label>
              ))}
              <label>Received / installed
                <select defaultValue={m.received_installed || ''} disabled={!editable} onChange={(e) => update(m, 'received_installed', e.target.value)}>
                  <option value="">—</option><option value="received">Received</option><option value="installed">Installed</option>
                </select>
              </label>
              <label>Cost code
                <select defaultValue={m.card_cost_code_id || ''} disabled={!editable} onChange={(e) => update(m, 'card_cost_code_id', e.target.value)}>
                  <option value="">—</option>
                  {costCols.map((c) => <option key={c.id} value={c.id}>{c.code} {c.description}{c.change_order_id ? ` (${coLabel(refs, c.change_order_id)})` : ''}</option>)}
                </select>
              </label>
              <CoPick row={m} refs={refs} editable={editable} onChange={(id) => update(m, 'change_order_id', id)} />
            </div>
            {editable && <button className="btn small ghost danger-text" onClick={async () => { try { must(await db.from('card_material').delete().eq('id', m.id)); await reload(); } catch (e) { setErr(friendly(e)); } }}>Remove</button>}
          </div>
        ))}
      </div>
      <SubsSection full={full} refs={refs} editable={editable} reload={reload} setErr={setErr} costCols={costCols} />
      {pull && <PullTickets full={full} onClose={() => setPull(false)} onAdded={reload} />}
    </section>
  );
}

const SUB_FIELDS = [
  ['sub_name', 'Subcontractor', 'text', 'wide'],
  ['description', 'Work done', 'text', 'wide'],
  ['quantity', 'Qty', 'number'],
  ['unit', 'Unit', 'text'],
  ['workers', 'Workers', 'int'],
  ['hours', 'Hours', 'number'],
  ['po_number', 'PO', 'text'],
  ['ticket_number', 'Ticket #', 'text'],
  ['note', 'Note', 'text', 'wide'],
];

function SubsSection({ full, refs, editable, reload, setErr, costCols }) {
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

  async function addLine() {
    try { must(await db.from('card_sub').insert({ card_id: card.id, sub_name: '', sort: subs.length })); await reload(); }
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
        {editable && <button className="btn small" onClick={addLine}>+ Sub line</button>}
      </div>
      {subs.length === 0 && <p className="muted">No subcontractor work on this card.</p>}
      <div className="mat-list">
        {subs.map((x) => (
          <div key={x.id} className="mat-card">
            {editable && refs.vendors.length > 0 && (
              <select className="mini" value={x.vendor_id || ''} onChange={(e) => pickVendor(x, e.target.value)}>
                <option value="">Pick from vendor list…</option>
                {refs.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            )}
            <div className="mat-grid">
              {SUB_FIELDS.map(([f, label, type, cls]) => (
                <label key={f} className={cls || ''}>{label}
                  <input defaultValue={x[f] ?? ''} key={`${x.id}-${f}-${x.vendor_id || ''}`} inputMode={type === 'text' ? undefined : 'decimal'} disabled={!editable} onBlur={(e) => update(x, f, e.target.value)} />
                </label>
              ))}
              <label>Cost code
                <select defaultValue={x.card_cost_code_id || ''} disabled={!editable} onChange={(e) => update(x, 'card_cost_code_id', e.target.value)}>
                  <option value="">—</option>
                  {costCols.map((c) => <option key={c.id} value={c.id}>{c.code} {c.description}{c.change_order_id ? ` (${coLabel(refs, c.change_order_id)})` : ''}</option>)}
                </select>
              </label>
              <CoPick row={x} refs={refs} editable={editable} onChange={(id) => update(x, 'change_order_id', id)} />
            </div>
            {editable && <button className="btn small ghost danger-text" onClick={() => remove(x)}>Remove</button>}
          </div>
        ))}
      </div>
    </>
  );
}

function PullTickets({ full, onClose, onAdded }) {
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

// Change order for a material or sub line. Lines on a change order column belong to it already.
function CoPick({ row, refs, editable, onChange }) {
  const cos = (refs.changeOrders || []).filter((c) => c.status === 'open' || c.id === row.change_order_id);
  if (!cos.length) return null;
  return (
    <label>Change order
      <select defaultValue={row.change_order_id || ''} disabled={!editable} onChange={(e) => onChange(e.target.value)}>
        <option value="">— base contract —</option>
        {cos.map((c) => <option key={c.id} value={c.id}>{c.co_number}: {c.title}</option>)}
      </select>
    </label>
  );
}
