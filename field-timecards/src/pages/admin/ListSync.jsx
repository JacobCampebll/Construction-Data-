import { useState } from 'react';
import { db, must } from '../../lib/supabase.js';
import { callFn } from '../../lib/files.js';
import { ErrorNote, useLoad } from '../../components/ui.jsx';

const LISTS = [
  ['department', 'Departments'],
  ['pay_class', 'Pay classes'],
  ['employee', 'Employees'],
  ['equipment', 'Equipment'],
  ['vendor', 'Vendors'],
];
const when = (t) => (t ? new Date(t).toLocaleString() : '—');

// Where each list's rows came from, and when the sync last confirmed them.
async function listStatus() {
  const out = {};
  for (const [t] of LISTS) {
    const rows = must(await db.from(t).select('source,synced_at,active').limit(10000));
    const bySource = {};
    let last = null;
    for (const r of rows) {
      bySource[r.source] = (bySource[r.source] || 0) + 1;
      if (r.synced_at && (!last || r.synced_at > last)) last = r.synced_at;
    }
    out[t] = { total: rows.length, active: rows.filter((r) => r.active !== false).length, bySource, last };
  }
  return out;
}

export default function ListSync() {
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [result, setResult] = useState(null);
  const conn = useLoad(() => callFn('list-sync', 'GET').catch((e) => ({ configured: false, problem: e.message })), []);
  const status = useLoad(listStatus, []);
  const runs = useLoad(async () => must(await db.from('sync_run').select('*').order('started_at', { ascending: false }).limit(20)), []);
  const configured = conn.data?.configured;

  async function run(dry) {
    setBusy(dry ? 'dry' : 'run'); setErr(''); setResult(null);
    try {
      const r = await callFn('list-sync', 'POST', '', { dry_run: dry }, { timeout: 120000 });
      setResult(r);
      status.reload(); runs.reload();
    } catch (e) { setErr(e.message); }
    setBusy('');
  }

  return (
    <section className="stack">
      <div className="panel stack">
        <h2>Viewpoint list sync</h2>
        <p className="small">
          Employees, pay classes, departments, equipment and vendors will be filled from Viewpoint. A sync adds new rows,
          updates changed ones and marks rows that left Viewpoint inactive. It never deletes a row and never changes
          app-only settings such as who is a foreman. Rates are not synced; they stay in Setup → Rates.
        </p>
        {conn.loading ? <p className="muted">Checking the connection…</p> : configured ? (
          <p className="ok">The Viewpoint connection is set up.</p>
        ) : (
          <p className="warn-text">
            The Viewpoint connection is not set up yet. Until it is, keep these lists current with Import CSV on each list’s tab.
            {conn.data?.problem ? ` (${conn.data.problem})` : ''}
          </p>
        )}
        <div className="actions">
          <button className="btn" disabled={!configured || !!busy} onClick={() => run(true)}>{busy === 'dry' ? 'Checking…' : 'Preview changes'}</button>
          <button className="btn primary" disabled={!configured || !!busy} onClick={() => run(false)}>{busy === 'run' ? 'Syncing…' : 'Sync now'}</button>
        </div>
        <ErrorNote error={err} />
        {result && <RunCounts run={result} />}
      </div>

      <div className="panel stack">
        <h3>Lists</h3>
        <ErrorNote error={status.error} />
        {status.data && (
          <table className="data">
            <thead><tr><th>List</th><th className="num">Rows</th><th className="num">Active</th><th>By source</th><th>Last synced</th></tr></thead>
            <tbody>
              {LISTS.map(([t, label]) => {
                const s = status.data[t];
                return (
                  <tr key={t}>
                    <td>{label}</td>
                    <td className="num">{s.total}</td>
                    <td className="num">{s.active}</td>
                    <td>{Object.entries(s.bySource).map(([k, n]) => <span key={k} className={`tag ${k === 'test' ? 'warn' : ''}`}>{k} {n}</span>)}</td>
                    <td>{when(s.last)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <div className="panel stack">
        <h3>Recent runs</h3>
        <ErrorNote error={runs.error} />
        {runs.data?.length === 0 && <p className="muted">No sync has run yet.</p>}
        {runs.data?.map((r) => (
          <details key={r.id}>
            <summary>
              {when(r.started_at)} · {r.source}{r.dry_run ? ' · preview' : ''} · <span className={r.status === 'ok' ? 'ok' : 'error-text'}>{r.status}</span>
              {r.started_by ? ` · ${r.started_by}` : ''}
            </summary>
            <RunCounts run={r} />
          </details>
        ))}
      </div>
    </section>
  );
}

function RunCounts({ run }) {
  const issues = run.issues || [];
  return (
    <div className="stack">
      {run.error && <p className="error-text small">{run.error}</p>}
      <table className="data small">
        <thead><tr><th>List</th><th className="num">Added</th><th className="num">Changed</th><th className="num">Unchanged</th><th className="num">Made inactive</th><th className="num">Skipped</th></tr></thead>
        <tbody>
          {LISTS.filter(([t]) => run.counts?.[t]).map(([t, label]) => {
            const c = run.counts[t];
            return <tr key={t}><td>{label}</td><td className="num">{c.added}</td><td className="num">{c.changed}</td><td className="num">{c.unchanged}</td><td className="num">{c.deactivated}</td><td className="num">{c.skipped}</td></tr>;
          })}
        </tbody>
      </table>
      {issues.length > 0 && (
        <ul className="small scroll">
          {issues.slice(0, 100).map((i, n) => <li key={n}>{i.list} {i.key ?? i.external_id ?? ''}: {i.problem}</li>)}
        </ul>
      )}
    </div>
  );
}
