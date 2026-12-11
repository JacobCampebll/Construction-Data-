import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { db, friendly } from '../../lib/supabase.js';
import { useSession } from '../../lib/session.jsx';
import { today as todayFn } from '../../lib/dates.js';
import { COST_NOTE } from '../../lib/reportCalc.js';
import { jobAnalysis, stepIndex } from '../../lib/fieldApp.js';
import { ErrorNote } from '../../components/ui.jsx';
import Icon from '../../components/hj/Icon.jsx';
import SelectJobModal from '../../components/hj/SelectJobModal.jsx';
import { useField } from '../../components/field/context.js';
import FieldPageHeader from '../../components/field/FieldPageHeader.jsx';
import FieldSplit, { useMaster, FilterRow, SectionLabel, MasterPicker, MasterFooter } from '../../components/field/FieldSplit.jsx';
import RangePicker, { useJobStart, makeRange, rangeValueText } from '../../components/field/RangePicker.jsx';
import RingGauge from '../../components/field/RingGauge.jsx';
import { loadJobToDate } from '../reports/data.js';
import { fetchAll } from '../reports/kit.jsx';
import { NoJob } from './FieldCommon.jsx';

const iso = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null);
const n2 = (v) => (v == null ? '—' : Number(v).toFixed(2));
// HeavyJob shows 0.00 when there are no hours to compare.
const pf = (v) => Number(v ?? 0).toFixed(2);
const DISPLAY = [['code', 'Job Code'], ['description', 'Job Description']];

// Foremen for the filter (v_foremen; none when it cannot be read).
export function useForemenList() {
  const [rows, setRows] = useState([]);
  useEffect(() => {
    let live = true;
    db.from('v_foremen').select('foreman_key,foreman_name,email').order('foreman_name')
      .then(({ data }) => { if (live) setRows(data || []); }, () => {});
    return () => { live = false; };
  }, []);
  return rows;
}

/*
 * Job Analysis (HeavyJob): the Entries drawer (Job, Foreman, Date Range, Display by and the
 * cost codes with activity), and the main pane with % complete, % labor hours used,
 * % budget spent (office only) and the Performance Factor. ‹ › steps through the cost codes.
 */
