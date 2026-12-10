import { useEffect, useMemo, useState } from 'react';
import { db, must } from '../../lib/supabase.js';
import { useLoad, loadMmrJobs } from '../../components/ui.jsx';
import { namesByEmail } from '../../lib/safetyData.js';
import { empName } from '../../lib/safety.js';

export const sameEmail = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();
export const blank = (v) => (String(v ?? '').trim() || null);
export const FORM_STATUS = { draft: 'Draft', submitted: 'Submitted', locked: 'Locked' };

// HCSS page chrome: gray 20 px title over a 1 px rule, then the page's own filters.
export function SafetyPage({ title, label, className = '', actions, children }) {
  return (
    <div className={`page sf-page sf-hcss ${className}`.trim()} aria-label={title ? undefined : label} role={title ? undefined : 'region'}>
      {title && (
        <div className="sf-title-row">
          <h1 className="sf-title">{title}</h1>
          {actions && <div className="sf-title-actions">{actions}</div>}
        </div>
      )}
      {children}
    </div>
  );
}

export function Select({ value, onChange, options, ...p }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} {...p}>
      {options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
    </select>
  );
}

export function useEmployees() {
  return useLoad(async () => must(await db.from('employee')
    .select('id,employee_no,first_name,last_name,email,phone').eq('active', true).order('last_name').order('first_name').limit(5000)), []);
}

// Signed-in people: { email: display name } and Recorders filter options.
export function useRecorders() {
  const load = useLoad(async () => {
    const { data, error } = await db.from('app_user').select('email,display_name').order('display_name').limit(2000);
    return error ? [] : data || [];
  }, []);
  const users = load.data || [];
  const names = useMemo(() => namesByEmail(users), [users]);
  const options = useMemo(() => users.filter((u) => u.email)
    .map((u) => [u.email.toLowerCase(), u.display_name || u.email]), [users]);
  return { names, options };
}

// Jobs filter options: the Monday Morning Report jobs plus any job seen in the rows.
export function useJobs(extra = []) {
  const [mmr, setMmr] = useState([]);
  useEffect(() => { let live = true; loadMmrJobs().then((r) => live && setMmr(r || [])); return () => { live = false; }; }, []);
  const names = useMemo(() => Object.fromEntries(mmr.map((j) => [j.job_number, j.job_name || ''])), [mmr]);
  const key = extra.join('|');
  const options = useMemo(() => {
    const seen = new Set(mmr.map((j) => j.job_number));
    const more = [...new Set(extra.filter((n) => n && !seen.has(n)))].sort();
    return [...mmr.map((j) => [j.job_number, `${j.job_number}: ${j.job_name || ''}`.replace(/: $/, '')]), ...more.map((n) => [n, n])];
  }, [mmr, key]); // eslint-disable-line react-hooks/exhaustive-deps
  return { names, options, text: (n) => (n ? (names[n] ? `${n}: ${names[n]}` : n) : '') };
}

export const employeeOptions = (emps = []) => emps.map((e) => [e.id, empName(e)]);

// The filters in use, for the PDF subtitle.
export function filterLine(v, presets) {
  const range = v.preset === 'all' ? 'All dates'
    : v.preset === 'custom' ? `${v.from || '…'} to ${v.to || '…'}`
      : (presets.find(([k]) => k === v.preset) || [, ''])[1];
  const bits = [range];
  if (v.jobs?.length) bits.push(`Jobs: ${v.jobs.join(', ')}`);
  if (v.recorders?.length) bits.push(`Recorders: ${v.recorders.length}`);
  return bits.join(' · ');
}

// Pages of the Safety menu that come in the next update.
export function NextUpdate({ title, label, what }) {
  return (
    <SafetyPage title={title} label={label}>
      <section className="panel sf-next">
        <p><b>{title || label}</b> is part of the next Safety update.</p>
        <p className="small muted">{what}</p>
      </section>
    </SafetyPage>
  );
}
