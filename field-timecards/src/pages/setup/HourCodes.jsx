import { useState } from 'react';
import { db, must, friendly } from '../../lib/supabase.js';
import { useLoad, ErrorNote, Modal } from '../../components/ui.jsx';
import { AddButton } from '../../components/hj/Buttons.jsx';
import Icon from '../../components/hj/Icon.jsx';
import { useSettings } from '../Admin.jsx';
import { putSetupValue, getSetupValue, LOCAL_NOTE } from '../../lib/setupStore.js';

/*
 * Non-Work Hour Codes (G1/G2): HeavyJob's "The hour code affects:" matrix.
 * Flags live in hour_code.affects_* (and applies_to_equipment). FB-HC: when a row lacks those
 * keys the database does not have them yet, so the defaults show read-only and Paid keeps working.
 * FB-HCEQ: Equipment Cost is kept in setting equipment_hour_code_cost.
 */
export const AFFECTS = [
  ['affects_labor_cost', 'Labor Cost', false],
  ['affects_total_hours', 'Total Hours', true],
  ['affects_approvals', 'Time Card Approvals', true],
  ['affects_overtime', 'Overtime Calculation', false],
  ['affects_productivity', 'Productivity Hours', false],
];
export const EQUIP_AFFECTS = [
  ['affects_total_hours', 'Total Hours', true],
  ['affects_productivity', 'Productivity Hours', false],
];
export const EQUIP_COST_KEY = 'equipment_hour_code_cost';
export const EQUIP_COSTS = ['Total Rate', 'Ownership Rate', 'Operating Rate', 'None'];
export const FLAGS_MISSING_NOTE = 'Flags are not stored in this database yet';

export const hasFlags = (rows) => rows.length > 0 && rows.every((r) => 'affects_total_hours' in r);
export const flagOf = (row, [k, , def]) => (k in row && row[k] != null ? Boolean(row[k]) : def);
export const equipmentCodes = (rows) => (rows.some((r) => 'applies_to_equipment' in r) ? rows.filter((r) => r.applies_to_equipment === true) : rows);
export const equipmentCost = (map, code) => (map && typeof map === 'object' && EQUIP_COSTS.includes(map[code]) ? map[code] : 'Total Rate');

const TABS = [['employees', 'Employees', 'user'], ['equipment', 'Equipment', 'equipment']];

