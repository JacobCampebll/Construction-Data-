import { useMemo, useState } from 'react';
import { db, must, friendly } from '../../lib/supabase.js';
import { today, niceDate } from '../../lib/dates.js';
import { useLoad, ErrorNote } from '../../components/ui.jsx';
import DataGrid from '../../components/hj/DataGrid.jsx';
import { Spinner } from '../../components/hj/Feedback.jsx';
import { safeUrl } from '../../lib/integrations.js';
import { CERT_KINDS, CERT_STATE_TEXT, label, certState, empName } from '../../lib/safety.js';
import { SafetyPage, Select, useEmployees, blank } from './common.jsx';

// Allen Tools in the Safety module: Certifications, SDS Library, Safety Bonus.
// Moved unchanged from the old Safety page; only the page chrome and table look are new.
const HCSS_PAGING = { pageSize: 25, sizes: [10, 25, 50, 100], always: true, hcss: true };

// ---------------------------------------------------------------------------
// Certifications and training per employee.
// ---------------------------------------------------------------------------
function Certs({ me }) {
  const emps = useEmployees();
  const [show, setShow] = useState('all');
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState('');
  const canWrite = me.isOffice || me.isSafety;
  const list = useLoad(async () => must(await db.from('employee_cert').select('*').order('expires_on', { ascending: true, nullsFirst: false }).limit(5000)), []);
  const byId = useMemo(() => Object.fromEntries((emps.data || []).map((e) => [e.id, e])), [emps.data]);
  const day = today();
  const rows = (list.data || [])
    .map((c) => ({ ...c, employee: empName(byId[c.employee_id]) || '(inactive employee)', state: certState(c.expires_on, day) }))
    .filter((c) => show === 'all' || (show === 'due' && (c.state === 'expired' || c.state === 'soon')));
  const cols = [
    { key: 'employee', label: 'Employee' },
    { key: 'kind', label: 'Kind', get: (r) => label(CERT_KINDS, r.kind) },
    { key: 'name', label: 'Name' },
    { key: 'number', label: 'Number' },
    { key: 'issuer', label: 'Issued by' },
    { key: 'issued_on', label: 'Issued', render: (r) => (r.issued_on ? niceDate(r.issued_on) : '') },
    { key: 'expires_on', label: 'Expires', render: (r) => (r.expires_on ? niceDate(r.expires_on) : '') },
    { key: 'state', label: 'Status', render: (r) => <span className={`tag sf-cert-${r.state}`}>{CERT_STATE_TEXT[r.state]}</span>, get: (r) => CERT_STATE_TEXT[r.state] },
    ...(canWrite ? [{ key: 'del', label: '', render: (r) => <button type="button" className="hj-link-btn" onClick={async () => {
      if (!window.confirm(`Delete ${r.name} for ${r.employee}?`)) return;
      const { error } = await db.from('employee_cert').delete().eq('id', r.id);
      if (error) setErr(friendly(error)); else list.reload();
    }}>Delete</button>, get: () => '' }] : []),
  ];
  return (
    <>
      <div className="actions compact">
        <label className="sf-inline">Show <Select value={show} onChange={setShow} options={[['all', 'All'], ['due', 'Expired or due in 30 days']]} aria-label="Show" /></label>
        {canWrite && !adding && <button className="btn primary" onClick={() => setAdding(true)}>Add certification</button>}
      </div>
      {adding && <CertForm emps={emps.data || []} onDone={() => { setAdding(false); list.reload(); }} />}
      <ErrorNote error={err || list.error || emps.error} />
      {list.loading ? <Spinner /> : <DataGrid columns={cols} rows={rows} rowKey="id" exportName="certifications" emptyText="No certifications" paging={HCSS_PAGING} filterRow={false} />}
      {!canWrite && <p className="small muted">Office and safety add certifications.</p>}
    </>
  );
}

