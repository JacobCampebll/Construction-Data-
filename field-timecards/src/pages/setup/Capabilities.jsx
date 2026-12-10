import { useState } from 'react';
import { db, must, friendly } from '../../lib/supabase.js';
import { useLoad, ErrorNote } from '../../components/ui.jsx';
import { Spinner } from '../../components/hj/Feedback.jsx';
import { CAPABILITIES } from '../../lib/safety.js';

// Setup → User Capabilities: extra roles on top of foreman / office / admin.
// Admins add and remove them (field.app_user_capability; the database allows admins only).
export default function Capabilities() {
  const [q, setQ] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const users = useLoad(async () => must(await db.from('app_user').select('email,display_name,role,active').order('display_name')), []);
  const caps = useLoad(async () => must(await db.from('app_user_capability').select('email,capability')), []);
  const has = (email, cap) => (caps.data || []).some((c) => c.email === email && c.capability === cap);

  async function toggle(email, cap, on) {
    setErr(''); setBusy(`${email}:${cap}`);
    const res = on
      ? await db.from('app_user_capability').insert({ email, capability: cap })
      : await db.from('app_user_capability').delete().eq('email', email).eq('capability', cap);
    setBusy('');
    if (res.error) setErr(friendly(res.error)); else caps.reload();
  }

  const s = q.trim().toLowerCase();
  const rows = (users.data || []).filter((u) => u.active !== false)
    .filter((u) => !s || `${u.display_name || ''} ${u.email}`.toLowerCase().includes(s));
  return (
    <div className="cap-page">
      <p className="small muted">Extra roles for people who already have a TACCon login. They add to foreman, office or admin; they do not replace it.</p>
      <ul className="small cap-legend">
        {CAPABILITIES.map(([k, l, d]) => <li key={k}><b>{l}:</b> {d}</li>)}
      </ul>
      <div className="actions compact">
        <input aria-label="Search users" placeholder="Search name or email" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <ErrorNote error={err || users.error || caps.error} />
      {users.loading || caps.loading ? <Spinner /> : (
        <div className="grid-scroll">
          <table className="data cap-table">
            <thead>
              <tr><th>User</th><th>Role</th>{CAPABILITIES.map(([k, l]) => <th key={k}>{l}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.email}>
                  <td><b>{u.display_name || u.email}</b><br /><span className="small muted">{u.email}</span></td>
                  <td>{u.role}</td>
                  {CAPABILITIES.map(([k, l]) => (
                    <td key={k} className="cap-cell">
                      <input type="checkbox" aria-label={`${l} for ${u.display_name || u.email}`} checked={has(u.email, k)}
                        disabled={busy === `${u.email}:${k}`} onChange={(e) => toggle(u.email, k, e.target.checked)} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
