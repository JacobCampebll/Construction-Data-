import { useState } from 'react';
import { db, must, friendly } from '../../lib/supabase.js';
import { PAY_CLASS_FORMATS, normalizeSettings, payClassCode, settingsProblems } from '../../../sync/viewpoint.js';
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
  const problems = conn.data?.problems || [];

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
          <p className="ok">The Viewpoint connection is set up.{problems.length ? <span className="warn-text"> {problems.join(' ')}</span> : null}</p>
        ) : (
          <p className="warn-text">
            The Viewpoint connection is not set up yet. Until it is, keep these lists current with Import CSV on each list’s tab.
            {conn.data?.problem ? ` (${conn.data.problem})` : ''}
          </p>
        )}
        <div className="actions">
          <button className="btn" disabled={!configured || problems.length > 0 || !!busy} onClick={() => run(true)}>{busy === 'dry' ? 'Checking…' : 'Preview changes'}</button>
          <button className="btn primary" disabled={!configured || problems.length > 0 || !!busy} onClick={() => run(false)}>{busy === 'run' ? 'Syncing…' : 'Sync now'}</button>
        </div>
        <ErrorNote error={err} />
        {result && <RunCounts run={result} />}
      </div>

      <SyncSettings onSaved={conn.reload} />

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

const join = (a) => (a || []).join(', ');

// The `viewpoint_sync` setting: how pay class codes are built and which companies are read.
function SyncSettings({ onSaved }) {
  const [v, setV] = useState(null);
  const [saved, setSaved] = useState(null);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const load = useLoad(async () => {
    const row = must(await db.from('setting').select('value').eq('key', 'viewpoint_sync').maybeSingle());
    const st = normalizeSettings(row?.value);
    setV({ ...st, pr_companies: join(st.pr_companies), em_companies: join(st.em_companies), vendor_groups: join(st.vendor_groups) });
    setSaved(row ? st : null);
    return st;
  }, []);
  if (!v) return <section className="panel"><ErrorNote error={load.error} /></section>;

  const st = normalizeSettings(v);
  const missing = settingsProblems(st);
  const formatChanged = saved && (saved.pay_class_code !== st.pay_class_code || saved.pay_class_separator !== st.pay_class_separator);

  async function save() {
    setErr(''); setOk('');
    const { error } = await db.from('setting').upsert({
      key: 'viewpoint_sync',
      value: st,
      description: 'Viewpoint list sync: pay class code format and the PR companies, EM companies and AP vendor groups to read.',
    }, { onConflict: 'key' });
    if (error) setErr(friendly(error));
    else { setOk('Saved.'); setSaved(st); onSaved?.(); }
  }

  return (
    <div className="panel stack">
      <h3>Sync settings</h3>
      <p className="small muted">Both of these are still open questions. They can be changed at any time; the next sync applies them.</p>
      <label>Pay class code
        <select value={v.pay_class_code} onChange={(e) => setV({ ...v, pay_class_code: e.target.value })}>
          {Object.entries(PAY_CLASS_FORMATS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </label>
      {v.pay_class_code === 'craft-class' && (
        <label>Between craft and class
          <input value={v.pay_class_separator} maxLength={3} style={{ maxWidth: 80 }} onChange={(e) => setV({ ...v, pay_class_separator: e.target.value })} />
        </label>
      )}
      <p className="small">Craft OPR, class 1 becomes <b>{payClassCode('OPR', '1', st) || '(blank)'}</b>. The payroll file’s Class column uses this code.</p>
      {formatChanged && <p className="small warn-text">Changing the format renames the synced pay classes at the next sync. Employees and time cards keep their pay class; only the code shown changes. Codes from “class only” or “craft only” must still be unique, or the duplicates are skipped and listed in the run.</p>}
      <label>PR companies (PRCo): employees, pay classes, departments
        <input value={v.pr_companies} placeholder="for example 1, or 1, 2" onChange={(e) => setV({ ...v, pr_companies: e.target.value })} />
      </label>
      <label>EM companies (EMCo): equipment
        <input value={v.em_companies} placeholder="for example 1" onChange={(e) => setV({ ...v, em_companies: e.target.value })} />
      </label>
      <label>AP vendor groups: vendors
        <input value={v.vendor_groups} placeholder="for example 1" onChange={(e) => setV({ ...v, vendor_groups: e.target.value })} />
      </label>
      <p className="small muted">Separate several with commas. Companies are read in the order given. If two companies use the same employee #, unit # or code, the first one is kept and the other is listed as a problem in the run.</p>
      {missing.length > 0 && <p className="small warn-text">Needed before a sync can run: {missing.join(' ')}</p>}
      <ErrorNote error={err} />
      {ok && <p className="ok">{ok}</p>}
      <div className="actions"><button className="btn primary" onClick={save}>Save sync settings</button></div>
    </div>
  );
}
