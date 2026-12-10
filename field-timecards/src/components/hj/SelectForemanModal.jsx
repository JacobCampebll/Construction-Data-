import { useEffect, useMemo, useState } from 'react';
import { db } from '../../lib/supabase.js';
import PickTableModal from './PickTableModal.jsx';

export const foremanName = (r) => `${r.first_name || ''} ${r.last_name || ''}`.trim() || r.name || '';

/*
 * Rows for "Select Foreman": employees flagged is_foreman, plus schedule foremen (v_foremen
 * names) that have no employee row (code blank). [{ key, code, first_name, last_name, active, name }]
 */
export function foremanRows(employees = [], scheduleNames = []) {
  const rows = employees.map((e) => ({
    key: `e:${e.id || e.employee_no}`, code: e.employee_no || '', first_name: e.first_name || '', last_name: e.last_name || '',
    active: e.active !== false, email: e.email || '', employee_id: e.id || null,
  }));
  const known = new Set(rows.map((r) => foremanName(r).toLowerCase()));
  for (const n of scheduleNames) {
    const name = String(n || '').trim();
    if (!name || known.has(name.toLowerCase())) continue;
    known.add(name.toLowerCase());
    const parts = name.split(/\s+/);
    rows.push({ key: `s:${name}`, code: '', first_name: parts.slice(0, -1).join(' ') || name, last_name: parts.length > 1 ? parts[parts.length - 1] : '', active: true, email: '', employee_id: null });
  }
  return rows;
}

/*
 * "Select Foreman" modal: ◉ Active ○ All Foreman, Search:, Code ▲ | First Name | Last Name | Active.
 * onPick(row) with row.name = "First Last". scheduleNames: v_foremen names to merge in.
 */
// multi: tick several foremen; onPick gets the list (each with .name).
export default function SelectForemanModal({ onPick, onClose, scheduleNames = [], multi = false, values = [] }) {
  const [emps, setEmps] = useState(null);
  const [err, setErr] = useState('');
  const [scope, setScope] = useState('active');
  useEffect(() => {
    let live = true;
    db.from('employee').select('id,employee_no,first_name,last_name,email,active').eq('is_foreman', true).order('employee_no').limit(5000)
      .then(({ data, error }) => { if (!live) return; if (error) setErr("Couldn't load the foremen. Check your connection and reopen."); else setEmps(data || []); });
    return () => { live = false; };
  }, []);
  const all = useMemo(() => (emps ? foremanRows(emps, scheduleNames) : []), [emps, scheduleNames]);
  const rows = scope === 'active' ? all.filter((r) => r.active) : all;
  return (
    <PickTableModal
      title="Select Foreman" className="hj-select-foreman"
      toolbar={(
        <div className="hj-pick-radios" role="radiogroup" aria-label="Foreman scope">
          <label className="hj-radio"><input type="radio" name="foreman-scope" checked={scope === 'active'} onChange={() => setScope('active')} />Active</label>
          <label className="hj-radio"><input type="radio" name="foreman-scope" checked={scope === 'all'} onChange={() => setScope('all')} />All Foreman</label>
        </div>
      )}
      columns={[
        { key: 'code', label: 'Code' },
        { key: 'first_name', label: 'First Name' },
        { key: 'last_name', label: 'Last Name' },
        { key: 'active', label: 'Active', text: (r) => (r.active ? 'yes' : 'no'), render: (r) => <input type="checkbox" checked={r.active} readOnly disabled aria-label="Active" /> },
      ]}
      rows={rows} loading={!emps && !err} error={err} rowKey={(r) => r.key}
      multi={multi} values={values}
      onCancel={onClose} onOk={(r) => onPick(multi ? r.map((x) => ({ ...x, name: foremanName(x) })) : { ...r, name: foremanName(r) })}
    />
  );
}
