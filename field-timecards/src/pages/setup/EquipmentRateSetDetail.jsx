import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { db, must, friendly } from '../../lib/supabase.js';
import { fetchAllPages } from '../../lib/jobsData.js';
import { useLoad, ErrorNote } from '../../components/ui.jsx';
import DataGrid from '../../components/hj/DataGrid.jsx';
import DetailHeader from '../../components/hj/DetailHeader.jsx';
import RateSaveBar from '../../components/hj/RateSaveBar.jsx';
import { Spinner } from '../../components/hj/Feedback.jsx';
import { useSettings } from '../Admin.jsx';
import { getSetupValue, putSetupValue, LOCAL_NOTE } from '../../lib/setupStore.js';
import { JOB_SETUP_KEY, loadJobSetups, saveJobSetups, jobSetupMap } from './jobData.js';
import { useSession } from '../../lib/session.jsx';
import { JobsModal, useCsvPick } from './RateSetParts.jsx';
import { setDetailPath } from './RateSetList.jsx';
import {
  GLOBAL_EQUIP, globalCode, equipmentJobCounts, rateVersions, ratesAsOf, datedRateRows, copyRateRows, copyName,
  parseEquipmentRateCsv, splitTotal, numOrNull, fmtRate,
} from './rateSetData.js';

// Old home of Ownership / Operating (one JSON blob). Named sets now store them in
// rate_set_rate.ownership_rate / operating_rate; the blob is only read as a fallback for named
// sets, and still holds the global EQUIP split (equipment_rate has no such columns).
export const SPLIT_KEY = 'equipment_rate_split';
const soft = (p) => p.then((r) => (r.error ? [] : r.data || []), () => []);

/*
 * Equipment rate set detail (E3, HeavyJob 32): /setup/equipment-rates/set/:code. One row per
 * active unit (and any unit with a rate). Total Rate is the stored rate (equipment_rate for the
 * global set, rate_set_rate for a named set). Ownership (Rate 2) / Operating (Rate 3) are
 * rate_set_rate.ownership_rate / operating_rate on a named set and add up to Total when both are
 * given. The global set has no dated history: Current only, saved in place.
 */
