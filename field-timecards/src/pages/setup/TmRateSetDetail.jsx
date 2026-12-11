import { useState } from 'react';
import { Link } from 'react-router-dom';
import { db, must, friendly } from '../../lib/supabase.js';
import { useLoad, ErrorNote } from '../../components/ui.jsx';
import { useSession } from '../../lib/session.jsx';
import DataGrid from '../../components/hj/DataGrid.jsx';
import DetailHeader from '../../components/hj/DetailHeader.jsx';
import RateSaveBar from '../../components/hj/RateSaveBar.jsx';
import { Spinner } from '../../components/hj/Feedback.jsx';
import { RATE_TABLES, useSettings } from '../Admin.jsx';
import { FolderTabs } from './RateSetParts.jsx';
import { tmJobCounts, numOrNull, fmtRate } from './rateSetData.js';
import { loadJobSetups, jobSetupMap, JOB_SETUP_KEY } from './jobData.js';

export const TM_LABOR_TABS = [['pay-classes', 'Pay Classes', 'sitemap'], ['employees', 'Employees (Allen)', 'users'], ['markups', 'Markups', 'plus']];
export const TM_EQUIP_TABS = [['equipment', 'Equipment', 'equipment'], ['markups', 'Markups', 'plus']];
const MARKUPS = ['labor_markup_pct', 'equipment_markup_pct', 'material_markup_pct', 'sub_markup_pct'];
const soft = (p) => p.then((r) => (r.error ? [] : r.data || []), () => []);

/*
 * T&M rate set detail (D7): /setup/employee-tm-rates/set/:name and /setup/equipment-tm-rates/set/:name.
 * A T&M rate sheet with its pay class (or equipment) billing rates, the Allen per-employee rates
 * (office may change those, as on /tm-rates) and its markups. T&M rates are not dated: Save upserts.
 */
