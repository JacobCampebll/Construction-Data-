import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { db, must, friendly } from '../../lib/supabase.js';
import { fetchAllPages } from '../../lib/jobsData.js';
import { useLoad, ErrorNote, JobPicker, Modal } from '../../components/ui.jsx';
import { Spinner } from '../../components/hj/Feedback.jsx';
import GroupBars from '../../components/hj/GroupBars.jsx';
import Icon from '../../components/hj/Icon.jsx';
import { useSettings } from '../Admin.jsx';
import {
  FILTER_TABS, PAY_ITEM_KEY, SEED_GROUPS, filterGroupValues, loadFilterGroups, seedItems, sortGroups,
} from '../../lib/setupFilters.js';
import { getSetupValue, putSetupValue, LOCAL_NOTE } from '../../lib/setupStore.js';

const VALUE_WORD = { job: 'Job', cost_code: 'Job / cost code', pay_item: 'Pay item' };

// The values of one open group: each value with its jobs (or cost codes) as chips.
function GroupValues({ items }) {
  const vals = filterGroupValues(items);
  if (!vals.length) return <p className="muted small">No values yet. Use Edit to give jobs a value.</p>;
  return (
    <table className="data hj-filter-values">
      <tbody>
        {vals.map((v) => (
          <tr key={v.label}>
            <th scope="row">{v.label}</th>
            <td><span className="chips-row">{v.values.map((x) => <span key={x} className="chip">{x}</span>)}</span></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// Name prompt for + Add Group (not window.prompt).
function AddGroupModal({ onClose, onSave }) {
  const [name, setName] = useState('');
  const [err, setErr] = useState('');
  async function save() {
    if (!name.trim()) { setErr('Give the group a name.'); return; }
    const e = await onSave(name.trim());
    if (e) setErr(e);
  }
  return (
    <Modal title="Add Group" onClose={onClose}>
      <div className="stack">
        <label>Group name<input autoFocus aria-label="Group name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} placeholder="e.g. County" /></label>
        <ErrorNote error={err} />
        <div className="actions"><button className="btn primary" onClick={save}>Save</button><button className="btn" onClick={onClose}>Cancel</button></div>
      </div>
    </Modal>
  );
}

// ✎ Edit: name, description, and a two-column editor (job / cost code → its value).
function EditGroupModal({ tab, group, onClose, onSave }) {
  const [name, setName] = useState(group.name || '');
  const [description, setDescription] = useState(group.description || '');
  const [rows, setRows] = useState(() => (group.items || []).map((i) => ({ value: String(i.value), label: i.label || '' })));
  const [err, setErr] = useState('');
  const set = (i, patch) => setRows(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  async function save() {
    setErr('');
    if (!name.trim()) { setErr('Give the group a name.'); return; }
    const clean = rows.map((r) => ({ value: String(r.value || '').trim(), label: String(r.label || '').trim() })).filter((r) => r.value);
    const dup = clean.find((r, i) => clean.findIndex((x) => x.value === r.value) !== i);
    if (dup) { setErr(`${dup.value} is listed twice.`); return; }
    const e = await onSave({ name: name.trim(), description: description.trim() || null, items: clean });
    if (e) setErr(e);
  }
  return (
    <Modal title={`Edit ${group.name}`} onClose={onClose} wide>
      <div className="stack">
        <div className="filter-row">
          <label className="grow">Group name<input aria-label="Group name" value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label className="grow">Description<input aria-label="Description" value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        </div>
        <table className="data hj-filter-editor">
          <thead><tr><th>{VALUE_WORD[tab]}</th><th>Value</th><th /></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td>
                  {tab === 'job' ? (
                    <JobPicker value={r.value ? { job_number: r.value } : null} onChange={(j) => set(i, { value: j.job_number })} placeholder="Pick a job" />
                  ) : (
                    <input aria-label={`${VALUE_WORD[tab]} ${i + 1}`} value={r.value} placeholder={tab === 'cost_code' ? '226436/1010' : 'Pay item'} onChange={(e) => set(i, { value: e.target.value })} />
                  )}
                </td>
                <td><input aria-label={`Value ${i + 1}`} value={r.label} placeholder="e.g. Madison" onChange={(e) => set(i, { label: e.target.value })} /></td>
                <td><button type="button" className="hj-bar-link delete" aria-label={`Remove row ${i + 1}`} onClick={() => setRows(rows.filter((_, k) => k !== i))}><Icon name="minus" size={11} />Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div><button type="button" className="hj-link-btn plain" onClick={() => setRows([...rows, { value: '', label: '' }])}><Icon name="plus" size={12} />Add row</button></div>
        <ErrorNote error={err} />
        <div className="actions"><button className="btn primary" onClick={save}>Save</button><button className="btn" onClick={onClose}>Cancel</button></div>
      </div>
    </Modal>
  );
}

// Jobs and Cost Code tabs: filter_group rows for one applies_to (FB-FILTER).
function TableTab({ applies }) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const data = useLoad(() => loadFilterGroups(db, applies), [applies]);
  const groups = data.data;
  if (data.loading) return <Spinner />;
  if (groups == null) return <p className="muted">Setup filters are not available in this database.</p>;
  const hasSeed = applies === 'job' && SEED_GROUPS.every(([n]) => groups.some((g) => g.name.toLowerCase() === n.toLowerCase()));

  async function addGroup(name) {
    const { error } = await db.from('filter_group').insert({ name, applies_to: applies, sort: (groups.at(-1)?.sort || 0) + 10 });
    if (error) return friendly(error);
    setAdding(false); data.reload(); return null;
  }
  async function saveGroup(g, v) {
    try {
      must(await db.from('filter_group').update({ name: v.name, description: v.description }).eq('id', g.id));
      const keep = new Set(v.items.map((i) => i.value));
      const gone = (g.items || []).filter((i) => !keep.has(String(i.value))).map((i) => i.id).filter(Boolean);
      if (gone.length) must(await db.from('filter_group_item').delete().in('id', gone));
      if (v.items.length) {
        must(await db.from('filter_group_item').upsert(v.items.map((i, k) => ({ group_id: g.id, value: i.value, label: i.label || null, sort: k })), { onConflict: 'group_id,value' }));
      }
      setEditing(null); data.reload(); return null;
    } catch (e) { return friendly(e); }
  }
  async function remove(g) {
    if (!window.confirm(`Delete the filter group "${g.label}" and its values?`)) return;
    setErr('');
    const { error } = await db.from('filter_group').delete().eq('id', g.key);
    if (error) setErr(friendly(error)); else data.reload();
  }
  // C3: PM and Superintendent groups from the Monday Morning Report (admin click only).
  async function seed() {
    setErr(''); setOk('');
    try {
      const jobs = await fetchAllPages(() => db.from('v_jobs').select('job_number,pm,superintendent').eq('on_monday_report', true).order('job_number'));
      const missing = SEED_GROUPS.filter(([n]) => !groups.some((g) => g.name.toLowerCase() === n.toLowerCase()));
      const base = groups.at(-1)?.sort || 0;
      const made = must(await db.from('filter_group').insert(missing.map(([n], i) => ({ name: n, applies_to: 'job', sort: base + 10 * (i + 1) }))).select('id,name')) || [];
      for (const g of made) {
        const field = SEED_GROUPS.find(([n]) => n === g.name)?.[1];
        const items = field ? seedItems(jobs, field) : [];
        if (g.id && items.length) must(await db.from('filter_group_item').insert(items.map((it) => ({ ...it, group_id: g.id }))));
      }
      setOk(`Created ${missing.map(([n]) => n).join(' and ')} from the Monday Morning Report.`);
      data.reload();
    } catch (e) { setErr(friendly(e)); }
  }

  return (
    <>
      <ErrorNote error={err} />
      {ok && <p className="ok small">{ok}</p>}
      <GroupBars
        onAdd={() => setAdding(true)}
        onEdit={(g) => setEditing(groups.find((x) => x.id === g.key))}
        onDelete={remove}
        groups={sortGroups(groups).map((g) => ({ key: g.id, label: g.name, count: filterGroupValues(g.items).length, children: <><GroupValues items={g.items} />{g.description && <p className="small muted">{g.description}</p>}</> }))}
        empty={<p className="muted small">No filter groups yet.</p>}
      />
      {applies === 'job' && !hasSeed && (
        <p><button type="button" className="hj-link-btn plain muted-link" onClick={seed}>Create PM and Superintendent groups from the Monday Morning Report</button></p>
      )}
      {adding && <AddGroupModal onClose={() => setAdding(false)} onSave={addGroup} />}
      {editing && <EditGroupModal tab={applies} group={editing} onClose={() => setEditing(null)} onSave={(v) => saveGroup(editing, v)} />}
    </>
  );
}

// Pay Item tab: no applies_to value for pay items, so groups live in a setting (FB-PAYITEM).
function PayItemTab() {
  const st = useSettings();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);
  const [note, setNote] = useState('');
  if (!st.s && !st.error) return <Spinner />;
  const list = getSetupValue(st.s, PAY_ITEM_KEY, []);
  const groups = Array.isArray(list) ? list : [];
  async function write(next) {
    const r = await putSetupValue(st.putMany, PAY_ITEM_KEY, next);
    if (r.local) { st.setErr(''); setNote(LOCAL_NOTE); } else setNote('');
    return r.ok ? null : 'Could not save.';
  }
  const asGroup = (g, i) => ({ id: String(i), name: g.name, description: g.description, items: (g.values || []).map((v) => ({ value: v.value, label: v.label })) });
  return (
    <>
      <ErrorNote error={st.err} />
      {note && <p className="small warn-text">{note}</p>}
      <GroupBars
        onAdd={() => setAdding(true)}
        onEdit={(g) => setEditing(Number(g.key))}
        onDelete={async (g) => { if (window.confirm(`Delete the filter group "${g.label}"?`)) await write(groups.filter((_, i) => String(i) !== g.key)); }}
        groups={groups.map((g, i) => ({ key: String(i), label: g.name, count: filterGroupValues(g.values).length, children: <GroupValues items={g.values || []} /> }))}
        empty={<p className="muted small">No pay item filter groups yet.</p>}
      />
      {adding && <AddGroupModal onClose={() => setAdding(false)} onSave={async (name) => { const e = await write([...groups, { name, values: [] }]); if (!e) setAdding(false); return e; }} />}
      {editing != null && groups[editing] && (
        <EditGroupModal
          tab="pay_item" group={asGroup(groups[editing], editing)} onClose={() => setEditing(null)}
          onSave={async (v) => {
            const e = await write(groups.map((g, i) => (i === editing ? { name: v.name, description: v.description, values: v.items } : g)));
            if (!e) setEditing(null);
            return e;
          }}
        />
      )}
    </>
  );
}

// Setup → Jobs → Setup Filters (HeavyJob 03, 27, 28): folder tabs Jobs · Cost Code · Pay Item.
export default function SetupFilters() {
  const [params, setParams] = useSearchParams();
  const tab = FILTER_TABS.some(([k]) => k === params.get('tab')) ? params.get('tab') : 'job';
  return (
    <section className="stack hj-setup-filters">
      <div className="hj-tabs folder" role="tablist" aria-label="Setup filter type">
        {FILTER_TABS.map(([k, l, icon]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setParams({ tab: k }, { replace: true })}>
            <Icon name={icon} size={12} />{l}
          </button>
        ))}
      </div>
      <div className="hj-tab-body" role="tabpanel" aria-label={FILTER_TABS.find(([k]) => k === tab)[1]}>
        <p className="small muted">Give each job a value in a category (County, PM, Work Type). Reports and the Job List can then pick jobs by that value.</p>
        {tab === 'pay_item' ? <PayItemTab /> : <TableTab key={tab} applies={tab} />}
      </div>
    </section>
  );
}
