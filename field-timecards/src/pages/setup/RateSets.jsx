import { useState } from 'react';
import { Link } from 'react-router-dom';
import { db, must, friendly } from '../../lib/supabase.js';
import { useLoad, ErrorNote, JobPicker } from '../../components/ui.jsx';
import { Spinner } from '../../components/hj/Feedback.jsx';
import DataGrid from '../../components/hj/DataGrid.jsx';
import { niceDate } from '../../lib/dates.js';
import { validateRate } from '../../lib/fieldOps.js';

const money = (v) => (v == null || v === '' ? '' : `$${Number(v).toFixed(2)}`);
const num = (v) => (v === '' || v == null ? null : Number(v));

// Setup → Rate Sets: named sets of pay class and equipment rates (prevailing wage,
// union scale…) with dated rates, assigned to jobs from a date.
export default function RateSets() {
  const [sel, setSel] = useState(null);
  const [name, setName] = useState('');
  const [err, setErr] = useState('');
  const sets = useLoad(async () => must(await db.from('rate_set').select('*').order('name')), []);
  const current = (sets.data || []).find((s) => s.id === sel);
  async function add(e) {
    e.preventDefault();
    if (!name.trim()) return;
    const { data, error } = await db.from('rate_set').insert({ name: name.trim() }).select('id').single();
    if (error) setErr(friendly(error)); else { setName(''); sets.reload(); if (data?.id) setSel(data.id); }
  }
  if (current) return <RateSetDetail set={current} onBack={() => { setSel(null); sets.reload(); }} />;
  return (
    <div className="rs-page">
      <p className="small hj-note-bar">
        HeavyJob layout: <Link to="/setup/employee-rates">Setup › Employees › Rates</Link> and <Link to="/setup/equipment-rates">Setup › Equipment › Rates</Link>.
      </p>
      <p className="small muted">A rate set holds its own pay class and equipment rates, for example a prevailing-wage schedule. Assign it to jobs from a date. Office can see rate sets; admins change them.</p>
      <form className="actions compact" onSubmit={add} aria-label="New rate set">
        <input aria-label="New rate set name" placeholder="New rate set name" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn primary">Add rate set</button>
      </form>
      <ErrorNote error={err || sets.error} />
      {sets.loading ? <Spinner /> : !(sets.data || []).length ? <p className="muted">No rate sets yet.</p> : (
        <ul className="sf-attendees">
          {sets.data.map((s) => (
            <li key={s.id}><button type="button" className="hj-link-btn" onClick={() => setSel(s.id)}><b>{s.name}</b></button>
              {s.description && <span className="small muted"> · {s.description}</span>}{!s.active && <span className="tag">Inactive</span>}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function RateSetDetail({ set, onBack }) {
  const [meta, setMeta] = useState({ name: set.name, description: set.description || '', active: set.active !== false });
  const [f, setF] = useState({ kind: 'pay_class', pay_class_id: '', equipment_id: '', effective_from: '', rate: '', ot_rate: '', fringe: '' });
  const [jobForm, setJobForm] = useState({ job: null, effective_from: '' });
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const refs = useLoad(async () => {
    const [pc, eq] = await Promise.all([
      db.from('pay_class').select('id,code,description').eq('active', true).order('code').then(must),
      db.from('equipment').select('id,equipment_no,description').eq('active', true).order('equipment_no').limit(5000).then(must),
    ]);
    return { pc: pc || [], eq: eq || [] };
  }, []);
  const rates = useLoad(async () => must(await db.from('rate_set_rate').select('*').eq('rate_set_id', set.id).order('kind').order('effective_from', { ascending: false })), [set.id]);
  const jobs = useLoad(async () => must(await db.from('rate_set_job').select('*').eq('rate_set_id', set.id).order('job_number')), [set.id]);
  const what = (r) => {
    if (r.kind === 'pay_class') { const p = (refs.data?.pc || []).find((x) => x.id === r.pay_class_id); return p ? `${p.code} ${p.description || ''}` : 'Pay class'; }
    const e = (refs.data?.eq || []).find((x) => x.id === r.equipment_id); return e ? `${e.equipment_no} ${e.description || ''}` : 'Unit';
  };
  const run = async (p, after) => { setErr(''); setOk(''); const { error } = await p; if (error) setErr(friendly(error)); else after?.(); };

  function addRate(e) {
    e.preventDefault();
    const errs = validateRate(f);
    if (errs.length) { setErr(errs.join(' ')); return; }
    run(db.from('rate_set_rate').insert({
      rate_set_id: set.id, kind: f.kind,
      pay_class_id: f.kind === 'pay_class' ? f.pay_class_id : null, equipment_id: f.kind === 'equipment' ? f.equipment_id : null,
      ...(f.effective_from ? { effective_from: f.effective_from } : {}),
      rate: num(f.rate), ot_rate: num(f.ot_rate), fringe: num(f.fringe),
    }), () => { setF({ ...f, rate: '', ot_rate: '', fringe: '' }); rates.reload(); });
  }
  function assign(e) {
    e.preventDefault();
    if (!jobForm.job) { setErr('Pick a job.'); return; }
    run(db.from('rate_set_job').insert({ job_number: jobForm.job.job_number, rate_set_id: set.id, ...(jobForm.effective_from ? { effective_from: jobForm.effective_from } : {}) }),
      () => { setJobForm({ job: null, effective_from: '' }); jobs.reload(); });
  }
  const shown = (d) => (d && d > '2000-01-01' ? niceDate(d) : 'Always');
  const rateCols = [
    { key: 'kind', label: 'For', get: (r) => (r.kind === 'pay_class' ? 'Pay class' : 'Equipment') },
    { key: 'what', label: 'Class / unit', get: what },
    { key: 'effective_from', label: 'From', get: (r) => shown(r.effective_from) },
    { key: 'rate', label: 'Rate', num: true, render: (r) => money(r.rate) },
    { key: 'ot_rate', label: 'OT rate', num: true, render: (r) => money(r.ot_rate) },
    { key: 'fringe', label: 'Fringe', num: true, render: (r) => money(r.fringe) },
    { key: 'del', label: '', get: () => '', render: (r) => <button type="button" className="hj-link-btn" onClick={() => run(db.from('rate_set_rate').delete().eq('id', r.id), rates.reload)}>Delete</button> },
  ];
  return (
    <div className="rs-page">
      <button type="button" className="hj-link-btn" onClick={onBack}>← All rate sets</button>
      <section className="panel stack sf-form" aria-label="Rate set">
        <div className="sf-row">
          <label className="grow">Name <input value={meta.name} onChange={(e) => setMeta({ ...meta, name: e.target.value })} /></label>
          <label className="grow">Description <input value={meta.description} onChange={(e) => setMeta({ ...meta, description: e.target.value })} /></label>
          <label className="check"><input type="checkbox" checked={meta.active} onChange={(e) => setMeta({ ...meta, active: e.target.checked })} /> Active</label>
          <button className="btn" onClick={() => run(db.from('rate_set').update({ name: meta.name.trim(), description: meta.description.trim() || null, active: meta.active }).eq('id', set.id), () => setOk('Saved.'))}>Save</button>
        </div>
      </section>
      <ErrorNote error={err || refs.error || rates.error || jobs.error} />
      {ok && <p className="ok">{ok}</p>}
      <h2>Rates</h2>
      <form className="panel sf-row sf-form" onSubmit={addRate} aria-label="Add rate">
        <label>For
          <select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="pay_class">Pay class</option><option value="equipment">Equipment</option></select>
        </label>
        {f.kind === 'pay_class' ? (
          <label className="grow">Pay class
            <select value={f.pay_class_id} onChange={(e) => setF({ ...f, pay_class_id: e.target.value })}>
              <option value="">Pick…</option>{(refs.data?.pc || []).map((p) => <option key={p.id} value={p.id}>{p.code} {p.description}</option>)}
            </select>
          </label>
        ) : (
          <label className="grow">Unit
            <select value={f.equipment_id} onChange={(e) => setF({ ...f, equipment_id: e.target.value })}>
              <option value="">Pick…</option>{(refs.data?.eq || []).map((x) => <option key={x.id} value={x.id}>{x.equipment_no} {x.description}</option>)}
            </select>
          </label>
        )}
        <label>From <input type="date" value={f.effective_from} onChange={(e) => setF({ ...f, effective_from: e.target.value })} /></label>
        <label>Rate <input type="number" min="0" step="0.01" value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} className="js-count" /></label>
        <label>OT <input type="number" min="0" step="0.01" value={f.ot_rate} onChange={(e) => setF({ ...f, ot_rate: e.target.value })} className="js-count" /></label>
        <label>Fringe <input type="number" min="0" step="0.01" value={f.fringe} onChange={(e) => setF({ ...f, fringe: e.target.value })} className="js-count" /></label>
        <button className="btn primary">Add rate</button>
      </form>
      {rates.loading ? <Spinner /> : <DataGrid columns={rateCols} rows={rates.data || []} rowKey="id" exportName={`rate_set_${set.name}`} emptyText="No rates in this set yet" />}
      <h2>Jobs using this rate set</h2>
      <form className="panel sf-row sf-form" onSubmit={assign} aria-label="Assign to a job">
        <label className="grow">Job <JobPicker value={jobForm.job} onChange={(j) => setJobForm({ ...jobForm, job: j })} placeholder="Job" /></label>
        <label>From <input type="date" value={jobForm.effective_from} onChange={(e) => setJobForm({ ...jobForm, effective_from: e.target.value })} /></label>
        <button className="btn primary">Assign</button>
      </form>
      {!(jobs.data || []).length ? <p className="muted">Not assigned to any job.</p> : (
        <ul className="sf-attendees">
          {jobs.data.map((j) => (
            <li key={`${j.job_number}-${j.effective_from}`}><b>{j.job_number}</b> from {shown(j.effective_from)}
              <button type="button" className="hj-link-btn" onClick={() => run(db.from('rate_set_job').delete().eq('job_number', j.job_number).eq('effective_from', j.effective_from), jobs.reload)}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      <p className="small muted">The cost reports keep using the existing pay class and equipment rates for now; using a job's rate set in cost totals is a later step.</p>
    </div>
  );
}
