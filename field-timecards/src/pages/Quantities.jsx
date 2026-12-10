import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { phaseGroupsByCode } from '../lib/fieldOps.js';
import { db, must } from '../lib/supabase.js';
import { useSession } from '../lib/session.jsx';
import { today, addDays } from '../lib/dates.js';
import { useLoad, ErrorNote } from '../components/ui.jsx';
import DataGrid from '../components/hj/DataGrid.jsx';
import Icon from '../components/hj/Icon.jsx';
import { Spinner } from '../components/hj/Feedback.jsx';
import SelectJobModal, { loadAllJobs } from '../components/hj/SelectJobModal.jsx';
import { fetchAll, n2 } from './reports/kit.jsx';
import {
  quantitySeries, quantityDetails, quantityDayRows, activeCodes, dayRange, shiftRange, groupPhases, rememberJob, lastJob,
  rangeLabel, atLatest, SHOW_MODES, showMode, readCodeFilter, writeCodeFilter, resolveCodes, sameCodeFilter,
} from '../lib/quantities.js';
import { loadTargets, twoWeekTotals, targetSeries } from '../lib/productionTargets.js';
import { QuantityChart, TargetsChart, SeriesLegend, SeriesLinks, COLORS } from './quantities/Charts.jsx';
import DetailsTree from './quantities/DetailsTree.jsx';
import TargetsModal from './quantities/TargetsModal.jsx';
import CodeFilter from './quantities/CodeFilter.jsx';
import { tableColumns, loadHiddenColumns, saveHiddenColumns } from './quantities/columns.jsx';
import './quantities/quantities.css';

export { COLORS };
export const SHOW_OPTIONS = SHOW_MODES.map((m) => [m.key, m.label]);
const iso = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null);

export const GROUP_OPTIONS = [['none', 'No grouping'], ['prefix', 'Cost code prefix'], ['unit', 'Unit (category)'], ['tag', 'Transaction tag'], ['phase_group', 'Phase group (Setup)']];
export const PREFIX_OPTIONS = [['1', 'First 1 character'], ['2', 'First 2 characters'], ['3', 'First 3 characters'], ['4', 'First 4 characters'], ['segment', 'Up to the first . or -']];
const pct = (v) => (v == null ? '' : `${n2(v)}%`);
export const GROUP_COLUMNS = [
  { key: 'label', label: 'Group' },
  { key: 'count', label: 'Cost Codes', num: true },
  { key: 'codes', label: 'Codes', render: (r) => <span className="qt-group-codes">{r.codes.join(', ')}</span>, get: (r) => r.codes.join(' ') },
  { key: 'unit', label: 'Unit' },
  { key: 'budget_qty', label: 'Budgeted Quantity', num: true, render: (r) => n2(r.budget_qty) },
  { key: 'qty_to_date', label: 'To-Date Quantity', num: true, render: (r) => n2(r.qty_to_date) },
  { key: 'pct', label: '% Complete', num: true, render: (r) => pct(r.pct) },
  { key: 'budget_hours', label: 'Budgeted Hours', num: true, render: (r) => n2(r.budget_hours) },
  { key: 'hours_to_date', label: 'To-Date Hours', num: true, render: (r) => n2(r.hours_to_date) },
  { key: 'hours_pct', label: '% Hours Used', num: true, render: (r) => pct(r.hours_pct) },
];

// Phase group names per cost code on one job (Setup → Phase Groups).
async function loadPhaseGroups(jobNo, codes) {
  const [groups, pats] = await Promise.all([
    db.from('phase_group').select('id,name,job_number,sort').then(must),
    db.from('phase_group_code').select('group_id,code_pattern').then(must),
  ]);
  return phaseGroupsByCode(codes, groups || [], pats || [], jobNo);
}