function CertForm({ emps, onDone }) {
  const [f, setF] = useState({ employee_id: '', kind: 'cert', name: '', number: '', issuer: '', issued_on: '', expires_on: '' });
  const [err, setErr] = useState('');
  async function save(e) {
    e.preventDefault();
    if (!f.employee_id || !f.name.trim()) { setErr('Pick an employee and name the certification.'); return; }
    if (f.issued_on && f.expires_on && f.expires_on < f.issued_on) { setErr('It expires before it was issued.'); return; }
    const { error } = await db.from('employee_cert').insert({
      employee_id: f.employee_id, kind: f.kind, name: f.name.trim(), number: blank(f.number), issuer: blank(f.issuer),
      issued_on: f.issued_on || null, expires_on: f.expires_on || null,
    });
    if (error) setErr(friendly(error)); else onDone();
  }
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="panel stack sf-form" onSubmit={save} aria-label="Add certification">
      <h2>Add certification</h2>
      <div className="sf-row">
        <label className="grow">Employee
          <select value={f.employee_id} onChange={set('employee_id')}>
            <option value="">Pick an employee…</option>
            {emps.map((x) => <option key={x.id} value={x.id}>{empName(x)}{x.employee_no ? ` (${x.employee_no})` : ''}</option>)}
          </select>
        </label>
        <label>Kind <Select value={f.kind} onChange={(v) => setF({ ...f, kind: v })} options={CERT_KINDS} aria-label="Kind" /></label>
      </div>
      <div className="sf-row">
        <label className="grow">Name <input value={f.name} onChange={set('name')} placeholder="OSHA 10, CDL Class A, flagger…" /></label>
        <label>Number <input value={f.number} onChange={set('number')} /></label>
        <label>Issued by <input value={f.issuer} onChange={set('issuer')} /></label>
      </div>
      <div className="sf-row">
        <label>Issued <input type="date" value={f.issued_on} onChange={set('issued_on')} /></label>
        <label>Expires <input type="date" value={f.expires_on} onChange={set('expires_on')} /></label>
      </div>
      <ErrorNote error={err} />
      <div className="actions"><button className="btn primary">Save</button><button type="button" className="btn" onClick={onDone}>Cancel</button></div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// SDS (safety data sheet) library.
// ---------------------------------------------------------------------------
function Sds({ me }) {
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState('');
  const canWrite = me.isOffice || me.isSafety;
  const list = useLoad(async () => must(await db.from('msds_item').select('*').eq('active', true).order('product_name').limit(5000)), []);
  const s = q.trim().toLowerCase();
  const rows = (list.data || []).filter((r) => !s || `${r.product_name} ${r.manufacturer || ''}`.toLowerCase().includes(s));
  const cols = [
    { key: 'product_name', label: 'Product' },
    { key: 'manufacturer', label: 'Manufacturer' },
    { key: 'revision_date', label: 'Revised', render: (r) => (r.revision_date ? niceDate(r.revision_date) : '') },
    { key: 'url', label: 'Sheet', render: (r) => (safeUrl(r.url) ? <a href={safeUrl(r.url)} target="_blank" rel="noopener noreferrer">Open SDS</a> : <span className="muted">No link</span>), get: (r) => r.url || '' },
    ...(canWrite ? [{ key: 'off', label: '', render: (r) => <button type="button" className="hj-link-btn" onClick={async () => {
      const { error } = await db.from('msds_item').update({ active: false }).eq('id', r.id);
      if (error) setErr(friendly(error)); else list.reload();
    }}>Remove</button>, get: () => '' }] : []),
  ];
  return (
    <>
      <div className="actions compact">
        <input aria-label="Search SDS" placeholder="Search product or manufacturer" value={q} onChange={(e) => setQ(e.target.value)} />
        {canWrite && !adding && <button className="btn primary" onClick={() => setAdding(true)}>Add SDS</button>}
      </div>
      {adding && <SdsForm onDone={() => { setAdding(false); list.reload(); }} />}
      <ErrorNote error={err || list.error} />
      {list.loading ? <Spinner /> : <DataGrid columns={cols} rows={rows} rowKey="id" exportName="sds_library" emptyText="No safety data sheets yet" paging={HCSS_PAGING} filterRow={false} />}
    </>
  );
}

function SdsForm({ onDone }) {
  const [f, setF] = useState({ product_name: '', manufacturer: '', revision_date: '', url: '' });
  const [err, setErr] = useState('');
  async function save(e) {
    e.preventDefault();
    if (!f.product_name.trim()) { setErr('Name the product.'); return; }
    if (f.url.trim() && !safeUrl(f.url)) { setErr('The link must start with http:// or https://.'); return; }
    const { error } = await db.from('msds_item').insert({
      product_name: f.product_name.trim(), manufacturer: blank(f.manufacturer), revision_date: f.revision_date || null, url: blank(f.url),
    });
    if (error) setErr(friendly(error)); else onDone();
  }
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="panel stack sf-form" onSubmit={save} aria-label="Add SDS">
      <h2>Add safety data sheet</h2>
      <div className="sf-row">
        <label className="grow">Product <input value={f.product_name} onChange={set('product_name')} /></label>
        <label className="grow">Manufacturer <input value={f.manufacturer} onChange={set('manufacturer')} /></label>
        <label>Revised <input type="date" value={f.revision_date} onChange={set('revision_date')} /></label>
      </div>
      <label>Link to the sheet <input type="url" value={f.url} onChange={set('url')} placeholder="https://" /></label>
      <ErrorNote error={err} />
      <div className="actions"><button className="btn primary">Save</button><button type="button" className="btn" onClick={onDone}>Cancel</button></div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Safety bonus: office reads, admin enters (dollars).
// ---------------------------------------------------------------------------
const BONUS_STATUS = [['pending', 'Pending'], ['approved', 'Approved'], ['paid', 'Paid'], ['forfeited', 'Forfeited']];

function Bonus({ me }) {
  const emps = useEmployees();
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState('');
  const list = useLoad(async () => must(await db.from('safety_bonus_record').select('*').order('period_end', { ascending: false }).limit(5000)), []);
  const byId = useMemo(() => Object.fromEntries((emps.data || []).map((e) => [e.id, e])), [emps.data]);
  const rows = (list.data || []).map((r) => ({ ...r, employee: empName(byId[r.employee_id]) || '(inactive employee)' }));
  const setStatus = async (r, status) => {
    const { error } = await db.from('safety_bonus_record').update({ status }).eq('id', r.id);
    if (error) setErr(friendly(error)); else list.reload();
  };
  const cols = [
    { key: 'employee', label: 'Employee' },
    { key: 'period', label: 'Period', get: (r) => `${niceDate(r.period_start)} to ${niceDate(r.period_end)}` },
    { key: 'rule', label: 'Rule' },
    { key: 'amount', label: 'Amount', num: true, total: 'sum', render: (r) => (r.amount == null ? '' : `$${Number(r.amount).toFixed(2)}`) },
    { key: 'status', label: 'Status', render: (r) => (me.isAdmin
      ? <Select value={r.status} onChange={(v) => setStatus(r, v)} options={BONUS_STATUS} aria-label={`Status for ${r.employee}`} />
      : label(BONUS_STATUS, r.status)), get: (r) => label(BONUS_STATUS, r.status) },
    { key: 'notes', label: 'Notes' },
  ];
  return (
    <>
      <div className="actions compact">{me.isAdmin && !adding && <button className="btn primary" onClick={() => setAdding(true)}>Add bonus record</button>}</div>
      {adding && <BonusForm emps={emps.data || []} onDone={() => { setAdding(false); list.reload(); }} />}
      <ErrorNote error={err || list.error || emps.error} />
      {list.loading ? <Spinner /> : <DataGrid columns={cols} rows={rows} rowKey="id" totals exportName="safety_bonus" emptyText="No safety bonus records" paging={HCSS_PAGING} filterRow={false} />}
      <p className="small muted">Office can see this; only an admin enters or changes amounts.</p>
    </>
  );
}

function BonusForm({ emps, onDone }) {
  const [f, setF] = useState({ employee_id: '', period_start: '', period_end: '', rule: '', amount: '', notes: '' });
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function save(e) {
    e.preventDefault();
    if (!f.employee_id || !f.period_start || !f.period_end) { setErr('Pick an employee and the period.'); return; }
    if (f.period_end < f.period_start) { setErr('The period ends before it starts.'); return; }
    const amt = f.amount === '' ? null : Number(f.amount);
    if (amt != null && (Number.isNaN(amt) || amt < 0)) { setErr('Amount must be 0 or more.'); return; }
    const { error } = await db.from('safety_bonus_record').insert({
      employee_id: f.employee_id, period_start: f.period_start, period_end: f.period_end, rule: blank(f.rule), amount: amt, notes: blank(f.notes),
    });
    if (error) setErr(friendly(error)); else onDone();
  }
  return (
    <form className="panel stack sf-form" onSubmit={save} aria-label="Add bonus record">
      <h2>Add safety bonus record</h2>
      <div className="sf-row">
        <label className="grow">Employee
          <select value={f.employee_id} onChange={set('employee_id')}>
            <option value="">Pick an employee…</option>
            {emps.map((x) => <option key={x.id} value={x.id}>{empName(x)}</option>)}
          </select>
        </label>
        <label>From <input type="date" value={f.period_start} onChange={set('period_start')} /></label>
        <label>To <input type="date" value={f.period_end} onChange={set('period_end')} /></label>
      </div>
      <div className="sf-row">
        <label className="grow">Rule <input value={f.rule} onChange={set('rule')} placeholder="No recordables this quarter" /></label>
        <label>Amount ($) <input type="number" min="0" step="0.01" value={f.amount} onChange={set('amount')} /></label>
      </div>
      <label>Notes <input value={f.notes} onChange={set('notes')} /></label>
      <ErrorNote error={err} />
      <div className="actions"><button className="btn primary">Save</button><button type="button" className="btn" onClick={onDone}>Cancel</button></div>
    </form>
  );
}


export function CertsPage({ me }) { return <SafetyPage title="Certifications"><Certs me={me} /></SafetyPage>; }
export function SdsPage({ me }) { return <SafetyPage title="SDS Library"><Sds me={me} /></SafetyPage>; }
export function BonusPage({ me }) { return <SafetyPage title="Safety Bonus"><Bonus me={me} /></SafetyPage>; }
