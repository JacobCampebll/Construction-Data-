import { useEffect, useMemo, useState } from 'react';
import { db } from '../../lib/supabase.js';
import { searchEmployees, upperName } from '../../lib/fieldSafety.js';
import Icon from '../hj/Icon.jsx';
import FieldSheet from './FieldSheet.jsx';

let libraryCache = null;
// Every active employee (the "Library"). A refused query gives an empty list.
export async function loadEmployeeLibrary() {
  if (libraryCache) return libraryCache;
  const { data, error } = await db.from('employee').select('id,employee_no,first_name,last_name,email,phone').eq('active', true)
    .order('last_name').order('first_name').limit(5000);
  if (error) return [];
  libraryCache = data || [];
  return libraryCache;
}
export const resetEmployeeLibrary = () => { libraryCache = null; };

/*
 * Select Employees (HeavyJob): search by name or number, tap to tick (✓), Source pill switches
 * between the Library (all active employees) and today's Crew. Done hands back the ticked rows.
 */
export default function EmployeePickerModal({ title = 'Select Employees', crew = null, initial = [], onDone, onClose }) {
  const [lib, setLib] = useState(null);
  const [source, setSource] = useState('library');
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState(() => new Map(initial.map((e) => [e.id, e])));
  useEffect(() => { let live = true; loadEmployeeLibrary().then((r) => live && setLib(r)); return () => { live = false; }; }, []);
  const list = useMemo(() => searchEmployees(source === 'crew' ? crew || [] : lib || [], q), [source, crew, lib, q]);
  const toggle = (e) => setPicked((m) => { const n = new Map(m); if (n.has(e.id)) n.delete(e.id); else n.set(e.id, e); return n; });
  return (
    <FieldSheet title={title} onClose={onClose} side="center" className="fa-emp-sheet"
      actions={<button type="button" className="fa-link" onClick={() => onDone([...picked.values()])}>Done</button>}>
      <input type="search" className="fa-search" placeholder="Search" aria-label="Search employees" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="fa-emp-source">
        <button type="button" className="fa-pill" aria-label={`Source: ${source === 'crew' ? 'Crew' : 'Library'}`} disabled={!crew}
          onClick={() => setSource(source === 'crew' ? 'library' : 'crew')}>Source: {source === 'crew' ? 'Crew' : 'Library'}</button>
        <span className="fa-muted">{picked.size} selected</span>
      </div>
      {(source === 'library' ? lib === null : crew === null) ? <p className="fa-muted">Loading…</p> : !list.length ? <p className="fa-muted">No employees</p> : (
        <ul className="fa-list fa-emp-list" aria-label="Employees">
          {list.map((e) => (
            <li key={e.id}>
              <button type="button" className="fa-row" aria-pressed={picked.has(e.id)} onClick={() => toggle(e)}>
                <span className="fa-row-label"><b>{upperName(e)}{e.employee_no ? ` (${e.employee_no})` : ''}</b></span>
                {picked.has(e.id) && <span className="fa-row-check"><Icon name="check" size={20} /></span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </FieldSheet>
  );
}
