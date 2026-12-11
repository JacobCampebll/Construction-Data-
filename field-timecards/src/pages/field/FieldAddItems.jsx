import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { db, friendly } from '../../lib/supabase.js';
import { addItemOptions, filterItems, addItemRow } from '../../lib/fieldApp.js';
import * as queue from '../../lib/fieldQueue.js';
import { ErrorNote } from '../../components/ui.jsx';
import Icon from '../../components/hj/Icon.jsx';
import { useField } from '../../components/field/context.js';
import FieldPageHeader from '../../components/field/FieldPageHeader.jsx';
import FieldMenu from '../../components/field/FieldMenu.jsx';
import FieldSheet from '../../components/field/FieldSheet.jsx';
import { useDayCard } from './useDayCard.js';
import { NoJob } from './FieldCommon.jsx';

const SOURCES = [['job', 'Job'], ['library', 'Library'], ['vendors', 'Vendors']];
const SORTS = [['material', 'Material'], ['vendor', 'Vendor'], ['recent', 'Recently used']];
const TYPES = [['all', 'All'], ['materials', 'Materials'], ['sub', 'Subcontractors']];
const soft = async (q) => { try { const r = await q; return r.error ? [] : r.data || []; } catch { return []; } };

function Pill({ label, options, value, onChange }) {
  const text = (options.find(([k]) => k === value) || [])[1];
  return (
    <FieldMenu
      trigger={<>{label}: <b>{text}</b><Icon name="down" size={12} /></>} ariaLabel={`${label}: ${text}`} buttonClass="fa-pill" align="left"
      items={options.map(([k, l]) => ({ key: k, label: l, icon: k === value ? 'check' : undefined, onClick: () => onChange(k) }))}
    />
  );
}

/*
 * Add Items (HeavyJob): pick materials and subcontractors on the left (Source / Sort / Type and a
 * search), see them under ITEMS TO ADD on the right, then Next for quantities and Add.
 */