export default function EquipmentRateSetDetail({ code }) {
  const nav = useNavigate();
  const st = useSettings();
  const [version, setVersion] = useState('current');
  const [edits, setEdits] = useState({});
  const [date, setDate] = useState('');
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [saving, setSaving] = useState(false);
  const [jobsOpen, setJobsOpen] = useState(false);
  const { profile } = useSession() || {};
  const data = useLoad(async () => {
    const [sets, eq, base, jobs, setups] = await Promise.all([
      db.from('rate_set').select('*').order('name').then(must),
      db.from('equipment').select('id,equipment_no,description,category,active').order('equipment_no').limit(10000).then(must),
      soft(db.from('equipment_rate').select('*').limit(20000)),
      fetchAllPages(() => db.from('v_jobs').select('job_number,job_name,on_monday_report').order('job_number')).catch(() => []),
      loadJobSetups(),
    ]);
    const set = sets.find((s) => s.name === code) || null;
    const rates = set ? must(await db.from('rate_set_rate').select('*').eq('rate_set_id', set.id).eq('kind', 'equipment').order('effective_from')) : [];
    // Equipment sets have one rate per unit for every shift (shift 1 rows).
    return { sets, set, eq, base, jobs, setups, rates: (rates || []).filter((r) => (Number(r.shift) || 1) === 1) };
  }, [code]);

  const d = data.data;
  const set = d?.set || null;
  const settings = st.s || {};
  const isGlobal = Boolean(d) && !set && (code === GLOBAL_EQUIP || code === globalCode(settings.default_equipment_rate_set, d.sets, GLOBAL_EQUIP));
  const history = isGlobal ? [] : d?.rates || [];
  const versions = isGlobal ? [['current', 'Current']] : rateVersions(history);
  const current = useMemo(() => (isGlobal
    ? ratesAsOf(d?.base || [], (r) => r.equipment_id, 'current', 'created_at')
    : ratesAsOf(history, (r) => r.equipment_id, version)), [d, isGlobal, history, version]);
  const splitAll = getSetupValue(settings, SPLIT_KEY, {}) || {};
  const split = splitAll[code] || {};
  const readOnly = version !== 'current';
  const rateOf = (r) => (r ? (isGlobal ? r.hourly_rate : r.rate) : null);
  const units = (d?.eq || []).filter((q) => q.active !== false || current[q.id]);
  const dirty = Object.keys(edits).length > 0;
  // job_setup rows; the old setting only fills jobs with no row yet.
  const setups = { ...jobSetupMap([], settings[JOB_SETUP_KEY]), ...(d?.setups || {}) };

  const val = (q, f) => {
    const e = edits[q.id];
    if (e && f in e) return e[f] ?? '';
    if (f === 'rate') return fmtRate(rateOf(current[q.id]));
    const r = current[q.id];
    const col = f === 'own' ? 'ownership_rate' : 'operating_rate';
    if (!isGlobal && r && r[col] != null) return fmtRate(r[col]);
    const s = split[q.equipment_no] || {};
    return fmtRate(s[f]);
  };
  function setVal(q, f, v) {
    setOk('');
    setEdits((x) => {
      const e = { own: val(q, 'own'), op: val(q, 'op'), rate: val(q, 'rate'), ...(x[q.id] || {}), [f]: v };
      if (f !== 'rate') {
        const t = splitTotal(e);
        if (numOrNull(e.own) != null && numOrNull(e.op) != null) e.rate = fmtRate(t);
      }
      return { ...x, [q.id]: e };
    });
  }
  const cell = (f, label) => (q) => (readOnly ? val(q, f) : (
    <input type="number" min="0" step="0.01" className="hj-rate-input" aria-label={`${label} for ${q.equipment_no}`} value={val(q, f)} onChange={(e) => setVal(q, f, e.target.value)} />
  ));
  const columns = [
    { key: 'equipment_no', label: 'Code' },
    { key: 'description', label: 'Description' },
    { key: 'status', label: 'Status', get: (q) => (q.active !== false ? 'Active' : 'Inactive'), filterSelect: true },
    { key: 'category', label: 'Equipment Type', filterSelect: true },
    { key: 'own', label: 'Ownership Rate /hr', num: true, filterable: false, get: (q) => numOrNull(val(q, 'own')), render: cell('own', 'Ownership Rate') },
    { key: 'op', label: 'Operating Rate /hr', num: true, filterable: false, get: (q) => numOrNull(val(q, 'op')), render: cell('op', 'Operating Rate') },
    { key: 'rate', label: 'Total Rate /hr', num: true, filterable: false, get: (q) => numOrNull(val(q, 'rate')), render: cell('rate', 'Total Rate') },
  ];

  function cancel() { setEdits({}); setDate(''); setErr(''); setOk(''); }

  async function save() {
    setSaving(true); setErr(''); setOk('');
    const byId = Object.fromEntries(units.map((q) => [q.id, q]));
    const ids = Object.keys(edits).filter((id) => numOrNull(edits[id].rate) != null);
    let error;
    if (isGlobal) {
      const out = ids.map((id) => ({ equipment_id: id, hourly_rate: numOrNull(edits[id].rate), source: 'manual' }));
      if (out.length) ({ error } = await db.from('equipment_rate').upsert(out, { onConflict: 'equipment_id' }));
    } else if (ids.length) {
      // Ownership / Operating go on the same dated row (rate_set_rate.ownership_rate / operating_rate).
      const out = datedRateRows({
        setId: set.id, kind: 'equipment', date,
        edits: Object.fromEntries(ids.map((id) => [id, { rate: edits[id].rate, own: 'own' in edits[id] ? edits[id].own : val(byId[id] || { id }, 'own'), op: 'op' in edits[id] ? edits[id].op : val(byId[id] || { id }, 'op') }])),
      });
      ({ error } = await db.from('rate_set_rate').delete().eq('rate_set_id', set.id).eq('kind', 'equipment').eq('effective_from', date).eq('shift', 1).in('equipment_id', ids));
      if (!error) ({ error } = await db.from('rate_set_rate').insert(out));
    }
    if (error) { setSaving(false); setErr(friendly(error)); return; }
    // The global set's Ownership / Operating: equipment_rate has no columns for them, so they stay
    // in setting equipment_rate_split (EQUIP only).
    const nextSplit = { ...split };
    let splitChanged = false;
    for (const [id, e] of Object.entries(isGlobal ? edits : {})) {
      const q = byId[id];
      if (!q || !('own' in e || 'op' in e)) continue;
      nextSplit[q.equipment_no] = { own: numOrNull(e.own), op: numOrNull(e.op) };
      splitChanged = true;
    }
    let local = false;
    if (splitChanged) ({ local } = await putSetupValue(st.putMany, SPLIT_KEY, { ...splitAll, [code]: nextSplit }));
    setSaving(false);
    setEdits({});
    setOk(local ? `Saved. Ownership and operating rates: ${LOCAL_NOTE}.` : 'Saved.');
    data.reload();
  }

  async function copy() {
    setErr('');
    const name = copyName(code, (d?.sets || []).map((s) => s.name));
    const { data: made, error } = await db.from('rate_set').insert({ name, description: set?.description || (isGlobal ? 'Copy of the global equipment rates' : null), active: true }).select('id,name').single();
    if (error) { setErr(friendly(error)); return; }
    const src = isGlobal
      ? Object.fromEntries(Object.entries(current).map(([k, r]) => {
        const q = (d?.eq || []).find((x) => x.id === r.equipment_id);
        const sp = (q && split[q.equipment_no]) || {};
        return [k, { kind: 'equipment', equipment_id: r.equipment_id, rate: r.hourly_rate, ownership_rate: numOrNull(sp.own), operating_rate: numOrNull(sp.op) }];
      }))
      : current;
    const rowsOut = copyRateRows(src, made?.id);
    if (rowsOut.length) {
      const res = await db.from('rate_set_rate').insert(rowsOut);
      if (res.error) { setErr(friendly(res.error)); return; }
    }
    nav(setDetailPath('equipment-rates', made?.name || name));
  }

  const csv = useCsvPick((text) => {
    const { edits: got, bad } = parseEquipmentRateCsv(text, d?.eq || []);
    setEdits((x) => {
      const out = { ...x };
      for (const [id, e] of Object.entries(got)) out[id] = { ...(out[id] || {}), rate: fmtRate(e.rate), ...(e.own != null ? { own: fmtRate(e.own) } : {}), ...(e.op != null ? { op: fmtRate(e.op) } : {}) };
      return out;
    });
    const n = Object.keys(got).length;
    setOk(`${n} rate${n === 1 ? '' : 's'} read from the file${bad.length ? `; lines ${bad.join(', ')} skipped` : ''}.${isGlobal ? '' : ' Pick a start date and Save.'}`);
  });

  // Jobs: field.job_setup.equipment_rate_set, one row per job (FB-JOBSET).
  async function setJobs(jobs, value) {
    await saveJobSetups(jobs, { equipment_rate_set: value }, { current: setups, email: profile?.email });
    data.reload();
  }

  if (data.loading && !d) return <Spinner />;
  if (data.error) return <ErrorNote error={data.error} />;
  if (!set && !isGlobal) return <p className="muted">No rate set named {code}. <Link to="/setup/equipment-rates">Back to Rates</Link></p>;

  const counts = equipmentJobCounts(d.jobs, setups, d.sets);
  const jobNames = Object.fromEntries((d.jobs || []).map((j) => [j.job_number, j.job_name]));
  return (
    <section className="hj-rate-set-detail">
      <DetailHeader
        code={isGlobal ? code : set.name}
        title={isGlobal ? 'All equipment' : set.description}
        active={isGlobal ? true : set.active !== false}
        jobsCount={isGlobal ? counts.global : counts.of(set.id)}
        onViewJobs={isGlobal ? undefined : () => setJobsOpen(true)}
        versions={versions} version={version} onVersion={(v) => { setVersion(v); setEdits({}); }}
      />
      <DataGrid
        columns={columns} rows={units} loading={data.loading}
        toolStyle="grid" clearFilters={false} columnChooser={false} filterPlaceholder="Filter..."
        exportName={`equipment_rates_${code}`}
        initialSort={{ key: 'equipment_no', dir: 'asc' }}
        paging={{ pageSize: 50, sizes: [25, 50, 100, 500] }}
        className="hj-setup-grid hj-rate-grid"
      />
      <ErrorNote error={err} />
      {ok && <p className="ok">{ok}</p>}
      {!readOnly && (
        <RateSaveBar
          dirty={dirty} date={date} onDate={isGlobal ? undefined : setDate} needDate={!isGlobal} saving={saving}
          onSave={save} onCancel={cancel} onCopy={copy} onImport={csv.pick} importLabel="Import Rates"
          note={isGlobal ? <span className="small muted">Global equipment rates have no start date; Save changes them now.</span> : null}
        />
      )}
      {csv.input}
      {jobsOpen && (
        <JobsModal
          title={`Jobs on ${set.name}`} withDate={false}
          assigned={counts.jobsOf(set.id).map((j) => ({ job_number: j, job_name: jobNames[j] }))}
          onAssign={(jobs) => setJobs(jobs, set.id)}
          onRemove={(a) => setJobs([a.job_number], '').catch((e) => setErr(String(e.message || e)))}
          onClose={() => setJobsOpen(false)}
        />
      )}
    </section>
  );
}
