import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { db, must, friendly } from '../../lib/supabase.js';
import { fetchAllPages } from '../../lib/jobsData.js';
import { useLoad, ErrorNote } from '../../components/ui.jsx';
import Icon from '../../components/hj/Icon.jsx';
import MenuButton from '../../components/hj/MenuButton.jsx';
import { Signoff, TimeCardOptions, PayrollOptions, useSettings } from '../Admin.jsx';
import { putSetupValue, getSetupValue, LOCAL_NOTE } from '../../lib/setupStore.js';
import {
  WARN_KEY, LEVELS, WEEKDAYS, SCHEDULED_KINDS, normalizeTemplates, templateForJob, defaultRules,
} from '../../lib/cardWarnings.js';
import { JOB_SETUP_KEY, jobSetupOf, loadJobSetups, saveJobSetups } from './jobData.js';
import { useSession } from '../../lib/session.jsx';
import { isLaborSet, isEquipmentSet } from './rateSetData.js';
import { JobsModal } from './RateSetParts.jsx';

// ---------------------------------------------------------------------------
// Preferences: five folder tabs (I1). Labels unchanged.
// ---------------------------------------------------------------------------
export const PREF_TABS = [
  ['options', 'Time Card Options'],
  ['payroll', 'Payroll and Exports'],
  ['signatures', 'Signature Questions'],
  ['warnings', 'Time Card Warnings'],
  ['defaults', 'Setup Defaults'],
];
const PREF_ICONS = { options: 'timecard', payroll: 'dollar', signatures: 'pencil', warnings: 'alert', defaults: 'gear' };

export function Preferences() {
  const [params, setParams] = useSearchParams();
  const tab = PREF_TABS.some(([k]) => k === params.get('tab')) ? params.get('tab') : 'options';
  return (
    <section className="stack">
      <div className="hj-tabs folder" role="tablist" aria-label="Preferences">
        {PREF_TABS.map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setParams({ tab: k }, { replace: true })}>
            <Icon name={PREF_ICONS[k]} size={12} />{l}
          </button>
        ))}
      </div>
      <div className="hj-tab-body" role="tabpanel" aria-label={PREF_TABS.find(([k]) => k === tab)[1]}>
        {tab === 'options' && <TimeCardOptions />}
        {tab === 'payroll' && <PayrollOptions />}
        {tab === 'signatures' && <SignatureQuestions />}
        {tab === 'warnings' && <WarningTemplates />}
        {tab === 'defaults' && <SetupDefaults />}
      </div>
    </section>
  );
}

const saveMsg = (res) => (res.local ? LOCAL_NOTE : res.ok ? 'Saved.' : 'Could not save.');

// ---------------------------------------------------------------------------
// Signature Questions (I5): three slots = the first three active signoff_question rows by sort.
// The answer type is signoff_question.answer_type ('yesno' | 'free'); a free-form answer is kept
// in card_signoff.answer_text. The old setting signoff_answer_types is read only for a row that
// has no answer_type.
// ---------------------------------------------------------------------------
export const ANSWER_TYPES_KEY = 'signoff_answer_types';
export const answerTypeOf = (q, legacy = {}) => {
  if (q && (q.answer_type === 'free' || q.answer_type === 'yesno')) return q.answer_type;
  return q && legacy && typeof legacy === 'object' && legacy[q.id] === 'free' ? 'free' : 'yesno';
};
export const SLOT_COUNT = 3;
export const signoffSlots = (rows = []) => rows.filter((q) => q.active !== false).slice().sort((a, b) => Number(a.sort ?? 0) - Number(b.sort ?? 0)).slice(0, SLOT_COUNT);

