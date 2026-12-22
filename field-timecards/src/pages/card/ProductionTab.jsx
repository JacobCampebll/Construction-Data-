import { useEffect, useRef, useState } from 'react';
import { db, must, friendly } from '../../lib/supabase.js';
import { qty } from '../../lib/csv.js';
import NoteTemplates from '../../components/NoteTemplates.jsx';

// One notes box with the note templates above it. Saves when the box is left.
function PhaseNote({ label, name, value, editable, onSave }) {
  const box = useRef(null);
  return (
    <div className="phase-note">
      {editable && <NoteTemplates label={`${name} templates`} inputRef={box} onInsert={(t) => { box.current.value = t; }} />}
      <label>{label}
        <textarea ref={box} rows={2} defaultValue={value ?? ''} disabled={!editable} onBlur={(e) => onSave(e.target.value)} />
      </label>
    </div>
  );
}

// Notes and budget progress per cost code. Quantity and unit are entered in the
// grid's Quantity row.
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

  if (!cols.length) return <p className="muted small">Add cost codes to the grid first.</p>;

  return (
    <div className="stack">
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
            <PhaseNote label="Internal notes" name={`Internal note ${c.code}`} value={c.internal_note} editable={editable} onSave={(t) => save(c, 'internal_note', t)} />
            <PhaseNote label="Inspector notes" name={`Inspector note ${c.code}`} value={c.inspector_note} editable={editable} onSave={(t) => save(c, 'inspector_note', t)} />
          </div>
        );
      })}
    </div>
  );
}
