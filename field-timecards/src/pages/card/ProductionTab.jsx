import { useEffect, useState } from 'react';
import { db, must, friendly } from '../../lib/supabase.js';
import { qty } from '../../lib/csv.js';

export default function ProductionTab({ full, editable, setErr }) {
  const cols = full.cols.filter((c) => !c.hour_code_id);
  const [prog, setProg] = useState({});

  useEffect(() => {
    if (!cols.length) return;
    db.from('v_cost_code_progress').select('*').eq('job_number', full.card.job_number)
      .in('code', cols.map((c) => c.code))
      .then(({ data }) => setProg(Object.fromEntries((data || []).map((r) => [r.code, r]))));
  }, [full.card.job_number, cols.length]);

  async function save(c, field, raw) {
    let v = typeof raw === 'string' ? raw.trim() : raw;
    if (field === 'quantity') v = v === '' ? null : Number(v);
    else if (v === '') v = null;
    if (field === 'quantity' && v !== null && Number.isNaN(v)) { setErr('Quantity must be a number.'); return; }
    if ((c[field] ?? null) === v || Number(c[field]) === v) return;
    try {
      must(await db.from('card_cost_code').update({ [field]: v }).eq('id', c.id));
      c[field] = v;
      setErr('');
    } catch (e) { setErr(friendly(e)); }
  }

  if (!cols.length) return <section className="panel"><p className="muted">Add cost codes on the Hours tab first.</p></section>;

  return (
    <section className="panel stack">
      {cols.map((c) => {
        const p = prog[c.code];
        return (
          <div key={c.id} className="prod-card">
            <div className="row-between">
              <div><b>{c.code}</b> {c.description}</div>
              {p?.budget_qty != null && (
                <div className="small muted">Budget {qty(p.budget_qty)} {c.unit} · to date {qty(p.qty_to_date)} · {p.pct_complete ?? 0}%</div>
              )}
            </div>
            <div className="grid-prod">
              <label>Quantity
                <input inputMode="decimal" defaultValue={c.quantity ?? ''} disabled={!editable} onBlur={(e) => save(c, 'quantity', e.target.value)} />
              </label>
              <label>Unit
                <input defaultValue={c.unit ?? ''} disabled={!editable} onBlur={(e) => save(c, 'unit', e.target.value)} />
              </label>
            </div>
            <label>Internal notes
              <textarea rows={2} defaultValue={c.internal_note ?? ''} disabled={!editable} onBlur={(e) => save(c, 'internal_note', e.target.value)} />
            </label>
            <label>Inspector notes
              <textarea rows={2} defaultValue={c.inspector_note ?? ''} disabled={!editable} onBlur={(e) => save(c, 'inspector_note', e.target.value)} />
            </label>
          </div>
        );
      })}
    </section>
  );
}