export default function TmRateSetDetail({ code, kind = 'labor' }) {
  const { isAdmin, isOffice } = useSession();
  const st = useSettings();
  const tabs = kind === 'equipment' ? TM_EQUIP_TABS : TM_LABOR_TABS;
  const [tab, setTab] = useState(tabs[0][0]);
  const [edits, setEdits] = useState({});
  const [marks, setMarks] = useState(null);
  const [addEmp, setAddEmp] = useState([]);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [saving, setSaving] = useState(false);
  const data = useLoad(async () => {
    const sheets = must(await db.from('tm_rate_sheet').select('*').order('name'));
    const sheet = sheets.find((s) => s.name === code) || null;
    if (!sheet) return { sheets, sheet };
    const [pcs, eq, emps, labor, equip, people, cos, setups] = await Promise.all([
      kind === 'labor' ? db.from('pay_class').select('id,code,description,active').order('code').then(must) : [],
      kind === 'equipment' ? db.from('equipment').select('id,equipment_no,description,category,active').order('equipment_no').limit(10000).then(must) : [],
      kind === 'labor' ? soft(db.from('employee').select('id,employee_no,first_name,last_name,active').order('last_name').limit(10000)) : [],
      kind === 'labor' ? soft(db.from('tm_labor_rate').select('*').eq('sheet_id', sheet.id)) : [],
      kind === 'equipment' ? soft(db.from('tm_equipment_rate').select('*').eq('sheet_id', sheet.id)) : [],
      kind === 'labor' ? soft(db.from('tm_employee_rate').select('*').eq('sheet_id', sheet.id)) : [],
      soft(db.from('change_order').select('job_number,tm_sheet_id').limit(20000)),
      loadJobSetups(),
    ]);
    return { sheets, sheet, pcs, eq, emps, labor, equip, people, cos, setups };
  }, [code, kind]);

  const d = data.data;
  const sheet = d?.sheet;
  // Office keeps per-employee T&M rates (officeEdit); everything else is admin-only.
  const canEdit = (t) => (t === 'employees' ? Boolean(isAdmin || (RATE_TABLES.tm_employee_rate.officeEdit && isOffice)) : Boolean(isAdmin));
  const editable = canEdit(tab);
  const key = (t, id) => `${t}:${id}`;
  const dirty = Object.keys(edits).length > 0 || (marks != null);

  if (data.loading && !d) return <Spinner />;
  if (data.error) return <ErrorNote error={data.error} />;
  if (!sheet) return <p className="muted">No T&M rate set named {code}. <Link to={kind === 'equipment' ? '/setup/equipment-tm-rates' : '/setup/employee-tm-rates'}>Back to T&M Rates</Link></p>;

  const byPc = Object.fromEntries((d.labor || []).map((r) => [r.pay_class_id, r]));
  const byEq = Object.fromEntries((d.equip || []).map((r) => [r.equipment_id, r]));
  const byEmp = Object.fromEntries((d.people || []).map((r) => [r.employee_id, r]));
  const val = (t, id, stored) => (key(t, id) in edits ? edits[key(t, id)] : fmtRate(stored));
  const input = (t, id, stored, label) => (editable ? (
    <input type="number" min="0" step="0.01" className="hj-rate-input" aria-label={label} value={val(t, id, stored)}
      onChange={(e) => { setOk(''); setEdits((x) => ({ ...x, [key(t, id)]: e.target.value })); }} />
  ) : val(t, id, stored));

  const empName = (e) => `${e.last_name || ''}, ${e.first_name || ''}`.replace(/^, |, $/g, '');
  const empRows = (d.emps || []).filter((e) => byEmp[e.id] || addEmp.includes(e.id));
  const draftMarks = marks || Object.fromEntries([...MARKUPS, 'is_default'].map((k) => [k, sheet[k] ?? (k === 'is_default' ? false : '')]));

  async function save() {
    setSaving(true); setErr(''); setOk('');
    const by = (t) => Object.entries(edits).filter(([k, v]) => k.startsWith(`${t}:`) && numOrNull(v) != null).map(([k, v]) => [k.slice(t.length + 1), numOrNull(v)]);
    const steps = [];
    const pc = by('pay-classes').map(([id, v]) => ({ sheet_id: sheet.id, pay_class_id: id, hourly_rate: v }));
    if (pc.length && canEdit('pay-classes')) steps.push(db.from('tm_labor_rate').upsert(pc, { onConflict: 'sheet_id,pay_class_id' }));
    const eq = by('equipment').map(([id, v]) => ({ sheet_id: sheet.id, equipment_id: id, hourly_rate: v }));
    if (eq.length && canEdit('equipment')) steps.push(db.from('tm_equipment_rate').upsert(eq, { onConflict: 'sheet_id,equipment_id' }));
    const em = by('employees').map(([id, v]) => ({ sheet_id: sheet.id, employee_id: id, hourly_rate: v }));
    if (em.length && canEdit('employees')) steps.push(db.from('tm_employee_rate').upsert(em, { onConflict: 'sheet_id,employee_id' }));
    if (marks && canEdit('markups')) {
      const out = Object.fromEntries(MARKUPS.map((k) => [k, numOrNull(marks[k])]));
      out.is_default = Boolean(marks.is_default);
      steps.push(db.from('tm_rate_sheet').update(out).eq('id', sheet.id));
    }
    const res = await Promise.all(steps);
    setSaving(false);
    const bad = res.find((r) => r?.error);
    if (bad) { setErr(friendly(bad.error)); return; }
    setEdits({}); setMarks(null); setAddEmp([]); setOk('Saved.');
    data.reload();
  }

  const grid = (columns, rows, sortKey) => (
    <DataGrid columns={columns} rows={rows} hideToolbar filterRow={false} className="hj-setup-grid hj-rate-grid" initialSort={{ key: sortKey, dir: 'asc' }}
      paging={{ pageSize: 50, sizes: [25, 50, 100, 500] }} />
  );
  const jobs = tmJobCounts({ ...jobSetupMap([], st.s?.[JOB_SETUP_KEY]), ...(d.setups || {}) }, d.cos, d.sheets, kind)(sheet.id);
  const unusedEmps = (d.emps || []).filter((e) => e.active !== false && !byEmp[e.id] && !addEmp.includes(e.id));

  return (
    <section className="hj-rate-set-detail">
      <DetailHeader code={sheet.name} title={sheet.note} active={sheet.active !== false} jobsCount={jobs} />
      <FolderTabs tabs={tabs} tab={tab} onTab={setTab} label="T&M rate set sections" />
      <div className="hj-tab-body">
        {!editable && <p className="small muted">View only. An admin changes these.</p>}
        {tab === 'pay-classes' && grid([
          { key: 'code', label: 'Pay Class' },
          { key: 'description', label: 'Description' },
          { key: 'rate', label: 'Rate per hour', num: true, get: (p) => numOrNull(val('pay-classes', p.id, byPc[p.id]?.hourly_rate)), render: (p) => input('pay-classes', p.id, byPc[p.id]?.hourly_rate, `T&M rate for ${p.code}`) },
        ], (d.pcs || []).filter((p) => p.active !== false || byPc[p.id]), 'code')}
        {tab === 'equipment' && grid([
          { key: 'equipment_no', label: 'Code' },
          { key: 'description', label: 'Description' },
          { key: 'category', label: 'Equipment Type' },
          { key: 'rate', label: 'Rate per hour', num: true, get: (q) => numOrNull(val('equipment', q.id, byEq[q.id]?.hourly_rate)), render: (q) => input('equipment', q.id, byEq[q.id]?.hourly_rate, `T&M rate for ${q.equipment_no}`) },
        ], (d.eq || []).filter((q) => q.active !== false || byEq[q.id]), 'equipment_no')}
        {tab === 'employees' && (
          <div className="stack">
            <p className="small">{RATE_TABLES.tm_employee_rate.help}</p>
            {editable && unusedEmps.length > 0 && (
              <label className="hj-inline-add">Add employee
                <select aria-label="Employee to add" value="" onChange={(e) => e.target.value && setAddEmp((a) => [...a, e.target.value])}>
                  <option value="">Pick…</option>
                  {unusedEmps.map((e) => <option key={e.id} value={e.id}>{empName(e)} #{e.employee_no}</option>)}
                </select>
              </label>
            )}
            {grid([
              { key: 'employee_no', label: 'Code' },
              { key: 'name', label: 'Full Name', get: empName },
              { key: 'rate', label: 'Rate per hour', num: true, get: (e) => numOrNull(val('employees', e.id, byEmp[e.id]?.hourly_rate)), render: (e) => input('employees', e.id, byEmp[e.id]?.hourly_rate, `T&M rate for ${e.employee_no}`) },
            ], empRows, 'employee_no')}
          </div>
        )}
        {tab === 'markups' && (
          <div className="hj-markups">
            {MARKUPS.map((k) => (
              <label key={k}>{RATE_TABLES.tm_rate_sheet.fields.find((f) => f.k === k).label}
                <input type="number" step="0.01" aria-label={RATE_TABLES.tm_rate_sheet.fields.find((f) => f.k === k).label} disabled={!editable}
                  value={draftMarks[k] ?? ''} onChange={(e) => { setOk(''); setMarks({ ...draftMarks, [k]: e.target.value }); }} />
              </label>
            ))}
            <label className="check"><input type="checkbox" disabled={!editable} checked={Boolean(draftMarks.is_default)} onChange={(e) => setMarks({ ...draftMarks, is_default: e.target.checked })} /> Default sheet</label>
          </div>
        )}
      </div>
      <ErrorNote error={err} />
      {ok && <p className="ok">{ok}</p>}
      {editable && <RateSaveBar dirty={dirty} needDate={false} saving={saving} onSave={save} onCancel={() => { setEdits({}); setMarks(null); setAddEmp([]); setErr(''); }} />}
    </section>
  );
}