export function SignatureQuestions() {
  const st = useSettings();
  const data = useLoad(async () => must(await db.from('signoff_question').select('*').order('sort')), []);
  const [draft, setDraft] = useState(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [tick, setTick] = useState(0);
  const rows = data.data || [];
  const slots = signoffSlots(rows);
  const types = getSetupValue(st.s, ANSWER_TYPES_KEY, {}) || {};
  useEffect(() => {
    if (!data.data || !st.s) return;
    setDraft([0, 1, 2].map((i) => ({ prompt: slots[i]?.prompt || '', type: slots[i] ? answerTypeOf(slots[i], types) : 'yesno' })));
  }, [data.data, st.s]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!draft) return <section className="panel"><ErrorNote error={data.error || st.error} /></section>;
  const set = (i, patch) => { setMsg(''); setDraft((d) => d.map((x, j) => (j === i ? { ...x, ...patch } : x))); };
  async function save() {
    setErr(''); setMsg('');
    let maxSort = rows.reduce((m, q) => Math.max(m, Number(q.sort || 0)), 0);
    for (let i = 0; i < SLOT_COUNT; i += 1) {
      const q = slots[i];
      const text = draft[i].prompt.trim();
      const type = draft[i].type === 'free' ? 'free' : 'yesno';
      if (q && !text) {
        const { error } = await db.from('signoff_question').update({ active: false }).eq('id', q.id);
        if (error) { setErr(friendly(error)); return; }
      } else if (q && (text !== q.prompt || type !== answerTypeOf(q, types))) {
        const patch = {};
        if (text !== q.prompt) patch.prompt = text;
        if (type !== answerTypeOf(q, types)) patch.answer_type = type;
        const { error } = await db.from('signoff_question').update(patch).eq('id', q.id);
        if (error) { setErr(friendly(error)); return; }
      } else if (!q && text) {
        maxSort += 10;
        const res = await db.from('signoff_question').insert({ prompt: text, sort: maxSort, active: true, answer_type: type }).select().single();
        if (res.error) { setErr(friendly(res.error)); return; }
      }
    }
    setMsg('Saved.');
    data.reload();
    setTick((t) => t + 1);
  }
  return (
    <section className="panel pref-card sig">
      <p>Create customized questions for employees to answer when they sign off on the time card.</p>
      <ErrorNote error={err || data.error} />
      {draft.map((d, i) => (
        <div key={i} className="sig-slot">
          <h3 className="pref-rule">Question {i + 1}:</h3>
          <div className="sig-types" role="radiogroup" aria-label={`Question ${i + 1} answer choices`}>
            <span className="small">Answer choices:</span>
            <label className="check"><input type="radio" name={`sig-type-${i}`} checked={d.type === 'yesno'} onChange={() => set(i, { type: 'yesno' })} /> Yes/No</label>
            <label className="check"><input type="radio" name={`sig-type-${i}`} checked={d.type === 'free'} onChange={() => set(i, { type: 'free' })} /> Free-form</label>
          </div>
          <textarea rows={5} aria-label={`Question ${i + 1}`} value={d.prompt} onChange={(e) => set(i, { prompt: e.target.value })} />
        </div>
      ))}
      <div className="pref-foot">
        {msg && <span className={msg === 'Saved.' ? 'ok' : 'small warn-text'}>{msg}</span>}
        <button type="button" className="btn hj-btn primary" onClick={save}><Icon name="check" size={13} /> Save</button>
      </div>
      <details className="sig-more">
        <summary>More questions (Allen)</summary>
        <p className="small muted">Every question, including those past the first three and inactive ones. Employees answer each active question.</p>
        <Signoff key={tick} />
      </details>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Time Card Warnings (I6): templates of Ignore / Warn rules, saved in setting
// timecard_warning_templates; jobs pick one in job_setup[job].warning_template (FB-WARN).
// ---------------------------------------------------------------------------
export const ALLEN_WARNINGS = (s = {}) => [
  ['Weekly hours over 40', 'Shown in red on the time card, the Weekly Hours popover and the hours reports.'],
  ['Sign-off answers missing', s.require_signoff !== false ? 'A card cannot be submitted until every employee answers every active question.' : 'Cards can be submitted with answers missing (Time Card Options).'],
  ['Edited after approval', s.clear_approval_on_edit !== false ? 'Editing hours on an approved card sends it back to Submitted.' : 'Approved cards stay approved when edited (Time Card Options).'],
  ['Revised after payroll', 'Cards changed after they were sent to payroll show in Reports → Time Card Status.'],
  ['Scheduled with no card', 'Foremen on the crew schedule with no card show on the Dashboard and in Schedule vs Cards.'],
];

const newId = (list) => {
  let n = list.length + 1;
  while (list.some((t) => t.id === `wt-${String(n).padStart(3, '0')}`)) n += 1;
  return `wt-${String(n).padStart(3, '0')}`;
};
const nextName = (list) => {
  let n = list.length + 1;
  while (list.some((t) => t.name === `Warning Template ${String(n).padStart(3, '0')}`)) n += 1;
  return `Warning Template ${String(n).padStart(3, '0')}`;
};

function LevelSelect({ label, value, onChange }) {
  return (
    <select className="wt-level" aria-label={`${label} level`} value={value} onChange={(e) => onChange(e.target.value)}>
      {LEVELS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
    </select>
  );
}

function DayChips({ label, days, onChange }) {
  const all = !days?.length || days.includes('all');
  const toggle = (k) => {
    if (k === 'all') { onChange(['all']); return; }
    const cur = all ? [] : days;
    const next = cur.includes(k) ? cur.filter((d) => d !== k) : [...cur, k];
    onChange(next.length ? next : ['all']);
  };
  return (
    <span className="wt-days" role="group" aria-label={`${label} days`}>
      <button type="button" className={`wt-chip${all ? ' on' : ''}`} aria-pressed={all} onClick={() => toggle('all')}>All days{all ? ' ×' : ''}</button>
      {WEEKDAYS.map(([k, l]) => {
        const on = !all && days.includes(k);
        return <button key={k} type="button" className={`wt-chip${on ? ' on' : ''}`} aria-pressed={on} onClick={() => toggle(k)}>{l}</button>;
      })}
    </span>
  );
}

function TagPick({ label, tags, value = [], onChange }) {
  const n = value.length;
  return (
    <details className="wt-tags">
      <summary aria-label={`${label} tags`}>{n} tag{n === 1 ? '' : 's'} selected</summary>
      <fieldset className="hj-pop-checks">
        {(tags || []).length === 0 && <span className="small muted">No tags yet (Setup › Transaction Tags).</span>}
        {(tags || []).map((t) => (
          <label key={t.id} className="check">
            <input type="checkbox" checked={value.includes(t.name)} onChange={() => onChange(value.includes(t.name) ? value.filter((x) => x !== t.name) : [...value, t.name])} /> {t.name}
          </label>
        ))}
      </fieldset>
    </details>
  );
}

export function WarningTemplates() {
  const st = useSettings();
  const jobs = useLoad(async () => await fetchAllPages(() => db.from('v_jobs').select('job_number,job_name,on_monday_report').eq('on_monday_report', true).order('job_number')), []);
  const tags = useLoad(async () => {
    const r = await db.from('tag').select('id,name').eq('active', true).order('name');
    return r.error ? [] : r.data || [];
  }, []);
  const [list, setList] = useState(null);
  const [sel, setSel] = useState('');
  const [msg, setMsg] = useState('');
  const [jobsOpen, setJobsOpen] = useState(false);
  const { profile } = useSession() || {};
  // Per-job template: field.job_setup.warning_template (the old job_setup setting only fills jobs with no row).
  const [setups, setSetups] = useState(null);
  const legacySetup = st.s ? getSetupValue(st.s, JOB_SETUP_KEY, null) : null;
  useEffect(() => {
    if (!st.s) return undefined;
    let live = true;
    loadJobSetups(legacySetup).then((m) => { if (live) setSetups(m); });
    return () => { live = false; };
  }, [st.s]); // eslint-disable-line react-hooks/exhaustive-deps
  const saved = st.s ? normalizeTemplates(getSetupValue(st.s, WARN_KEY, null)) : null;
  useEffect(() => {
    if (!st.s || list) return;
    setList(saved);
    setSel(saved.find((t) => t.is_default)?.id || saved[0].id);
  }, [st.s]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!st.s || !list) return <section className="panel"><ErrorNote error={st.error} /></section>;
  const t = list.find((x) => x.id === sel) || list[0];
  const r = t.rules;
  const dirty = JSON.stringify(list) !== JSON.stringify(saved);
  const jobSetup = setups || {};
  const jobRows = jobs.data || [];
  const applied = jobRows.filter((j) => templateForJob(list, jobSetup, j.job_number).id === t.id);
  const assigned = jobRows.filter((j) => jobSetupOf(jobSetup, j.job_number).warning_template === t.id)
    .concat(Object.keys(jobSetup).filter((k) => jobSetupOf(jobSetup, k).warning_template === t.id && !jobRows.some((j) => j.job_number === k)).map((k) => ({ job_number: k })));

  const update = (fn) => { setMsg(''); setList((l) => l.map((x) => (x.id === t.id ? fn(x) : x))); };
  const rule = (k, patch) => update((x) => ({ ...x, rules: { ...x.rules, [k]: { ...x.rules[k], ...patch } } }));
  const level = (k, label) => <LevelSelect label={label} value={r[k].level} onChange={(v) => rule(k, { level: v })} />;

  function addTemplate(copy) {
    const id = newId(list);
    const base = copy ? JSON.parse(JSON.stringify(t.rules)) : defaultRules();
    setList([...list, { id, name: copy ? `${t.name} (copy)` : nextName(list), is_default: false, rules: base }]);
    setSel(id); setMsg('');
  }
  function rename() {
    const name = window.prompt('Template name', t.name);
    if (name && name.trim()) update((x) => ({ ...x, name: name.trim() }));
  }
  function remove() {
    if (list.length < 2 || !window.confirm(`Delete ${t.name}? Jobs using it go back to the default template.`)) return;
    let next = list.filter((x) => x.id !== t.id);
    if (t.is_default) next = next.map((x, i) => ({ ...x, is_default: i === 0 }));
    setList(next); setSel(next[0].id); setMsg('');
  }
  async function save() {
    const res = await putSetupValue(st.putMany, WARN_KEY, list);
    setMsg(saveMsg(res));
  }
  async function writeJobs(jobNums, value) {
    await saveJobSetups(jobNums, { warning_template: value || '' }, { current: jobSetup, email: profile?.email });
    setSetups((m) => {
      const next = { ...(m || {}) };
      for (const j of jobNums) next[j] = { ...jobSetupOf(next, j), warning_template: value || '' };
      return next;
    });
  }

  return (
    <section className="panel pref-card wt">
      <div className="wt-head">
        <select aria-label="Warning template" value={t.id} onChange={(e) => { setSel(e.target.value); setMsg(''); }}>
          {list.map((x) => <option key={x.id} value={x.id}>{x.name}{x.is_default ? ' (default)' : ''}</option>)}
        </select>
        <MenuButton
          label="Template Options" variant="link" align="left"
          items={[
            { key: 'new', label: 'New template', icon: 'plus', onClick: () => addTemplate(false) },
            { key: 'rename', label: 'Rename', icon: 'pencil', onClick: rename },
            { key: 'copy', label: 'Copy', icon: 'copy', onClick: () => addTemplate(true) },
            { key: 'default', label: 'Make default', icon: 'check', disabled: t.is_default, onClick: () => { setMsg(''); setList((l) => l.map((x) => ({ ...x, is_default: x.id === t.id }))); } },
            { key: 'delete', label: 'Delete', icon: 'trash', danger: true, disabled: list.length < 2, onClick: remove },
          ]}
        />
        <span className="wt-applied"><Icon name="user" size={13} />Applied to {applied.length} job{applied.length === 1 ? '' : 's'}</span>
        <button type="button" className="hj-link-btn" onClick={() => setJobsOpen(true)}><Icon name="plus" size={12} />View/select jobs</button>
      </div>
      {t.is_default && <p className="small muted">Jobs without a template use this one.</p>}

      <h3 className="pref-rule">Safety Warnings</h3>
      <div className="wt-rows">
        <div className="wt-row">{level('safety_meeting', 'Safety Meeting')}<span>if Safety Meeting not submitted on</span><DayChips label="Safety Meeting" days={r.safety_meeting.days} onChange={(d) => rule('safety_meeting', { days: d })} /></div>
        <div className="wt-row">{level('jha', 'JHA')}<span>if JHA not submitted on</span><DayChips label="JHA" days={r.jha.days} onChange={(d) => rule('jha', { days: d })} /></div>
        <div className="wt-row">{level('scheduled', 'Scheduled items')}<span>if the user has not completed scheduled</span>
          <select aria-label="Scheduled kind" value={r.scheduled.kind} onChange={(e) => rule('scheduled', { kind: e.target.value })}>
            {SCHEDULED_KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <div className="wt-row">{level('equip_inspection', 'Equipment inspection')}<span>if equipment hours are recorded without an inspection submitted</span>
          <span className="wt-info" title="Uses the pre-trip inspections for that equipment on the card's date."><Icon name="info" size={13} /></span>
        </div>
      </div>

      <h3 className="pref-rule">Time Card Warnings</h3>
      <div className="wt-rows">
        <div className="wt-row">{level('diary', 'Diary not sent')}<span>if Diary not sent</span></div>
        <div className="wt-row">{level('missing_qty', 'Missing production quantities')}<span>if cost code missing production quantities</span></div>
        <div className="wt-row">{level('over_100', 'More than 100% complete')}<span>if cost code more than 100% complete</span></div>
        <div className="wt-row">{level('no_notes', 'No notes')}<span>if cost code has no notes</span></div>
        <div className="wt-row">{level('tags_none', 'None of the selected tags')}<span>if none of the selected tags are used on a cost code note:</span><TagPick label="None of the selected" tags={tags.data} value={r.tags_none.tags} onChange={(v) => rule('tags_none', { tags: v })} /></div>
        <div className="wt-row">{level('tags_any', 'Any of the selected tags')}<span>if any of the selected tags is used on a cost code note:</span><TagPick label="Any of the selected" tags={tags.data} value={r.tags_any.tags} onChange={(v) => rule('tags_any', { tags: v })} /></div>
        <div className="wt-row">{level('emp_min_hours', 'Employee hours')}<span>if employee has less than</span>
          <input className="wt-hours" aria-label="Employee minimum hours" inputMode="decimal" value={r.emp_min_hours.hours ?? ''} onChange={(e) => rule('emp_min_hours', { hours: e.target.value })} /><span>hours recorded</span>
        </div>
        <div className="wt-row">{level('equip_min_hours', 'Equipment hours')}<span>if equipment has less than</span>
          <input className="wt-hours" aria-label="Equipment minimum hours" inputMode="decimal" value={r.equip_min_hours.hours ?? ''} onChange={(e) => rule('equip_min_hours', { hours: e.target.value })} /><span>hours recorded</span>
        </div>
      </div>

      <h3 className="pref-rule">Allen Warnings</h3>
      <table className="data wt-allen" aria-label="Allen Warnings">
        <thead><tr><th>Warning</th><th>What happens</th></tr></thead>
        <tbody>{ALLEN_WARNINGS(st.s).map(([k, v]) => <tr key={k}><td><b>{k}</b></td><td>{v}</td></tr>)}</tbody>
      </table>

      <div className="pref-foot">
        <ErrorNote error={st.err || st.error || jobs.error} />
        {msg && <span className={msg === 'Saved.' ? 'ok' : 'small warn-text'}>{msg}</span>}
        <button type="button" className="btn hj-btn primary" disabled={!dirty} onClick={save}><Icon name="check" size={13} /> Save</button>
      </div>
      {jobsOpen && (
        <JobsModal
          title={`Jobs using ${t.name}`} withDate={false}
          assigned={assigned}
          onAssign={(nums) => writeJobs(nums, t.id)}
          onRemove={(a) => writeJobs([a.job_number], '')}
          onClose={() => setJobsOpen(false)}
        />
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Setup Defaults (I7). New employees added here get default_pay_class_id; jobs without a
// rate set show the default sets (Job List / Job detail). List Sync is not changed.
// ---------------------------------------------------------------------------
export const DEFAULT_KEYS = ['default_pay_class_id', 'default_labor_rate_set', 'default_equipment_rate_set', 'currency_symbol'];
export const CURRENCIES = ['$'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function SetupDefaults() {
  const st = useSettings();
  const refs = useLoad(async () => {
    const soft = async (q) => { const r = await q; return r.error ? [] : r.data || []; };
    const [classes, sets, rates] = await Promise.all([
      soft(db.from('pay_class').select('*').order('code')),
      soft(db.from('rate_set').select('*').order('name')),
      soft(db.from('rate_set_rate').select('rate_set_id,kind').limit(20000)),
    ]);
    return { classes, sets, rates };
  }, []);
  const [draft, setDraft] = useState(null);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    if (!st.s) return;
    setDraft({
      default_pay_class_id: st.s.default_pay_class_id ?? '',
      default_labor_rate_set: st.s.default_labor_rate_set ?? '',
      default_equipment_rate_set: st.s.default_equipment_rate_set ?? '',
      currency_symbol: st.s.currency_symbol || '$',
    });
  }, [st.s]);
  if (!st.s || !draft) return <section className="panel"><ErrorNote error={st.error} /></section>;
  const s = st.s;
  const { classes = [], sets = [], rates = [] } = refs.data || {};
  const labor = sets.filter((x) => isLaborSet(rates, x.id));
  const equip = sets.filter((x) => isEquipmentSet(rates, x.id));
  const label = (a, b) => (b ? `${a}: ${b}` : a);
  const set = (k, v) => { setMsg(''); setDraft((d) => ({ ...d, [k]: v })); };
  async function save() {
    const ok = await st.putMany(draft);
    setMsg(ok ? '' : 'Could not save.');
  }
  const info = [
    ['Pay week starts on', DAYS[Number(s.pay_week_start ?? 1)]],
    ['New setup rows', 'Active'],
    ['Rows from the Viewpoint list sync', 'Marked viewpoint; Viewpoint owns their fields (List Sync)'],
    ['Time card list', 'Last 45 days for My Cards, last 14 days for All Cards'],
    ['Reports', 'Rejected time cards left out unless a report asks for them'],
  ];
  return (
    <section className="panel pref-card sd">
      <p>When new employees or jobs are added, set these default values:</p>
      <ErrorNote error={refs.error} />
      <div className="sd-form">
        <label>Pay Class:
          <select aria-label="Pay Class" value={draft.default_pay_class_id} onChange={(e) => set('default_pay_class_id', e.target.value)}>
            <option value="">(none)</option>
            {classes.filter((c) => c.active !== false || c.id === draft.default_pay_class_id).map((c) => <option key={c.id} value={c.id}>{label(c.code, c.description)}</option>)}
          </select>
        </label>
        <label>Labor Rate Set:
          <select aria-label="Labor Rate Set" value={draft.default_labor_rate_set} onChange={(e) => set('default_labor_rate_set', e.target.value)}>
            <option value="">Global</option>
            {labor.map((x) => <option key={x.id} value={x.id}>{label(x.name, x.description)}</option>)}
          </select>
        </label>
        <label>Equipment Rate Set:
          <select aria-label="Equipment Rate Set" value={draft.default_equipment_rate_set} onChange={(e) => set('default_equipment_rate_set', e.target.value)}>
            <option value="">Global</option>
            {equip.map((x) => <option key={x.id} value={x.id}>{label(x.name, x.description)}</option>)}
          </select>
        </label>
        <label className="sd-gap">Currency Symbol:
          <select aria-label="Currency Symbol" className="sd-small" value={draft.currency_symbol} onChange={(e) => set('currency_symbol', e.target.value)}>
            {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
      </div>
      <div className="pref-foot">
        <ErrorNote error={st.err || st.error} />
        {msg ? <span className="small warn-text">{msg}</span> : st.ok && <span className="ok">{st.ok}</span>}
        <button type="button" className="btn hj-btn primary" onClick={save}><Icon name="check" size={13} /> Save</button>
      </div>
      <h3 className="pref-rule">Allen defaults</h3>
      <table className="data" aria-label="Allen defaults">
        <thead><tr><th>Setting</th><th>Default</th></tr></thead>
        <tbody>{info.map(([k, v]) => <tr key={k}><td><b>{k}</b></td><td>{v}</td></tr>)}</tbody>
      </table>
    </section>
  );
}
