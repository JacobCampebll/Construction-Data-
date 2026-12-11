import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { db, must, friendly } from '../../lib/supabase.js';
import { fetchAllPages } from '../../lib/jobsData.js';
import { useLoad, ErrorNote, Modal } from '../../components/ui.jsx';
import { toCsv, download } from '../../lib/csv.js';
import DataGrid from '../../components/hj/DataGrid.jsx';
import DetailHeader from '../../components/hj/DetailHeader.jsx';
import GroupBars from '../../components/hj/GroupBars.jsx';
import RateSaveBar from '../../components/hj/RateSaveBar.jsx';
import { AddButton } from '../../components/hj/Buttons.jsx';
import Icon from '../../components/hj/Icon.jsx';
import { Spinner } from '../../components/hj/Feedback.jsx';
import { RATE_TABLES, TableAdmin, useSettings } from '../Admin.jsx';
import { FolderTabs, JobsModal, useCsvPick, today } from './RateSetParts.jsx';
import { setDetailPath } from './RateSetList.jsx';
import {
  GLOBAL_LABOR, BASE_DATE, SHIFT_NOTE, SHIFT4_TIP, globalCode, laborJobCounts, rateVersions, ratesAsOf, datedRateRows,
  copyRateRows, copyName, parseLaborRateCsv, numOrNull, fmtRate, belowBase,
} from './rateSetData.js';

export const LABOR_TABS = [
  ['pay-classes', 'Pay Classes', 'sitemap'],
  ['cost-adjustments', 'Cost Adjustments', 'plus'],
  ['minimum', 'Minimum Base Rates', 'dollar'],
  ['accounting', 'Accounting Values', 'columns'],
];
const soft = (p) => p.then((r) => (r.error ? [] : r.data || []), () => []);

/*
 * Labor rate set detail (D3, HeavyJob 31): /setup/employee-rates/set/:code. A named rate set
 * (rate_set + rate_set_rate kind pay_class) or the global set (pay_class_rate, Rate only).
 * Saving inserts rows dated "Apply rate changes starting from"; older rows are never changed.
 */
