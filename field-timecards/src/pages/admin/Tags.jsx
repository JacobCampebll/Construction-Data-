import { useState } from 'react';
import { db, must, friendly } from '../../lib/supabase.js';
import { useLoad, ErrorNote, JobPicker, Modal } from '../../components/ui.jsx';
import { Spinner } from '../../components/hj/Feedback.jsx';
import { LinkButton } from '../../components/hj/Buttons.jsx';
import GroupBars from '../../components/hj/GroupBars.jsx';
import Icon from '../../components/hj/Icon.jsx';
import { toCsv, download } from '../../lib/csv.js';

const APPLIES = { job: 'Job Tags', cost_code: 'Cost Code Tags', any: 'Job and Cost Code Tags', transaction: 'Transaction Tags' };

// Group a tag by the text before ": " in its name ("Paving: Night work" -> Paving),
// otherwise by what it is used on. No extra table: the group lives in the name.
export function tagGroup(t) {
  const m = /^([^:]{1,40}):\s+\S/.exec(t.name || '');
  return m ? m[1].trim() : APPLIES[t.applies_to] || 'Tags';
}
export const tagLabel = (t) => (/^[^:]{1,40}:\s+\S/.test(t.name || '') ? t.name.slice(t.name.indexOf(':') + 1).trim() : t.name);

// Named groups first (alphabetical), then the ungrouped ones: Job Tags, Cost Code Tags, General (C6).
const UNGROUPED = Object.values(APPLIES);
export function groupTags(tags = []) {
  const m = new Map();
  for (const t of tags) {
    const g = tagGroup(t);
    if (!m.has(g)) m.set(g, []);
    m.get(g).push(t);
  }
  const rank = (g) => (UNGROUPED.includes(g) ? 1 + UNGROUPED.indexOf(g) : 0);
  return [...m.entries()].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b));
}

// Bar label: group names in capitals; the ungrouped bars read JOB TAGS / COST CODE TAGS / GENERAL.
export const groupLabel = (g) => (g === APPLIES.any ? 'GENERAL' : String(g).toUpperCase());
export const isNamedGroup = (g) => !UNGROUPED.includes(g);
// transaction: tags put on one cost code line of a time card (card_cost_code_tag).
export const USED_ON = [['any', 'Cost codes and jobs'], ['cost_code', 'Cost codes'], ['job', 'Jobs'], ['transaction', 'Time card lines (transactions)']];
const clean = (v) => String(v ?? '').replace(/:/g, '').trim();

export const TAGS_INTRO = 'Tag your transactions to easily find what you need later (in reports, accounting exports, etc.). To get started, set up your transaction tags below.';
export const TAGS_HELP = 'Tags group work across jobs, for example Paving, Milling, Extra work (on cost codes) or District 7, Private (on jobs). A tag named "Group: Tag" sits in that group. The Costs By Tag and Quantities By Tag reports add up everything carrying a tag.';

// CSV of tags (DOWNLOAD ALL). jobFilter: only tags linked to this job, and only its links.
export async function tagsCsv(tags, jobFilter) {
  const [jobs, codes] = await Promise.all([
    db.from('job_tag').select('tag_id,job_number').then(must),
    db.from('cost_code_tag').select('tag_id, cost_code:cost_code_id(job_number,code)').then(must),
  ]);
  const jobRows = jobFilter ? jobs.filter((j) => j.job_number === jobFilter) : jobs;
  const codeRows = jobFilter ? codes.filter((c) => c.cost_code?.job_number === jobFilter) : codes;
  const list = jobFilter ? tags.filter((t) => jobRows.some((j) => j.tag_id === t.id)) : tags;
  return list.map((t) => ({
    group: tagGroup(t), tag: tagLabel(t), name: t.name, used_on: APPLIES[t.applies_to], description: t.description || '', active: t.active ? 'Yes' : 'No',
    jobs: jobRows.filter((j) => j.tag_id === t.id).map((j) => j.job_number).join(' '),
    cost_codes: codeRows.filter((c) => c.tag_id === t.id).map((c) => `${c.cost_code?.job_number}/${c.cost_code?.code}`).join(' '),
  }));
}
export const TAG_CSV_COLS = ['group', 'tag', 'name', 'used_on', 'description', 'active', 'jobs', 'cost_codes'].map((k) => ({ label: k, key: k }));