export default function FieldJobAnalysis() {
  const f = useField();
  const { isOffice, weekStart = 1 } = useSession();
  const [params] = useSearchParams();
  const t = todayFn();
  const [job, setJob] = useState(() => (params.get('job') ? { job_number: params.get('job'), job_name: params.get('job') === f.job?.job_number ? f.job.job_name : '' } : f.job));
  const [foreman, setForeman] = useState('');
  const [range, setRange] = useState(() => (iso(params.get('from'))
    ? makeRange('custom', t, weekStart, { custom: { from: iso(params.get('from')), to: iso(params.get('to')) || iso(params.get('from')) } })
    : makeRange('yesterday', t, weekStart)));
  const [display, setDisplay] = useState('code');
  const [pushed, setPushed] = useState(null);
  const [idx, setIdx] = useState(null);
  const [showCodes, setShowCodes] = useState(true);
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const ctl = useMaster('drawer');
  const foremen = useForemenList();
  const start = useJobStart(job?.job_number);
  const jobNo = job?.job_number || '';

  useEffect(() => { if (!job && f.job) setJob(f.job); }, [f.job]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (range.preset === 'toDate' && start && range.from !== start) setRange(makeRange('toDate', t, weekStart, { start }));
  }, [start, range.preset]); // eslint-disable-line react-hooks/exhaustive-deps

  const fm = foremen.find((x) => x.foreman_key === foreman) || null;
  useEffect(() => {
    let live = true;
    if (!jobNo) return undefined;
    setErr('');
    (async () => {
      const jtd = await loadJobToDate([jobNo], { office: isOffice });
      const prod = await fetchAll(() => {
        let q = db.from('v_production').select('job_number,code,description,unit,quantity,labor_hours,work_date,foreman_name,status')
          .eq('job_number', jobNo).neq('status', 'rejected');
        if (range.from) q = q.gte('work_date', range.from);
        if (range.to) q = q.lte('work_date', range.to);
        if (fm) q = q.ilike('foreman_name', fm.foreman_name);
        return q.order('work_date');
      });
      if (live) { setData({ progress: jtd.progress, jtd: jtd.jtd, prod }); setIdx(null); }
    })().catch((e) => live && setErr(friendly(e)));
    return () => { live = false; };
  }, [jobNo, range.from, range.to, fm?.foreman_key, isOffice, f.refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const a = useMemo(() => (data ? jobAnalysis({ ...data, from: range.from, to: range.to, office: isOffice }) : null), [data, range.from, range.to, isOffice]);
  if (!jobNo) return <NoJob title="Job Analysis" />;

  const code = a && idx != null ? a.codes[idx] : null;
  const g = code || a || { completed: 0, laborUsed: 0, budgetSpent: isOffice ? 0 : null, performance: null };
  const codeText = (c) => (display === 'description' ? c.description || c.code : c.code);
  const pick = (i) => { setIdx(i); ctl.close(); };

  const master = pushed === 'foreman' ? (
    <MasterPicker title="Foreman" options={[['', 'All Foremen'], ...foremen.map((x) => [x.foreman_key, String(x.foreman_name).toUpperCase()])]}
      value={foreman} onChange={setForeman} onBack={() => setPushed(null)} />
  ) : pushed === 'range' ? (
    <RangePicker value={range} today={t} weekStart={weekStart} start={start} onChange={setRange} onBack={() => setPushed(null)} />
  ) : pushed === 'display' ? (
    <MasterPicker title="Display by" options={DISPLAY} value={display} onChange={setDisplay} onBack={() => setPushed(null)} />
  ) : (
    <>
      <SectionLabel>FILTERS</SectionLabel>
      <div className="fa-group">
        <FilterRow icon="cone" label="Job" value={jobNo} onClick={() => setPushed('job')} />
        <FilterRow icon="user" label="Foreman" value={fm ? String(fm.foreman_name).toUpperCase() : 'All'} onClick={() => setPushed('foreman')} />
        <FilterRow icon="calendar" label="Date Range" value={rangeValueText(range)} onClick={() => setPushed('range')} />
        <FilterRow icon="options" label="Display by" value={DISPLAY.find(([k]) => k === display)[1]} onClick={() => setPushed('display')} />
      </div>
      <SectionLabel>FILTERED ENTRIES</SectionLabel>
      <div className="fa-group" role="list" aria-label="Filtered entries">
        {!a ? <p className="fa-muted fa-pad">Loading…</p> : a.codes.length === 0 ? <p className="fa-muted fa-pad">No cost codes with activity in this range.</p>
          : a.codes.map((c, i) => (
            <button key={c.code} type="button" role="listitem" className={`fa-entry${idx === i ? ' on' : ''}`} onClick={() => pick(i)}>
              <b>{codeText(c)}</b>{display === 'code' && c.description && <span className="fa-muted">{c.description}</span>}
            </button>
          ))}
      </div>
    </>
  );

  const detail = (
    <div className="fa-ja">
      <div className="fa-ja-title">
        <h2>{jobNo}{job?.job_name ? ` ${job.job_name}` : ''}{code ? ` · ${code.code}` : ''}</h2>
        <span>Performance Factor: <b className={g.performance != null && g.performance < 1 ? 'fa-bad' : ''}>{pf(g.performance)}</b></span>
      </div>
      <div className="fa-progress" role="progressbar" aria-label="Job completed" aria-valuenow={Math.round(g.completed)} aria-valuemin={0} aria-valuemax={100}>
        <span style={{ width: `${Math.min(100, g.completed)}%` }} />
      </div>
      <div className="fa-gauges">
        <RingGauge value={g.completed} icon="mappin" label="of job completed" tone="deep" />
        <RingGauge value={g.laborUsed} icon="user" label="of labor hours used" tone="accent" />
        <RingGauge value={isOffice ? g.budgetSpent : null} icon="dollar" label="of budget spent" tone="action" note={isOffice ? COST_NOTE : 'Office only'} />
      </div>
      <div className="fa-group fa-pf-row">
        <div className="fa-group-row">
          <span>Performance Factor</span>
          <span className="fa-pf-right">
            <b className={g.performance != null && g.performance < 1 ? 'fa-bad' : ''}>{pf(g.performance)}</b>
            <button type="button" className="fa-icon-btn" aria-label="Show by cost code" aria-pressed={showCodes} onClick={() => setShowCodes(!showCodes)}><Icon name="gear" size={18} /></button>
          </span>
        </div>
      </div>
      {showCodes && a && a.codes.length > 0 && (
        <ul className="fa-group fa-codes" aria-label="Cost codes">
          {a.codes.map((c, i) => {
            const pct = c.budget_qty ? Math.min(100, (100 * c.qty_to_date) / c.budget_qty) : 0;
            return (
              <li key={c.code} className={idx === i ? 'on' : ''}>
                <button type="button" className="fa-code-row" onClick={() => setIdx(i)}>
                  <b>{c.code}</b><span className="fa-code-desc">{c.description}</span>
                  <span className="fa-minibar" title={`${c.qty_to_date} of ${c.budget_qty ?? '—'} ${c.unit}`}><span style={{ width: `${pct}%` }} /></span>
                  <span className="fa-code-qty">{c.qty_to_date}/{c.budget_qty ?? '—'} {c.unit}</span>
                  <span className={`fa-code-pf${c.performance != null && c.performance < 1 ? ' fa-bad' : ''}`}>PF {n2(c.performance)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <ErrorNote error={err} />
    </div>
  );

  const total = a?.total || 0;
  return (
    <div className="fa-page fa-jobanalysis">
      <FieldPageHeader title="Job Analysis" onToggleMaster={ctl.toggle} actions={[{ key: 'refresh', label: 'Refresh', icon: 'refresh', onClick: () => f.refresh() }]} />
      <FieldSplit ctl={ctl} className="fa-ja-split" masterTitle="Entries" master={master} detail={detail} footer={<MasterFooter />} />
      <div className="fa-stepbar" role="group" aria-label="Cost code steps">
        <button type="button" className="fa-action" aria-label="Previous cost code" disabled={idx == null} onClick={() => setIdx(idx === 0 ? null : idx - 1)}><Icon name="left" size={18} /></button>
        <span>{idx == null ? (total ? `Viewing all ${total}` : 'Viewing 0 of 0') : `Viewing ${idx + 1} of ${total}`}</span>
        <button type="button" className="fa-action" aria-label="Next cost code" disabled={!total || (idx != null && stepIndex(idx, total, 1) == null)} onClick={() => setIdx(idx == null ? 0 : idx + 1)}><Icon name="right" size={18} /></button>
      </div>
      {pushed === 'job' && (
        <SelectJobModal value={jobNo} onClose={() => setPushed(null)} onPick={(j) => { setJob(j); setPushed(null); }} />
      )}
    </div>
  );
}
