import { useState } from 'react';
import { db, must, friendly } from '../../lib/supabase.js';
import { useLoad, ErrorNote, JobPicker } from '../../components/ui.jsx';

// Tags group cost codes and jobs for the "By tag" report.
export default function Tags() {
  const [err, setErr] = useState('');
  const [pick, setPick] = useState('');
  const [name, setName] = useState('');
  const [applies, setApplies] = useState('any');
  const tags = useLoad(async () => must(await db.from('tag').select('*').order('name')), []);
  const tag = (tags.data || []).find((t) => t.id === pick);

  async function run(fn) {
    setErr('');
    try { await fn(); } catch (e) { setErr(friendly(e)); }
  }
  const add = () => run(async () => {
    if (!name.trim()) throw new Error('Give the tag a name.');
    const t = must(await db.from('tag').insert({ name: name.trim(), applies_to: applies }).select().single());
    setName(''); await tags.reload(); setPick(t.id);
  });

  return (
    <section className="panel stack">
      <p className="muted small">Tags group work across jobs, for example Paving, Milling, Extra work (on cost codes) or District 7, Private (on jobs). The By tag report adds up everything carrying a tag.</p>
      <div className="filter-row">
        <label className="grow">New tag<input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Paving" onKeyDown={(e) => e.key === 'Enter' && add()} /></label>
        <label>Used on
          <select value={applies} onChange={(e) => setApplies(e.target.value)}>
            <option value="any">Cost codes and jobs</option><option value="cost_code">Cost codes</option><option value="job">Jobs</option>
          </select>
        </label>
        <button className="btn primary" onClick={add}>Add tag</button>
      </div>
      <ErrorNote error={err || tags.error} />
      {tags.loading ? <p className="muted">Loading…</p> : (
        <div className="chips-row">
          {(tags.data || []).map((t) => (
            <button key={t.id} className={`chip ${pick === t.id ? 'on' : ''} ${t.active ? '' : 'dim'}`} onClick={() => setPick(t.id)}>{t.name}</button>
          ))}
          {!tags.data?.length && <span className="muted">No tags yet.</span>}
        </div>
      )}
      {tag && <TagEditor key={tag.id} tag={tag} onChanged={tags.reload} onDeleted={() => { setPick(''); tags.reload(); }} setErr={setErr} />}
    </section>
  );
}

function TagEditor({ tag, onChanged, onDeleted, setErr }) {
  const [job, setJob] = useState(null);
  const links = useLoad(async () => {
    const [codes, jobs] = await Promise.all([
      db.from('cost_code_tag').select('cost_code_id, cost_code:cost_code_id(id,job_number,code,description)').eq('tag_id', tag.id).then(must),
      db.from('job_tag').select('job_number').eq('tag_id', tag.id).order('job_number').then(must),
    ]);
    return { codes, jobs };
  }, [tag.id]);
  const jobCodes = useLoad(async () => (job ? must(await db.from('cost_code').select('id,code,description').eq('job_number', job.job_number).order('code')) : []), [job?.job_number]);
  const tagged = new Set((links.data?.codes || []).map((c) => c.cost_code_id));
  const onCodes = tag.applies_to !== 'job';
  const onJobs = tag.applies_to !== 'cost_code';

  async function run(fn) {
    setErr('');
    try { await fn(); await links.reload(); } catch (e) { setErr(friendly(e)); }
  }
  const toggleCode = (id, on) => run(async () => must(on
    ? await db.from('cost_code_tag').insert({ cost_code_id: id, tag_id: tag.id })
    : await db.from('cost_code_tag').delete().eq('cost_code_id', id).eq('tag_id', tag.id)));
  const addJob = (j) => run(async () => must(await db.from('job_tag').upsert({ job_number: j.job_number, tag_id: tag.id })));
  const removeJob = (n) => run(async () => must(await db.from('job_tag').delete().eq('job_number', n).eq('tag_id', tag.id)));

  async function rename() {
    const v = window.prompt('Tag name', tag.name);
    if (!v || v.trim() === tag.name) return;
    setErr('');
    const { error } = await db.from('tag').update({ name: v.trim() }).eq('id', tag.id);
    if (error) setErr(friendly(error)); else onChanged();
  }
  async function setActive(active) {
    const { error } = await db.from('tag').update({ active }).eq('id', tag.id);
    if (error) setErr(friendly(error)); else onChanged();
  }
  async function remove() {
    if (!window.confirm(`Delete the tag "${tag.name}" and remove it from every cost code and job?`)) return;
    const { error } = await db.from('tag').delete().eq('id', tag.id);
    if (error) setErr(friendly(error)); else onDeleted();
  }

  return (
    <div className="panel attention stack">
      <div className="row-between">
        <h3>{tag.name}</h3>
        <div className="actions">
          <button className="btn small" onClick={rename}>Rename</button>
          <button className="btn small" onClick={() => setActive(!tag.active)}>{tag.active ? 'Hide' : 'Show again'}</button>
          <button className="btn small ghost danger-text" onClick={remove}>Delete</button>
        </div>
      </div>
      {links.loading ? <p className="muted">Loading…</p> : <>
        {onJobs && (
          <div className="stack tight">
            <b>Jobs</b>
            <div className="chips-row">
              {links.data.jobs.map((j) => <span key={j.job_number} className="chip on">{j.job_number} <button className="chip-x" onClick={() => removeJob(j.job_number)} aria-label="Remove">✕</button></span>)}
              {!links.data.jobs.length && <span className="muted small">No jobs.</span>}
            </div>
            <JobPicker value={null} onChange={addJob} placeholder="Add a job…" />
          </div>
        )}
        {onCodes && (
          <div className="stack tight">
            <b>Cost codes</b>
            <div className="chips-row">
              {links.data.codes.map((c) => <span key={c.cost_code_id} className="chip on">{c.cost_code?.job_number} · {c.cost_code?.code} <button className="chip-x" onClick={() => toggleCode(c.cost_code_id, false)} aria-label="Remove">✕</button></span>)}
              {!links.data.codes.length && <span className="muted small">No cost codes.</span>}
            </div>
            <label>Pick a job to tick its cost codes<JobPicker value={job} onChange={setJob} placeholder="Job…" /></label>
            {job && (jobCodes.loading ? <p className="muted">Loading…</p> : jobCodes.data.length === 0
              ? <p className="muted small">No cost codes set up for {job.job_number}. Add them in Setup → Cost codes.</p>
              : (
                <div className="check-grid">
                  {jobCodes.data.map((c) => (
                    <label key={c.id} className="check"><input type="checkbox" checked={tagged.has(c.id)} onChange={(e) => toggleCode(c.id, e.target.checked)} /> {c.code} <span className="muted small">{c.description}</span></label>
                  ))}
                </div>
              ))}
          </div>
        )}
      </>}
    </div>
  );
}