// + Add Group: group name, first tag, used on. job: also link the new tag to that job.
export function AddTagGroupModal({ onClose, onSaved, job }) {
  const [group, setGroup] = useState('');
  const [tag, setTag] = useState('');
  const [applies, setApplies] = useState(job ? 'job' : 'any');
  const [err, setErr] = useState('');
  async function save() {
    setErr('');
    if (!clean(group)) { setErr('Give the group a name.'); return; }
    if (!clean(tag)) { setErr('Give the first tag a name.'); return; }
    try {
      const t = must(await db.from('tag').insert({ name: `${clean(group)}: ${clean(tag)}`, applies_to: applies }).select().single());
      if (job && t?.id) must(await db.from('job_tag').upsert({ job_number: job, tag_id: t.id }));
      onSaved(t);
    } catch (e) { setErr(friendly(e)); }
  }
  return (
    <Modal title="Add Group" onClose={onClose}>
      <div className="stack">
        <label>Group name<input autoFocus aria-label="Group name" value={group} onChange={(e) => setGroup(e.target.value)} placeholder="e.g. WKORDER" /></label>
        <label>First tag<input aria-label="New tag name (first tag)" value={tag} onChange={(e) => setTag(e.target.value)} placeholder="e.g. 1001" /></label>
        <label>Used on
          <select aria-label="Used on" value={applies} onChange={(e) => setApplies(e.target.value)}>
            {USED_ON.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <ErrorNote error={err} />
        <div className="actions"><button className="btn primary" onClick={save}>Save</button><button className="btn" onClick={onClose}>Cancel</button></div>
      </div>
    </Modal>
  );
}

// ✎ Edit on a group bar: rename the group (every tag's prefix), its tags with Used on /
// Description / Active, add a tag, and the per-tag editor (jobs and cost codes, delete).
export function TagGroupModal({ group, tags, onClose, onChanged, job }) {
  const named = isNamedGroup(group);
  const [name, setName] = useState(named ? group : '');
  const [newTag, setNewTag] = useState('');
  const [applies, setApplies] = useState(job ? 'job' : tags[0]?.applies_to || 'any');
  const [pick, setPick] = useState('');
  const [err, setErr] = useState('');
  const tag = tags.find((t) => t.id === pick);
  async function run(fn) {
    setErr('');
    try { await fn(); onChanged(); } catch (e) { setErr(friendly(e)); }
  }
  const rename = () => run(async () => {
    const g = clean(name);
    if (!g || g === group) return;
    for (const t of tags) must(await db.from('tag').update({ name: `${g}: ${tagLabel(t)}` }).eq('id', t.id));
  });
  const update = (t, patch) => run(async () => must(await db.from('tag').update(patch).eq('id', t.id)));
  const add = () => run(async () => {
    const label = clean(newTag);
    if (!label) throw new Error('Give the tag a name.');
    const full = named ? `${group}: ${label}` : label;
    const t = must(await db.from('tag').insert({ name: full, applies_to: named ? applies : tags[0]?.applies_to || applies }).select().single());
    if (job && t?.id) must(await db.from('job_tag').upsert({ job_number: job, tag_id: t.id }));
    setNewTag('');
  });
  return (
    <Modal title={`Edit ${groupLabel(group)}`} onClose={onClose} wide>
      <div className="stack">
        {named && (
          <div className="filter-row">
            <label className="grow">Group name<input aria-label="Group name" value={name} onChange={(e) => setName(e.target.value)} /></label>
            <button className="btn" disabled={!clean(name) || clean(name) === group} onClick={rename}>Rename group</button>
          </div>
        )}
        <table className="data hj-tag-table">
          <thead><tr><th>Tag</th><th>Used On</th><th>Description</th><th>Active</th></tr></thead>
          <tbody>
            {tags.map((t) => (
              <tr key={t.id} className={`${pick === t.id ? 'selected' : ''} ${t.active ? '' : 'dim'}`}>
                <td><button type="button" className="hj-link-btn plain" onClick={() => setPick(pick === t.id ? '' : t.id)}>{tagLabel(t)}</button></td>
                <td>
                  <select aria-label={`Used on for ${tagLabel(t)}`} value={t.applies_to} onChange={(e) => update(t, { applies_to: e.target.value })}>
                    {USED_ON.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                </td>
                <td><input aria-label={`Description for ${tagLabel(t)}`} defaultValue={t.description || ''} onBlur={(e) => e.target.value !== (t.description || '') && update(t, { description: e.target.value.trim() || null })} /></td>
                <td><input type="checkbox" aria-label={`Active ${tagLabel(t)}`} checked={t.active !== false} onChange={(e) => update(t, { active: e.target.checked })} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="filter-row">
          <label className="grow">New tag<input aria-label="New tag" value={newTag} onChange={(e) => setNewTag(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} /></label>
          {named && (
            <label>Used on
              <select aria-label="New tag used on" value={applies} onChange={(e) => setApplies(e.target.value)}>
                {USED_ON.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
          )}
          <button className="btn primary" onClick={add}>Add tag</button>
        </div>
        <ErrorNote error={err} />
        {tag && <TagEditor key={tag.id} tag={tag} onChanged={onChanged} onDeleted={() => { setPick(''); onChanged(); }} setErr={setErr} />}
        <div className="actions"><button className="btn" onClick={onClose}>Close</button></div>
      </div>
    </Modal>
  );
}

// Group bars for a list of tags (Setup › Transaction Tags and a job's Transaction Tags tab).
export function TagGroups({ tags, onAdd, onEdit }) {
  const groups = groupTags(tags);
  return (
    <GroupBars
      onAdd={onAdd}
      onEdit={(g) => onEdit(g.key)}
      groups={groups.map(([g, list]) => ({
        key: g, label: groupLabel(g), count: list.length,
        children: (
          <ul className="hj-group-values">
            {list.map((t) => (
              <li key={t.id} className={t.active ? '' : 'dim'}>{tagLabel(t)} <span className="muted small">{APPLIES[t.applies_to]}{t.description ? ` · ${t.description}` : ''}</span></li>
            ))}
          </ul>
        ),
      }))}
      empty={<p className="muted small">No tags yet.</p>}
    />
  );
}

// Setup › Jobs › Transaction Tags (HeavyJob 04). Tags group cost codes and jobs for the tag reports.
export default function Tags() {
  const [err, setErr] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState('');
  const tags = useLoad(async () => must(await db.from('tag').select('*').order('name')), []);
  const list = tags.data || [];
  async function downloadAll() {
    setErr('');
    try { download('transaction_tags.csv', toCsv(await tagsCsv(list), TAG_CSV_COLS)); } catch (e) { setErr(friendly(e)); }
  }
  const editTags = editing ? list.filter((t) => tagGroup(t) === editing) : [];
  return (
    <section className="stack hj-tags-page">
      <p className="hj-tags-intro">{TAGS_INTRO} <span className="hj-help-tip" title={TAGS_HELP} aria-label={TAGS_HELP} role="img"><Icon name="help" size={14} /></span></p>
      <div><LinkButton icon="download" onClick={downloadAll}>DOWNLOAD ALL</LinkButton></div>
      <ErrorNote error={err || tags.error} />
      {tags.loading ? <Spinner /> : <TagGroups tags={list} onAdd={() => setAdding(true)} onEdit={setEditing} />}
      {adding && <AddTagGroupModal onClose={() => setAdding(false)} onSaved={() => { setAdding(false); tags.reload(); }} />}
      {editing && editTags.length > 0 && <TagGroupModal group={editing} tags={editTags} onClose={() => setEditing('')} onChanged={tags.reload} />}
    </section>
  );
}

export function TagEditor({ tag, onChanged, onDeleted, setErr }) {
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
  const onCodes = tag.applies_to !== 'job' && tag.applies_to !== 'transaction';
  const onJobs = tag.applies_to !== 'cost_code' && tag.applies_to !== 'transaction';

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
        {tag.applies_to === 'transaction' && <p className="muted small">Put this tag on a cost code line of a time card (the tag button under the cost code on the card).</p>}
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
              ? <p className="muted small">No cost codes set up for {job.job_number}. Add them on the job's Cost Codes tab (Setup › Jobs › Job List).</p>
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