// Tag links for one job's cost codes: { names: { code: [tag names] }, codesByTag: { tagId: [codes] } }.
async function loadCodeTagLinks(jobNo) {
  const codes = must(await db.from('cost_code').select('id,code').eq('job_number', jobNo).limit(5000));
  if (!codes.length) return { names: {}, codesByTag: {} };
  const links = must(await db.from('cost_code_tag').select('cost_code_id,tag_id').in('cost_code_id', codes.map((c) => c.id)));
  if (!links.length) return { names: {}, codesByTag: {} };
  const tags = must(await db.from('tag').select('id,name').in('id', [...new Set(links.map((l) => l.tag_id))]));
  const tagName = new Map(tags.map((t) => [t.id, t.name]));
  const codeOf = new Map(codes.map((c) => [c.id, c.code]));
  const names = {}; const codesByTag = {};
  for (const l of links) {
    const code = codeOf.get(l.cost_code_id);
    if (!code) continue;
    (codesByTag[l.tag_id] ||= []).push(code);
    const name = tagName.get(l.tag_id);
    if (name) (names[code] ||= []).push(name);
  }
  return { names, codesByTag };
}

// Cost code tags people can filter by.
async function loadCostCodeTags() {
  const rows = must(await db.from('tag').select('id,name,applies_to').in('applies_to', ['any', 'cost_code']).order('name'));
  return (rows || []).filter((t) => !t.applies_to || t.applies_to === 'any' || t.applies_to === 'cost_code');
}

const jobLabel = (j) => (j ? `${j.job_number}${j.job_name ? `: ${j.job_name}` : ''}` : '');

