import { useEffect, useMemo, useState } from 'react';
import { db } from '../../lib/supabase.js';
import { fetchAllPages } from '../../lib/jobsData.js';
import Icon from '../../components/hj/Icon.jsx';
import FieldSheet from '../../components/field/FieldSheet.jsx';

/*
 * Pieces shared by the Field App Repair Requests and Truck Orders screens.
 */

// A segmented control with 44 px taps. options: [[value, label]].
export function Seg({ label, value, options, onChange }) {
  return (
    <div className="fa-seg fa-req-seg" role="tablist" aria-label={label}>
      {options.map(([k, l]) => (
        <button key={k} type="button" role="tab" aria-selected={value === k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>{l}</button>
      ))}
    </div>
  );
}

// The active fleet (field.equipment), read 1,000 rows a page so units past row 1,000 are listed.
let fleetCache = null;
export function loadFleet() {
  if (!fleetCache) {
    fleetCache = fetchAllPages(() => db.from('equipment').select('id,equipment_no,description').eq('active', true).order('equipment_no'))
      .catch((e) => { fleetCache = null; throw e; });
  }
  return fleetCache;
}
export const resetFleet = () => { fleetCache = null; };

export function useFleet() {
  const [fleet, setFleet] = useState([]);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    loadFleet().then((r) => live && setFleet(r || []), () => live && setError("Couldn't load the unit list. Check your connection and try again."));
    return () => { live = false; };
  }, []);
  return { fleet, error };
}

export const unitText = (r, fleet = []) => {
  const e = fleet.find((x) => x.id === r.equipment_id);
  return e ? `${e.equipment_no} ${e.description || ''}`.trim() : r.equipment_no || '';
};

// Pick a unit: a search box over the whole fleet, 50 rows at a time.
export function UnitSheet({ fleet, value, onPick, onClose }) {
  const [q, setQ] = useState('');
  const [shown, setShown] = useState(50);
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? fleet.filter((x) => `${x.equipment_no} ${x.description || ''}`.toLowerCase().includes(s)) : fleet;
  }, [fleet, q]);
  return (
    <FieldSheet title="Select Unit" onClose={onClose} side="right">
      <input type="search" className="fa-req-search" aria-label="Search units" placeholder="Search unit # or description" value={q} onChange={(e) => { setQ(e.target.value); setShown(50); }} />
      <p className="fa-muted fa-req-count">{rows.length} unit{rows.length === 1 ? '' : 's'}</p>
      <ul className="fa-list" aria-label="Units">
        {rows.slice(0, shown).map((x) => (
          <li key={x.id}>
            <button type="button" className={`fa-row${value === x.id ? ' on' : ''}`} aria-pressed={value === x.id} onClick={() => { onPick(x); onClose(); }}>
              <span className="fa-row-label"><b>{x.equipment_no}</b> {x.description}</span>
              {value === x.id && <span className="fa-row-check"><Icon name="check" size={20} /></span>}
            </button>
          </li>
        ))}
      </ul>
      {rows.length > shown && <button type="button" className="fa-btn fa-req-more" onClick={() => setShown(shown + 50)}>Show more</button>}
    </FieldSheet>
  );
}