export default function FieldAddItems() {
  const f = useField();
  const nav = useNavigate();
  const dc = useDayCard({ withFull: true });
  const [source, setSource] = useState('job');
  const [sort, setSort] = useState('material');
  const [type, setType] = useState('all');
  const [q, setQ] = useState('');
  const [data, setData] = useState(null);
  const [staged, setStaged] = useState([]);
  const [editList, setEditList] = useState(false);
  const [step, setStep] = useState(1);
  const [lines, setLines] = useState({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const jobNo = f.job?.job_number || '';

  useEffect(() => {
    if (!jobNo) return undefined;
    let live = true;
    (async () => {
      const [jobMats, jobSubs, library, vendors] = await Promise.all([
        soft(db.from('v_material_detail').select('item,unit,vendor,cost_type,work_date').eq('job_number', jobNo).order('work_date', { ascending: false }).limit(2000)),
        soft(db.from('v_sub_detail').select('subcontractor,unit,work_date').eq('job_number', jobNo).order('work_date', { ascending: false }).limit(2000)),
        soft(db.from('material').select('id,code,description,unit,cost_type,default_vendor_id').eq('active', true).order('description')),
        soft(db.from('vendor').select('id,vendor_no,name').eq('active', true).order('name')),
      ]);
      if (live) setData({ jobMats, jobSubs, library, vendors });
    })();
    return () => { live = false; };
  }, [jobNo, f.refreshKey]);

  if (!f.job) return <NoJob title="Add Items" />;

  const options = data ? filterItems(addItemOptions(source, data), { type, sort, q }) : [];
  const isStaged = (i) => staged.some((s) => s.key === i.key);
  const toggle = (i) => setStaged((s) => (s.some((x) => x.key === i.key) ? s.filter((x) => x.key !== i.key) : [...s, i]));
  const move = (idx, d) => setStaged((s) => { const n = [...s]; const [x] = n.splice(idx, 1); n.splice(idx + d, 0, x); return n; });
  const line = (k) => lines[k] || {};
  const setLine = (k, patch) => setLines((m) => ({ ...m, [k]: { ...m[k], ...patch } }));
  const costCols = (dc.full?.cols || []).filter((c) => !c.hour_code_id);

  async function add() {
    setBusy(true); setErr('');
    try {
      const id = dc.card?.id || await dc.create(1);
      const start = (dc.full?.mats?.length || 0) + (dc.full?.subs?.length || 0);
      let kept = 0;
      for (const [i, item] of staged.entries()) {
        const { table, row } = addItemRow(item, line(item.key), id, start + i);
        try {
          const { error } = await db.from(table).insert(row);
          if (error) throw error;
        } catch (e) {
          if (!queue.isNetworkError(e)) throw e;
          queue.enqueue({ kind: table === 'card_sub' ? 'sub' : 'material', job: jobNo, date: f.date, payload: { row } });
          kept += 1;
        }
      }
      f.notify(kept ? 'Saved on this iPad — will send when online' : `Added ${staged.length} item${staged.length === 1 ? '' : 's'}`);
      nav('/field/materials');
    } catch (e) { setErr(friendly(e)); }
    setBusy(false);
  }

  return (
    <div className="fa-page fa-additems">
      <FieldPageHeader
        back={{ label: `Materials (${jobNo})`, to: '/field/materials' }} title={`Add Items (${jobNo})`}
        actions={[
          { key: 'refresh', label: 'Refresh', icon: 'refresh', onClick: () => f.openRefresh() },
          { key: 'next', label: 'Next', disabled: !staged.length, onClick: () => setStep(2) },
        ]}
      />
      <p className="fa-muted fa-caption">Select materials, subcontractors, or expenses to add to your job date</p>
      <ErrorNote error={err || dc.err} />
      <div className="fa-split fa-split-half">
        <section className="fa-split-master" aria-label="Items">
          <div className="fa-pills">
            <Pill label="Source" options={SOURCES} value={source} onChange={setSource} />
            <Pill label="Sort" options={SORTS} value={sort} onChange={setSort} />
            <Pill label="Type" options={TYPES} value={type} onChange={setType} />
          </div>
          <input className="fa-search" type="search" placeholder="Search" aria-label="Search items" value={q} onChange={(e) => setQ(e.target.value)} />
          {data === null ? <p className="fa-muted">Loading…</p> : options.length === 0 ? <p className="fa-empty">No items</p> : (
            <ul className="fa-list fa-pick" aria-label="Item list">
              {options.map((i) => (
                <li key={i.key}>
                  <button type="button" className={`fa-row${isStaged(i) ? ' on' : ''}`} aria-pressed={isStaged(i)} onClick={() => toggle(i)}>
                    <span className="fa-row-label"><b>{i.name}</b><small className="fa-muted">{[i.type === 'sub' ? 'Subcontractor' : i.unit, i.vendor].filter(Boolean).join(' · ')}</small></span>
                    {isStaged(i) && <Icon name="check" size={18} className="fa-row-check" />}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="fa-split-detail" aria-label="Items to add">
          <div className="fa-detail-head"><h2 className="fa-section-label">ITEMS TO ADD</h2>
            <button type="button" className="fa-link" disabled={!staged.length} onClick={() => setEditList(!editList)}>{editList ? 'Done' : 'Edit List'}</button>
          </div>
          {staged.length === 0 ? <p className="fa-empty">Tap items on the left to add them</p> : (
            <ul className="fa-list" aria-label="Staged items">
              {staged.map((i, idx) => (
                <li key={i.key} className="fa-row">
                  <span className="fa-row-label"><b>{i.name}</b><small className="fa-muted">{i.type === 'sub' ? 'Subcontractor' : 'Material'}</small></span>
                  {editList && (
                    <span className="fa-row-tools">
                      <button type="button" className="fa-icon-btn" aria-label={`Move ${i.name} up`} disabled={idx === 0} onClick={() => move(idx, -1)}><Icon name="up" size={16} /></button>
                      <button type="button" className="fa-icon-btn" aria-label={`Move ${i.name} down`} disabled={idx === staged.length - 1} onClick={() => move(idx, 1)}><Icon name="down" size={16} /></button>
                      <button type="button" className="fa-icon-btn" aria-label={`Remove ${i.name}`} onClick={() => toggle(i)}><Icon name="x" size={16} /></button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      {step === 2 && (
        <FieldSheet title="Quantities" onClose={() => setStep(1)} side="bottom"
          actions={<button type="button" className="fa-btn primary" disabled={busy || !staged.length} onClick={add}>Add</button>}>
          <ul className="fa-qty-list" aria-label="Quantities">
            {staged.map((i) => (
              <li key={i.key} className="fa-qty-row">
                <b>{i.name}</b>
                <label>Quantity<input inputMode="decimal" aria-label={`Quantity for ${i.name}`} value={line(i.key).quantity ?? ''} onChange={(e) => setLine(i.key, { quantity: e.target.value })} /></label>
                <label>Unit<input aria-label={`Unit for ${i.name}`} value={line(i.key).unit ?? i.unit ?? ''} onChange={(e) => setLine(i.key, { unit: e.target.value })} /></label>
                <label>Cost code
                  <select aria-label={`Cost code for ${i.name}`} value={line(i.key).card_cost_code_id || ''} onChange={(e) => setLine(i.key, { card_cost_code_id: e.target.value })}>
                    <option value="" />
                    {costCols.map((c) => <option key={c.id} value={c.id}>{c.code} {c.description}</option>)}
                  </select>
                </label>
                {i.type === 'material' && (<>
                  <label>Loads<input inputMode="numeric" aria-label={`Loads for ${i.name}`} value={line(i.key).loads ?? ''} onChange={(e) => setLine(i.key, { loads: e.target.value })} /></label>
                  <label>Ticket<input aria-label={`Ticket for ${i.name}`} value={line(i.key).ticket_number ?? ''} onChange={(e) => setLine(i.key, { ticket_number: e.target.value })} /></label>
                </>)}
              </li>
            ))}
          </ul>
          <ErrorNote error={err} />
        </FieldSheet>
      )}
    </div>
  );
}
