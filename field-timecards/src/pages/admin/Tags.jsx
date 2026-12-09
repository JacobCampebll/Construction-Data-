import { useState } from 'react';
import { db, must, friendly } from '../../lib/supabase.js';
import { useLoad, ErrorNote, JobPicker } from '../../components/ui.jsx';
import { Spinner } from '../../components/hj/Feedback.jsx';
import { AddButton, LinkButton } from '../../components/hj/Buttons.jsx';
import { toCsv, download } from '../../lib/csv.js';

const APPLIES = { job: 'Job Tags', cost_code: 'Cost Code Tags', any: 'Job and Cost Code Tags' };

// Group a tag by the text before ": " in its name ("Paving: Night work" -> Paving),
// otherwise by what it is used on. No extra table: the group lives in the name.
export function tagGroup(t) {
  const m = /^([^:]{1,40}):\s+\S/.exec(t.name || '');
  return m ? m[1].trim() : APPLIES[t.applies_to] || 'Tags';
}
export const tagLabel = (t) => (/^[^:]{1,40}:\s+\S/.test(t.name || '') ? t.name.slice(t.name.indexOf(':') + 1).trim() : t.name);

export function groupTags(tags = []) {
  const m = new Map();
  for (const t of tags) {
    const g = tagGroup(t);
    if (!m.has(g)) m.set(g, []);
    m.get(g).push(t);
  }
  return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
}

// Transaction Tags: tags in collapsible groups. Tags group cost codes and jobs for the tag reports.
export default function Tags() {
  const [err, setErr] = useState('');
  const [pick, setPick] = useState('');
  const [name, setName] = useState('');
  const [applies, setApplies] = useState('any');
  const [closed, setClosed] = useState(new Set());
  const tags = useLoad(async () => must(await db.from('tag').select('*').order('name')), []);
  const tag = (tags.data || []).find((t) => t.id === pick);
  const groups = groupTags(tags.data || []);

  async function run(fn) {
    setErr('');
    try { await fn(); } catch (e) { setErr(friendly(e)); }
  }
  const add = () => run(async () => {
    if (!name.trim()) throw new Error('Give the tag a name.');
    const t = must(await db.from('tag').insert({ name: name.trim(), applies_to: applies }).select().single());
    setName(''); await tags.reload(); setPick(t.id);
  });
  function addGroup() {
    const g = window.prompt('Group name (tags in it are named "Group: Tag")');
    if (g && g.trim()) { setName(`${g.trim().replace(/:/g, '')}: `); document.getElementById('hj-new-tag')?.focus(); }
  }
  async function downloadAll() {
    await run(async () => {
      const [jobs, codes] = await Promise.all([
        db.from('job_tag').select('tag_id,job_number').then(must),
        db.from('cost_code_tag').select('tag_id, cost_code:cost_code_id(job_number,code)').then(must),
      ]);
      const rows = (tags.data || []).map((t) => ({
        group: tagGroup(t), tag: tagLabel(t), name: t.name, used_on: APPLIES[t.applies_to], description: t.description || '', active: t.active ? 'Yes' : 'No',
        jobs: jobs.filter((j) => j.tag_id === t.id).map((j) => j.job_number).join(' '),
        cost_codes: codes.filter((c) => c.tag_id === t.id).map((c) => `${c.cost_code?.job_number}/${c.cost_code?.code}`).join(' '),
      }));
      download('transaction_tags.csv', toCsv(rows, ['group', 'tag', 'name', 'used_on', 'description', 'active', 'jobs', 'cost_codes'].map((k) => ({ label: k, key: k }))));
    });
  }

  return (
    <section className="stack hj-tags-page">
      <div className="hj-setup-head">
        <div className="hj-setup-actions">
          <AddButton onClick={addGroup}>Add Group</AddButton>
          <LinkButton icon="download" onClick={downloadAll}>DOWNLOAD ALL</LinkButton>
        </div>
      </div>
      <p className="muted small">Tags group work across jobs, for example Paving, Milling, Extra work (on cost codes) or District 7, Private (on jobs). Name a tag “Group: Tag” to put it in a group. The Costs By Tag and Quantities By Tag reports add up everything carrying a tag.</p>
      <div className="filter-row">
        <label className="grow">New tag<input id="hj-new-tag" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Paving or Paving: Night work" onKeyDown={(e) => e.key === 'Enter' && add()} /></label>
        <label>Used on
          <select value={applies} onChange={(e) => setApplies(e.target.value)}>
            <option value="any">Cost codes and jobs</option><option value="cost_code">Cost codes</option><option value="job">Jobs</option>
          </select>
        </label>
        <button className="btn primary" onClick={add}>Add tag</button>
      </div>
      <ErrorNote error={err || tags.error} />
      {tags.loading ? <Spinner /> : !groups.length ? <p className="muted">No tags yet.</p> : (
        <div className="hj-tag-groups">
          {groups.map(([g, list]) => {
            const open = !closed.has(g);
            return (
              <section key={g} className="hj-tag-group">
                <button type="button" className="hj-tag-group-bar" aria-expanded={open} onClick={() => setClosed((s) => { const n = new Set(s); n.has(g) ? n.delete(g) : n.add(g); return n; })}>
                  <span aria-hidden="true">{open ? '▾' : '▸'}</span> {g} <span className="muted">({list.length})</span>
                </button>
                {open && (
                  <table className="data hj-tag-table">
                    <thead><tr><th>Tag</th><th>Used On</th><th>Description</th><th>Active</th></tr></thead>
                    <tbody>
                      {list.map((t) => (
                        <tr key={t.id} className={`${pick === t.id ? 'selected' : ''} ${t.active ? '' : 'dim'}`}>
                          <td><button type="button" className="hj-link-btn" onClick={() => setPick(t.id)}>{tagLabel(t)}</button></td>
                          <td>{APPLIES[t.applies_to]}</td>
                          <td>{t.description || '—'}</td>
                          <td>{t.active ? 'Yes' : 'No'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
            );
          })}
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
      {links.loading ? <Spinner /> : <>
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
            {job && (jobCodes.loading ? <Spinner /> : jobCodes.data.length === 0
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