export function HourCodes() {
  const [tab, setTab] = useState('employees');
  const data = useLoad(async () => must(await db.from('hour_code').select('*').order('code')), []);
  const st = useSettings();
  const [edit, setEdit] = useState(null);
  const rows = data.data || [];
  const flags = hasFlags(rows);
  const eq = tab === 'equipment';
  const list = (eq ? equipmentCodes(rows) : rows).slice().sort((a, b) => String(a.code).localeCompare(String(b.code)));
  const costMap = getSetupValue(st.s, EQUIP_COST_KEY, {});
  const cols = eq ? EQUIP_AFFECTS : AFFECTS;
  const span = cols.length + (eq ? 1 : 0);
  return (
    <section className="stack hc">
      <div className="hj-tabs folder" role="tablist" aria-label="Hour code type">
        {TABS.map(([k, l, icon]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><Icon name={icon} size={12} />{l}</button>
        ))}
      </div>
      <div className="hj-tab-body stack" role="tabpanel" aria-label={eq ? 'Equipment' : 'Employees'}>
        <div className="hj-toolbar"><AddButton onClick={() => setEdit({ row: {}, eq })}>Add Hour Code</AddButton></div>
        <ErrorNote error={data.error} />
        {!flags && rows.length > 0 && <p className="small muted hc-note">{FLAGS_MISSING_NOTE}</p>}
        <div className="grid-scroll">
          <table className="data hj-dt hc-table" aria-label={eq ? 'Equipment hour codes' : 'Employee hour codes'}>
            <thead>
              <tr className="hj-band-row"><th colSpan={2} /><th colSpan={span} className="hj-band">The hour code affects:</th><th /></tr>
              <tr>
                <th aria-sort="ascending">Code ▲</th><th>Description</th>
                {eq && <th>Equipment Cost</th>}
                {cols.map(([k, l]) => <th key={k} className="hc-flag">{l}</th>)}
                <th className="hc-edit"><span className="sr-only">Edit</span></th>
              </tr>
            </thead>
            <tbody>
              {list.length === 0 && <tr><td colSpan={span + 3} className="muted">No hour codes.</td></tr>}
              {list.map((r) => (
                <tr key={r.id ?? r.code} className={r.active === false ? 'muted' : ''}>
                  <td>{r.code}</td>
                  <td>{r.description}</td>
                  {eq && <td>{equipmentCost(costMap, r.code)}</td>}
                  {cols.map((c) => <td key={c[0]} className="hc-flag">{flagOf(r, c) ? <span aria-label={`${c[1]}: yes`}>✓</span> : ''}</td>)}
                  <td className="hc-edit"><button type="button" className="hj-link-btn" aria-label={`Edit ${r.code}`} onClick={() => setEdit({ row: r, eq })}><Icon name="pencil" size={12} />Edit</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="hj-dt-bottom">
          <span className="hj-dt-info">{list.length ? `Showing 1 to ${list.length} of ${list.length} entries` : 'Showing 0 to 0 of 0 entries'}</span>
        </div>
      </div>
      {edit && (
        <HourCodeModal
          row={edit.row} eq={edit.eq} flags={flags} costMap={costMap} st={st}
          onClose={() => setEdit(null)} onSaved={() => { setEdit(null); data.reload(); }}
        />
      )}
    </section>
  );
}

function HourCodeModal({ row, eq, flags, costMap, st, onClose, onSaved }) {
  const isNew = !row.id;
  const cols = eq ? EQUIP_AFFECTS : AFFECTS;
  const [v, setV] = useState(() => ({
    code: row.code ?? '', description: row.description ?? '',
    paid: Boolean(row.paid), sort: row.sort ?? '', active: row.active ?? true,
    ...Object.fromEntries(cols.map((c) => [c[0], flagOf(row, c)])),
  }));
  const [cost, setCost] = useState(equipmentCost(costMap, row.code));
  const [err, setErr] = useState('');
  const set = (k, x) => setV((d) => ({ ...d, [k]: x }));
  async function save() {
    setErr('');
    const code = String(v.code).trim();
    const description = String(v.description).trim();
    if (!code) { setErr('Code is required.'); return; }
    if (!description) { setErr('Description is required.'); return; }
    const out = { code, description, paid: Boolean(v.paid), sort: v.sort === '' || v.sort == null ? null : Number(v.sort), active: Boolean(v.active) };
    if (flags) for (const [k] of cols) out[k] = Boolean(v[k]);
    if (isNew && eq && flags) out.applies_to_equipment = true;
    const res = isNew ? await db.from('hour_code').insert({ ...out, source: 'manual' }) : await db.from('hour_code').update(out).eq('id', row.id);
    if (res.error) { setErr(friendly(res.error)); return; }
    if (eq && (cost !== equipmentCost(costMap, row.code) || (row.code && row.code !== code))) {
      const next = { ...(costMap && typeof costMap === 'object' ? costMap : {}) };
      if (row.code && row.code !== code) delete next[row.code];
      next[code] = cost;
      const r = await putSetupValue(st.putMany, EQUIP_COST_KEY, next);
      if (r.local) alert(LOCAL_NOTE);
    }
    onSaved();
  }
  return (
    <Modal title={isNew ? 'Add Hour Code' : `Edit ${row.code}`} onClose={onClose}>
      <div className="stack hc-modal">
        <label>Code *<input aria-label="Code" value={v.code} onChange={(e) => set('code', e.target.value)} /></label>
        <label>Description *<input aria-label="Description" value={v.description} onChange={(e) => set('description', e.target.value)} /></label>
        <fieldset className="hc-affects">
          <legend>The hour code affects:</legend>
          {eq && (
            <label>Equipment Cost
              <select aria-label="Equipment Cost" value={cost} onChange={(e) => setCost(e.target.value)}>
                {EQUIP_COSTS.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
          )}
          {cols.map(([k, l]) => (
            <label key={k} className="check"><input type="checkbox" checked={Boolean(v[k])} disabled={!flags} onChange={(e) => set(k, e.target.checked)} /> {l}</label>
          ))}
          {!flags && <p className="small muted">{FLAGS_MISSING_NOTE}</p>}
        </fieldset>
        <fieldset className="hc-allen">
          <legend>Allen</legend>
          <label className="check"><input type="checkbox" checked={v.paid} onChange={(e) => set('paid', e.target.checked)} /> Paid</label>
          <label>Sort<input aria-label="Sort" inputMode="decimal" value={v.sort} onChange={(e) => set('sort', e.target.value)} /></label>
          <label className="check"><input type="checkbox" checked={v.active} onChange={(e) => set('active', e.target.checked)} /> Active</label>
        </fieldset>
        <ErrorNote error={err} />
        <div className="actions">
          <button type="button" className="btn primary" onClick={save}>Save</button>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </Modal>
  );
}