export default function LaborRateSetDetail({ code }) {
  const nav = useNavigate();
  const st = useSettings();
  const [version, setVersion] = useState('current');
  const [tab, setTab] = useState('pay-classes');
  const [edits, setEdits] = useState({});
  const [added, setAdded] = useState([]);
  const [date, setDate] = useState('');
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [saving, setSaving] = useState(false);
  const [jobsOpen, setJobsOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const data = useLoad(async () => {
    const [sets, pcs, base, jobs, rsj] = await Promise.all([
      db.from('rate_set').select('*').order('name').then(must),
      db.from('pay_class').select('id,code,description,accounting_code,active').order('code').then(must),
      soft(db.from('pay_class_rate').select('*').order('effective_from').limit(20000)),
      fetchAllPages(() => db.from('v_jobs').select('job_number,job_name,on_monday_report').order('job_number')).catch(() => []),
      soft(db.from('rate_set_job').select('*').limit(20000)),
    ]);
    const set = sets.find((s) => s.name === code) || null;
    const rates = set ? must(await db.from('rate_set_rate').select('*').eq('rate_set_id', set.id).eq('kind', 'pay_class').order('effective_from')) : [];
    return { sets, set, pcs, base, jobs, rsj, rates: rates || [] };
  }, [code]);

  const d = data.data;
  const set = d?.set || null;
  const isGlobal = Boolean(d) && !set && (code === GLOBAL_LABOR || code === globalCode(st.s?.default_labor_rate_set, d.sets, GLOBAL_LABOR));
  const history = isGlobal ? d?.base || [] : d?.rates || [];
  const versions = rateVersions(history);
  const current = useMemo(() => ratesAsOf(history, (r) => r.pay_class_id, version), [history, version]);
  const baseNow = useMemo(() => ratesAsOf(d?.base || [], (r) => r.pay_class_id), [d]);
  const rateOf = (r) => (r ? (isGlobal ? r.hourly_rate : r.rate) : null);
  const readOnly = version !== 'current';
  const pcs = d?.pcs || [];
  const rows = pcs.filter((p) => (isGlobal ? p.active !== false || current[p.id] : current[p.id] || added.includes(p.id) || edits[p.id]));
  const counts = laborJobCounts(d?.jobs || [], d?.rsj || []);
  const dirty = Object.keys(edits).length > 0;

  const val = (id, f) => {
    const e = edits[id];
    if (e && f in e) return e[f] ?? '';
    const r = current[id];
    if (!r) return '';
    return fmtRate(f === 'rate' ? rateOf(r) : r[f]);
  };
  const setVal = (id, f, v) => { setOk(''); setEdits((x) => ({ ...x, [id]: { ...(x[id] || {}), [f]: v } })); };
  const cell = (f, label) => (p) => (readOnly ? fmtRate(val(p.id, f)) : (
    <input type="number" min="0" step="0.01" className="hj-rate-input" aria-label={`${label} for ${p.code}`} value={val(p.id, f)} onChange={(e) => setVal(p.id, f, e.target.value)} />
  ));
  const columns = [
    { key: 'code', label: 'Pay Class' },
    { key: 'description', label: 'Description' },
    { key: 'rate', label: 'Rate', num: true, filterable: false, get: (p) => numOrNull(val(p.id, 'rate')), render: cell('rate', 'Rate') },
    ...(isGlobal ? [] : [
      { key: 'ot_rate', label: 'OT Rate', num: true, filterable: false, get: (p) => numOrNull(val(p.id, 'ot_rate')), render: cell('ot_rate', 'OT Rate') },
      { key: 'fringe', label: 'Fringe', num: true, filterable: false, get: (p) => numOrNull(val(p.id, 'fringe')), render: cell('fringe', 'Fringe') },
    ]),
  ];

  function cancel() { setEdits({}); setAdded([]); setDate(''); setErr(''); setOk(''); }

  // Full values for each edited pay class (unchanged fields keep the current version's values).
  function merged() {
    const out = {};
    for (const [id, e] of Object.entries(edits)) {
      const r = current[id] || {};
      out[id] = {
        rate: 'rate' in e ? e.rate : rateOf(r),
        ot_rate: 'ot_rate' in e ? e.ot_rate : r.ot_rate,
        fringe: 'fringe' in e ? e.fringe : r.fringe,
      };
    }
    return out;
  }

  async function save() {
    setSaving(true); setErr(''); setOk('');
    const m = merged();
    const ids = Object.keys(m).filter((id) => numOrNull(m[id].rate) != null);
    let error;
    if (isGlobal) {
      const out = ids.map((id) => ({ pay_class_id: id, effective_from: date, hourly_rate: numOrNull(m[id].rate), source: 'manual' }));
      ({ error } = await db.from('pay_class_rate').upsert(out, { onConflict: 'pay_class_id,effective_from' }));
    } else {
      const out = datedRateRows({ setId: set.id, kind: 'pay_class', edits: Object.fromEntries(ids.map((id) => [id, m[id]])), date });
      // A second save on the same start date replaces that date's rows only.
      ({ error } = await db.from('rate_set_rate').delete().eq('rate_set_id', set.id).eq('kind', 'pay_class').eq('effective_from', date).in('pay_class_id', ids));
      if (!error) ({ error } = await db.from('rate_set_rate').insert(out));
    }
    setSaving(false);
    if (error) { setErr(friendly(error)); return; }
    setEdits({}); setAdded([]); setOk(`Saved. New rates start ${date}.`);
    data.reload();
  }

  async function copy() {
    setErr(''); setOk('');
    const name = copyName(code, (d?.sets || []).map((s) => s.name));
    const { data: made, error } = await db.from('rate_set').insert({ name, description: set?.description || (isGlobal ? 'Copy of the global rates' : null), active: true }).select('id,name').single();
    if (error) { setErr(friendly(error)); return; }
    const src = isGlobal
      ? Object.fromEntries(Object.entries(current).map(([k, r]) => [k, { kind: 'pay_class', pay_class_id: r.pay_class_id, effective_from: r.effective_from, rate: r.hourly_rate }]))
      : current;
    const rowsOut = copyRateRows(src, made?.id);
    if (rowsOut.length) {
      const res = await db.from('rate_set_rate').insert(rowsOut);
      if (res.error) { setErr(friendly(res.error)); return; }
    }
    nav(setDetailPath('employee-rates', made?.name || name));
  }

  const csv = useCsvPick((text) => {
    const { edits: got, bad } = parseLaborRateCsv(text, pcs);
    const n = Object.keys(got).length;
    setEdits((x) => {
      const out = { ...x };
      for (const [id, e] of Object.entries(got)) out[id] = { ...(out[id] || {}), rate: e.rate, ...(isGlobal ? {} : { ot_rate: e.ot_rate, fringe: e.fringe }) };
      return out;
    });
    setOk(`${n} rate${n === 1 ? '' : 's'} read from the file${bad.length ? `; lines ${bad.join(', ')} skipped` : ''}. Pick a start date and Save.`);
  });

  function exportShifts() {
    const out = [];
    for (const shift of [1, 2, 3]) {
      for (const p of rows) out.push({ shift, code: p.code, description: p.description, rate: val(p.id, 'rate'), ot_rate: val(p.id, 'ot_rate'), fringe: val(p.id, 'fringe') });
    }
    download(`${code}_all_shifts.csv`, toCsv(out, [
      { label: 'Shift', key: 'shift' }, { label: 'Pay Class', key: 'code' }, { label: 'Description', key: 'description' },
      { label: 'Rate', key: 'rate' }, { label: 'OT Rate', key: 'ot_rate' }, { label: 'Fringe', key: 'fringe' },
    ]));
  }

  async function assignJobs(jobs, from) {
    const out = jobs.map((j) => ({ job_number: j, rate_set_id: set.id, effective_from: from || BASE_DATE }));
    const { error } = await db.from('rate_set_job').upsert(out, { onConflict: 'job_number,effective_from' });
    if (error) throw new Error(friendly(error));
    data.reload();
  }
  async function removeJob(a) {
    const { error } = await db.from('rate_set_job').delete().eq('job_number', a.job_number).eq('effective_from', a.effective_from);
    if (error) setErr(friendly(error)); else data.reload();
  }

  if (data.loading && !d) return <Spinner />;
  if (data.error) return <ErrorNote error={data.error} />;
  if (!set && !isGlobal) {
    return <p className="muted">No rate set named {code}. <Link to="/setup/employee-rates">Back to Rates</Link></p>;
  }

  const jobNames = Object.fromEntries((d.jobs || []).map((j) => [j.job_number, j.job_name]));
  const assigned = set ? d.rsj.filter((r) => r.rate_set_id === set.id).map((r) => ({ ...r, job_name: jobNames[r.job_number] })) : [];
  const shiftBars = [
    {
      key: 's1', label: 'Shift 1', children: (
        <DataGrid columns={columns} rows={rows} hideToolbar filterRow={false} initialSort={{ key: 'code', dir: 'asc' }} className="hj-setup-grid hj-rate-grid" emptyText="No pay class rates in this set yet" />
      ),
    },
    { key: 's2', label: 'Shift 2', children: <p className="small muted hj-shift-note">{SHIFT_NOTE}</p> },
    { key: 's3', label: 'Shift 3', children: <p className="small muted hj-shift-note">{SHIFT_NOTE}</p> },
  ];
  const unused = pcs.filter((p) => p.active !== false && !rows.includes(p));

  return (
    <section className="hj-rate-set-detail">
      <DetailHeader
        code={isGlobal ? code : set.name}
        title={isGlobal ? 'All jobs without a rate set' : set.description}
        active={isGlobal ? true : set.active !== false}
        jobsCount={isGlobal ? counts.global : counts.of(set.id)}
        onViewJobs={isGlobal ? undefined : () => setJobsOpen(true)}
        versions={versions} version={version} onVersion={(v) => { setVersion(v); setEdits({}); }}
      />
      <FolderTabs tabs={LABOR_TABS} tab={tab} onTab={setTab} label="Rate set sections" />
      <div className="hj-tab-body">
        {tab === 'pay-classes' && (
          <>
            <div className="hj-rs-tabhead">
              {!readOnly && <AddButton onClick={() => setPicking(true)}>Add Pay Class</AddButton>}
              <span className="grow" />
              <button type="button" className="btn hj-btn outline" onClick={exportShifts}><Icon name="excel" size={13} />Export All Shifts</button>
            </div>
            <GroupBars groups={shiftBars} initialOpen={['s1']} />
            <div className="hj-group-bars-add hj-shift-add">
              <button type="button" className="hj-link-btn plain" disabled title={SHIFT4_TIP} aria-label="Add Shift 4"><Icon name="plus" size={12} />Add Shift 4</button>
            </div>
            {isGlobal && (
              <GroupBars groups={[{
                key: 'overrides', label: 'Employee overrides (Allen)', children: (
                  <div className="stack">
                    <p className="small">{RATE_TABLES.employee_rate.help}</p>
                    <TableAdmin name="employee_rate" cfg={RATE_TABLES.employee_rate} variant="datatables" />
                  </div>
                ),
              }]} />
            )}
          </>
        )}
        {tab === 'cost-adjustments' && <SetCostAdjustments />}
        {tab === 'minimum' && <MinimumBase rows={rows} baseNow={baseNow} val={val} />}
        {tab === 'accounting' && (
          <DataGrid
            columns={[{ key: 'code', label: 'Pay Class' }, { key: 'description', label: 'Description' }, { key: 'accounting_code', label: 'Accounting Code' }]}
            rows={rows} hideToolbar filterRow={false} className="hj-setup-grid" initialSort={{ key: 'code', dir: 'asc' }}
          />
        )}
      </div>
      <ErrorNote error={err} />
      {ok && <p className="ok">{ok}</p>}
      {!readOnly && tab === 'pay-classes' && (
        <RateSaveBar
          dirty={dirty} date={date} onDate={setDate} saving={saving}
          onSave={save} onCancel={cancel} onCopy={copy} onImport={csv.pick}
        />
      )}
      {csv.input}
      {jobsOpen && (
        <JobsModal
          title={`Jobs on ${set.name}`} assigned={assigned}
          onAssign={assignJobs} onRemove={removeJob} onClose={() => setJobsOpen(false)}
        />
      )}
      {picking && (
        <Modal title="Add Pay Class" onClose={() => setPicking(false)}>
          <div className="stack">
            {!unused.length ? <p className="muted">Every pay class is already in this set.</p> : (
              <label>Pay class
                <select aria-label="Pay class to add" defaultValue="" onChange={(e) => { if (e.target.value) { setAdded((a) => [...a, e.target.value]); setPicking(false); } }}>
                  <option value="">Pick…</option>
                  {unused.map((p) => <option key={p.id} value={p.id}>{p.code} {p.description}</option>)}
                </select>
              </label>
            )}
            <div className="actions"><button type="button" className="btn" onClick={() => setPicking(false)}>Close</button></div>
          </div>
        </Modal>
      )}
    </section>
  );
}

// Cost Adjustments tab: the global cost adjustments, which apply to every rate set.
function SetCostAdjustments() {
  const data = useLoad(async () => must(await db.from('cost_adjustment').select('*').order('sort')), []);
  return (
    <div className="stack">
      <p className="small muted">These cost adjustments apply to every rate set. Change them in Setup › Employees › Cost Adjustments.</p>
      <ErrorNote error={data.error} />
      <DataGrid
        columns={[
          { key: 'name', label: 'Code' },
          { key: 'type', label: 'Type', get: (r) => (r.method === 'percent' ? 'Percent' : 'Dollar') },
          { key: 'amount', label: 'Amount', num: true, get: (r) => (r.method === 'percent' ? `${Number(r.amount)} %` : `$${Number(r.amount).toFixed(2)}`) },
          { key: 'applies_to', label: 'Applies to', get: (r) => (r.applies_to === 'equipment' ? 'Equipment' : 'Labor') },
        ]}
        rows={(data.data || []).filter((r) => r.active !== false)} loading={data.loading} hideToolbar filterRow={false} className="hj-setup-grid"
      />
    </div>
  );
}

// Minimum Base Rates tab (FB-MINBASE): the set's rate next to the global base wage; red when below.
function MinimumBase({ rows, baseNow, val }) {
  return (
    <div className="stack">
      <p className="small muted">Base wage is the global pay class wage. Per-set minimum base rates are not stored yet.</p>
      <DataGrid
        columns={[
          { key: 'code', label: 'Pay Class' },
          { key: 'base', label: 'Base wage', num: true, get: (p) => numOrNull(baseNow[p.id]?.hourly_rate), render: (p) => fmtRate(baseNow[p.id]?.hourly_rate) },
          {
            key: 'set', label: "This set's rate", num: true, get: (p) => numOrNull(val(p.id, 'rate')),
            render: (p) => {
              const low = belowBase(val(p.id, 'rate'), baseNow[p.id]?.hourly_rate);
              return <span className={low ? 'hj-below-base' : ''}>{fmtRate(val(p.id, 'rate'))}{low && <span className="hj-below-mark" title="Below the base wage"> ▼ below base</span>}</span>;
            },
          },
        ]}
        rows={rows} hideToolbar filterRow={false} className="hj-setup-grid" initialSort={{ key: 'code', dir: 'asc' }}
      />
    </div>
  );
}

