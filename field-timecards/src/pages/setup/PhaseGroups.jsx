import { useState } from 'react';
import { db, must, friendly } from '../../lib/supabase.js';
import { useLoad, ErrorNote, JobPicker } from '../../components/ui.jsx';
import { Spinner } from '../../components/hj/Feedback.jsx';

// Setup → Phase Groups: named groups of cost codes (patterns with * as a wildcard),
// company-wide or for one job. Quantities can group its rows by them.
export default function PhaseGroups() {
  const [edit, setEdit] = useState(null);
  const [err, setErr] = useState('');
  const groups = useLoad(async () => must(await db.from('phase_group').select('*').order('job_number', { nullsFirst: true }).order('sort').order('name')), []);
  const codes = useLoad(async () => must(await db.from('phase_group_code').select('*')), []);
  const patsOf = (id) => (codes.data || []).filter((c) => c.group_id === id).map((c) => c.code_pattern).sort();

  async function save() {
    setErr('');
    if (!edit.name.trim()) { setErr('Name the group.'); return; }
    const pats = [...new Set(edit.patterns.split(/[\s,;]+/).map((p) => p.trim()).filter(Boolean))];
    if (!pats.length) { setErr('Add at least one cost code or pattern, like 201* or 305.10.'); return; }
    const sort = Number(edit.sort || 0);
    const row = { name: edit.name.trim(), job_number: edit.job?.job_number || null, sort: Number.isNaN(sort) ? 0 : sort, color: edit.color || null };
    try {
      let id = edit.id;
      if (id) must(await db.from('phase_group').update(row).eq('id', id));
      else id = must(await db.from('phase_group').insert(row).select('id').single()).id;
      const before = patsOf(id);
      const drop = before.filter((p) => !pats.includes(p));
      const add = pats.filter((p) => !before.includes(p));
      if (drop.length) must(await db.from('phase_group_code').delete().eq('group_id', id).in('code_pattern', drop));
      if (add.length) must(await db.from('phase_group_code').insert(add.map((code_pattern) => ({ group_id: id, code_pattern }))));
      setEdit(null); groups.reload(); codes.reload();
    } catch (e) { setErr(friendly(e)); }
  }
  async function remove(g) {
    if (!window.confirm(`Delete the phase group ${g.name}?`)) return;
    const { error } = await db.from('phase_group').delete().eq('id', g.id);
    if (error) setErr(friendly(error)); else { groups.reload(); codes.reload(); }
  }

  return (
    <div className="pg-page">
      <p className="small muted">Group cost codes into phases (Base, Surface, Striping…). Use * as a wildcard: <code>201*</code> takes every code starting with 201. A group without a job applies to every job. Quantities → Details can group by these.</p>
      <div className="actions compact">{!edit && <button className="btn primary" onClick={() => setEdit({ name: '', job: null, patterns: '', sort: 0, color: '' })}>Add phase group</button>}</div>
      {edit && (
        <section className="panel stack sf-form" aria-label={edit.id ? 'Edit phase group' : 'Add phase group'}>
          <div className="sf-row">
            <label className="grow">Name <input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label>
            <label>Order <input type="number" step="1" value={edit.sort} onChange={(e) => setEdit({ ...edit, sort: e.target.value })} className="js-count" /></label>
            <label>Color <input type="color" value={edit.color || '#166534'} onChange={(e) => setEdit({ ...edit, color: e.target.value })} /></label>
          </div>
          <label>Job <JobPicker value={edit.job} onChange={(j) => setEdit({ ...edit, job: j })} placeholder="Every job (or pick one)" /></label>
          {edit.job && <button type="button" className="hj-link-btn" onClick={() => setEdit({ ...edit, job: null })}>Every job</button>}
          <label>Cost codes or patterns <textarea rows={2} value={edit.patterns} onChange={(e) => setEdit({ ...edit, patterns: e.target.value })} placeholder="201*, 202*, 305.10" /></label>
          <ErrorNote error={err} />
          <div className="actions"><button className="btn primary" onClick={save}>Save</button><button className="btn" onClick={() => { setEdit(null); setErr(''); }}>Cancel</button></div>
        </section>
      )}
      {!edit && <ErrorNote error={err} />}
      <ErrorNote error={groups.error || codes.error} />
      {groups.loading || codes.loading ? <Spinner /> : !(groups.data || []).length ? <p className="muted">No phase groups yet.</p> : (
        <div className="grid-scroll">
          <table className="data">
            <thead><tr><th>Group</th><th>Job</th><th>Codes</th><th>Order</th><th /></tr></thead>
            <tbody>
              {groups.data.map((g) => (
                <tr key={g.id}>
                  <td>{g.color && <span className="pg-swatch" style={{ background: g.color }} />}<b>{g.name}</b></td>
                  <td>{g.job_number || 'Every job'}</td>
                  <td>{patsOf(g.id).join(', ')}</td>
                  <td>{g.sort}</td>
                  <td className="actions">
                    <button type="button" className="hj-link-btn" onClick={() => setEdit({ id: g.id, name: g.name, job: g.job_number ? { job_number: g.job_number } : null, patterns: patsOf(g.id).join(', '), sort: g.sort, color: g.color || '' })}>Edit</button>
                    <button type="button" className="hj-link-btn" onClick={() => remove(g)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