// Quantities → Progress and Planning.
export default function Quantities() {
  const { isAdmin } = useSession();
  const [params, setParams] = useSearchParams();
  const now = today();
  // Applied filter (job and cost codes) lives in the URL; the bar edits a draft until Apply Filter.
  const jobNo = params.get('job') || '';
  const applied = useMemo(() => readCodeFilter(params), [params]);
  const [draftJob, setDraftJob] = useState(jobNo ? { job_number: jobNo, job_name: '' } : null);
  const [draftSel, setDraftSel] = useState(applied);
  const [pickJob, setPickJob] = useState(false);
  const [range, setRange] = useState(() => ({ from: iso(params.get('from')) || addDays(now, -13), to: iso(params.get('to')) || now }));
  const show = showMode(params.get('show'));
  const cumulative = params.get('cum') === '1';
  const [sub, setSub] = useState('chart');
  const [hidden, setHidden] = useState(() => new Set());
  const [legendQ, setLegendQ] = useState('');
  const [groupBy, setGroupBy] = useState('none');
  const [prefixLen, setPrefixLen] = useState('1');
  const [tcode, setTcode] = useState('');
  const [editRow, setEditRow] = useState(null);
  const [hiddenCols, setHiddenCols] = useState(() => loadHiddenColumns());
  const [targetsRev, setTargetsRev] = useState(0);

  const setParam = (k, v) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v); else p.delete(k);
    setParams(p, { replace: true });
  };

  // No job in the link: start on the last job this user opened, or the newest job with cards, and apply it.
  useEffect(() => {
    if (jobNo) { rememberJob(jobNo); if (draftJob?.job_number !== jobNo) setDraftJob({ job_number: jobNo, job_name: '' }); setDraftSel(applied); return undefined; }
    let live = true;
    (async () => {
      let pick = lastJob();
      if (!pick) {
        const { data } = await db.from('time_card').select('job_number').order('work_date', { ascending: false }).limit(1);
        pick = data?.[0]?.job_number || '';
      }
      if (live && pick) { const n = new URLSearchParams(params); n.set('job', pick); setParams(n, { replace: true }); }
    })().catch(() => {});
    return () => { live = false; };
  }, [jobNo]); // eslint-disable-line react-hooks/exhaustive-deps

  // A job number from the link gets its name from the job list.
  useEffect(() => {
    if (!draftJob || draftJob.job_name) return undefined;
    let live = true;
    loadAllJobs().then((rows) => {
      const j = rows.find((r) => r.job_number === draftJob.job_number);
      if (live && j?.job_name) setDraftJob((d) => (d?.job_number === j.job_number ? { ...d, job_name: j.job_name } : d));
    }, () => {});
    return () => { live = false; };
  }, [draftJob?.job_number]); // eslint-disable-line react-hooks/exhaustive-deps

  const progress = useLoad(async () => (jobNo ? fetchAll(() => db.from('v_cost_code_progress').select('*').eq('job_number', jobNo).order('code')) : []), [jobNo]);
  const draftCodes = useLoad(async () => (draftJob ? must(await db.from('v_cost_code_progress').select('code,description').eq('job_number', draftJob.job_number).order('code')) : []), [draftJob?.job_number]);
  const prod = useLoad(async () => (jobNo ? fetchAll(() => db.from('v_production').select('code,description,unit,work_date,quantity,labor_hours,card_id')
    .eq('job_number', jobNo).lte('work_date', range.to).neq('status', 'rejected').order('work_date')) : []), [jobNo, range.to]);
  const ccTags = useLoad(loadCostCodeTags, []);
  const tagLinks = useLoad(async () => (jobNo ? loadCodeTagLinks(jobNo) : { names: {}, codesByTag: {} }), [jobNo]);
  const targets = useLoad(async () => (jobNo ? loadTargets(db, jobNo) : {}), [jobNo, targetsRev]);

  const codes = useMemo(() => resolveCodes(applied, tagLinks.data?.codesByTag || {}), [applied, tagLinks.data]);
  const codeKey = codes ? codes.join(',') : '*';
  const days = useMemo(() => dayRange(range.from, range.to), [range]);
  const isTargets = show === 'targets';
  const series = useMemo(() => (isTargets ? [] : quantitySeries(prod.data || [], progress.data || [], { from: range.from, to: range.to, show, cumulative, codes: codes || undefined })),
    [prod.data, progress.data, range, show, cumulative, codeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const visible = series.filter((x) => !hidden.has(x.code));
  const active = useMemo(() => activeCodes(prod.data || [], range.from, range.to, codes || undefined), [prod.data, range, codeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // The Details tab lists the chart's codes (the cost code filter applies; legend toggles don't).
  const chartCodes = isTargets ? active : series.map((s) => s.code);
  const dayGroups = useMemo(() => quantityDayRows(prod.data || [], chartCodes, range.from, range.to), [prod.data, chartCodes.join(','), range]); // eslint-disable-line react-hooks/exhaustive-deps
  const details = useMemo(() => quantityDetails(progress.data || [], codes || undefined), [progress.data, codeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const tableRows = useMemo(() => details.map((d) => {
    const tw = twoWeekTotals(targets.data || {}, d.code, now);
    return { ...d, tw_qty: tw.qty, tw_hours: tw.hours };
  }), [details, targets.data, now]);
  const codeTags = useLoad(async () => {
    if (!jobNo) return {};
    if (groupBy === 'tag') return (await loadCodeTagLinks(jobNo)).names;
    if (groupBy === 'phase_group') return loadPhaseGroups(jobNo, details.map((d) => d.code));
    return {};
  }, [jobNo, groupBy, details.length]);
  const groups = useMemo(() => groupPhases(details, groupBy, { prefixLen, tagsByCode: codeTags.data || {} }), [details, groupBy, prefixLen, codeTags.data]);

  // Actual vs Targets: one cost code, defaulting to the first with activity in range.
  const tOptions = details.map((d) => d.code);
  const tSel = tOptions.includes(tcode) ? tcode : active.find((c) => tOptions.includes(c)) || tOptions[0] || '';
  const tRow = details.find((d) => d.code === tSel);
  const tActual = useMemo(() => {
    const qty = days.map(() => 0); const hours = days.map(() => 0);
    const at = new Map(days.map((d, i) => [d, i]));
    for (const r of prod.data || []) {
      if (r.code !== tSel || !at.has(r.work_date)) continue;
      const i = at.get(r.work_date);
      qty[i] += Number(r.quantity) || 0; hours[i] += Number(r.labor_hours) || 0;
    }
    return { qty, hours };
  }, [prod.data, tSel, days]);
  const tTarget = useMemo(() => targetSeries(targets.data || {}, tSel, days), [targets.data, tSel, days]);

  const dirty = (draftJob?.job_number || '') !== jobNo || !sameCodeFilter(draftSel, applied);
  const apply = () => {
    if (!draftJob) return;
    const p = new URLSearchParams(params);
    p.set('job', draftJob.job_number);
    writeCodeFilter(draftSel, p);
    setHidden(new Set());
    setParams(p);
  };
  const move = (dir) => setRange(shiftRange(range.from, range.to, dir));
  const latest = atLatest(range.to, now);
  const [editRange, setEditRange] = useState(false);
  const rangeRef = useRef();
  useEffect(() => {
    if (!editRange) return undefined;
    const close = (e) => { if (rangeRef.current && !rangeRef.current.contains(e.target)) setEditRange(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [editRange]);

  const columns = useMemo(() => tableColumns(setEditRow), []);
  const loading = Boolean(jobNo) && (progress.loading || prod.loading);
  const noJob = !jobNo;
  const groupTools = (
    <span className="qt-groupby" role="group" aria-label="Phase grouping">
      <label>Group by:
        <select aria-label="Group phases by" value={groupBy} onChange={(e) => setGroupBy(e.target.value)}>
          {GROUP_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </label>
      {groupBy === 'prefix' && (
        <select aria-label="Prefix" value={prefixLen} onChange={(e) => setPrefixLen(e.target.value)}>
          {PREFIX_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      )}
    </span>
  );
  const info = `Quantities and labor hours come from time cards that are not rejected; budgets from Setup → Cost Codes. ${cumulative ? 'Cumulative from the start of the job.' : 'Each day on its own.'} Weekends are shaded.`;

  return (
    <div className="page qt-page">
      <div className="qt-title"><Icon name="quantities" size={14} /><h1>Quantities</h1></div>
      <div className="qt-tabs" role="tablist" aria-label="Quantities">
        <button type="button" role="tab" aria-selected="true" className="on">Progress and Planning</button>
      </div>

      <div className="qt-bar" role="group" aria-label="Quantity filters">
        <div className="qt-pick">
          <span className="qt-circ" aria-hidden="true"><Icon name="cone" size={14} /></span>
          <button type="button" className="qt-joblink" title={jobLabel(draftJob) || 'Select job'} onClick={() => setPickJob(true)}>
            {draftJob ? jobLabel(draftJob) : 'Select job'}
          </button>
        </div>
        <div className="qt-pick">
          <span className="qt-circ" aria-hidden="true"><Icon name="dollar" size={14} /></span>
          <CodeFilter value={draftSel} onChange={setDraftSel} codes={draftCodes.data || []} tags={ccTags.data || []} disabled={!draftJob} />
        </div>
        <span className="hj-grow" />
        <button type="button" className={`btn hj-btn ${dirty && draftJob ? 'run' : 'outline'} qt-apply`} onClick={apply} disabled={!draftJob}>
          <Icon name="check" size={12} /> Apply Filter
        </button>
      </div>

      <section className="panel qt-card">
        <div className="qt-controls">
          <div className="qt-range" ref={rangeRef}>
            <span className="qt-range-title">Date Range</span>
            <div className="qt-range-row">
              <button type="button" className="qt-arrow" aria-label="Earlier dates" onClick={() => move(-1)}>◀</button>
              <button type="button" className="qt-range-label" aria-expanded={editRange} title="Change dates" onClick={() => setEditRange(!editRange)}>{rangeLabel(range.from, range.to)}</button>
              <button type="button" className="qt-arrow" aria-label="Later dates" disabled={latest} onClick={() => move(1)}>▶</button>
            </div>
            {editRange && (
              <div className="qt-range-pop" role="dialog" aria-label="Date range">
                <label>From <input type="date" value={range.from} max={range.to} onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })} /></label>
                <label>To <input type="date" value={range.to} min={range.from} onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })} /></label>
                <button type="button" className="btn small" onClick={() => setEditRange(false)}>Done</button>
              </div>
            )}
          </div>
          <div className="qt-show">
            <div className="qt-show-row">
              <label><b>Show:</b>
                <select aria-label="Show" value={show} onChange={(e) => setParam('show', e.target.value === 'qty_pct' ? '' : e.target.value)}>
                  {SHOW_MODES.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
                </select>
              </label>
              {!isTargets && <label className="check"><input type="checkbox" checked={cumulative} onChange={(e) => setParam('cum', e.target.checked ? '1' : '')} /> Cumulative</label>}
            </div>
            {isTargets && (
              <div className="qt-show-row">
                <label><b>Cost Code:</b>
                  <select aria-label="Cost Code" value={tSel} onChange={(e) => setTcode(e.target.value)} disabled={!tOptions.length}>
                    {!tOptions.length && <option value="">No cost codes</option>}
                    {details.map((d) => <option key={d.code} value={d.code}>{d.code}: {d.description}</option>)}
                  </select>
                </label>
              </div>
            )}
          </div>
        </div>

        <div className="qt-frame">
          <div className="qt-subtabs" role="tablist" aria-label="Chart or details">
            <button type="button" role="tab" aria-selected={sub === 'chart'} className={sub === 'chart' ? 'on' : ''} onClick={() => setSub('chart')}>Chart</button>
            <button type="button" role="tab" aria-selected={sub === 'details'} className={sub === 'details' ? 'on' : ''} onClick={() => setSub('details')}>Details</button>
            <span className="qt-info" title={info} aria-label={info} role="img">ⓘ</span>
          </div>
          <div className="qt-frame-body">
            <ErrorNote error={progress.error || prod.error || draftCodes.error || codeTags.error || targets.error} />
            {loading ? <Spinner /> : sub === 'chart' ? (
              isTargets ? (
                <TargetsChart days={days} actual={tActual} target={tTarget} unit={tRow?.unit || ''} />
              ) : (
                <>
                  <div className="qt-layout">
                    <QuantityChart series={visible} allSeries={series} days={days} show={show}
                      emptyText={noJob ? '' : 'No production in this date range'} />
                    <SeriesLegend series={series} hidden={hidden} setHidden={setHidden} q={legendQ} setQ={setLegendQ} />
                  </div>
                  <div className="qt-frame-foot"><SeriesLinks series={series} hidden={hidden} setHidden={setHidden} q={legendQ} /></div>
                </>
              )
            ) : (
              <DetailsTree key={`${jobNo}|${codeKey}`} groups={dayGroups} jobNo={jobNo} />
            )}
          </div>
        </div>
      </section>

      <section className="panel qt-table-panel">
        {groups ? (
          codeTags.loading && groupBy === 'tag' ? <Spinner /> : (
            <>
              <DataGrid
                columns={GROUP_COLUMNS} rows={groups} rowKey="key"
                exportName={`quantities_${jobNo}_by_${groupBy}`} emptyText="Nothing to display" className="qt-groups qt-table" clearFilters={false} rightTools
                toolbarRight={groupTools}
              />
              <p className="small muted">Quantities only add up within one unit, so groups with mixed units show hours only. Grouping is a view: nothing is saved.</p>
            </>
          )
        ) : (
          <DataGrid
            columns={columns} rows={tableRows} rowKey="code" initialSort={{ key: 'code', dir: 'asc' }} loading={!noJob && progress.loading}
            exportName={`quantities_${jobNo}`} exportFile={`quantities_${jobNo}_${range.from}_${range.to}.csv`}
            emptyText="Nothing to display" className="qt-details qt-table" clearFilters={false} rightTools chooserModal
            hiddenKeys={hiddenCols} onHiddenKeys={(s) => { setHiddenCols(s); saveHiddenColumns(s); }}
            paging={{ pageSize: 25, sizes: [25, 50, 100], always: true, hcss: true }}
            toolbarRight={groupTools}
          />
        )}
      </section>

      {pickJob && (
        <SelectJobModal variant="filters" value={draftJob?.job_number}
          onClose={() => setPickJob(false)}
          onPick={(j) => { setPickJob(false); if (j.job_number !== draftJob?.job_number) setDraftSel({ mode: 'all', codes: [], tags: [] }); setDraftJob(j); }} />
      )}
      {editRow && (
        <TargetsModal row={editRow} jobNo={jobNo} targets={targets.data || {}} today={now} canSave={isAdmin}
          onClose={() => setEditRow(null)}
          onSaved={() => { setEditRow(null); setTargetsRev((n) => n + 1); }} />
      )}
    </div>
  );
}
