import { useMemo } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { db } from '../lib/supabase.js';
import { today, addDays, niceDate, niceTime } from '../lib/dates.js';
import { useLoad, ErrorNote, JobPicker } from '../components/ui.jsx';
import DataGrid from '../components/hj/DataGrid.jsx';
import { Spinner, NothingToDisplay } from '../components/hj/Feedback.jsx';
import { n2 } from './reports/kit.jsx';
import {
  ALLEN_SOURCES, ACCESS_TEXT, readSource, readSourceAll, ilsByPhase, ilsByDay, qcByMix, poMatchesJob,
} from '../lib/allenData.js';

export const LIVE_TABS = [
  ['ils', 'Live ILS'],
  ['qc', 'Live QC Data'],
  ['po', 'Purchase Orders'],
  ['weather', 'Plant Weather'],
];

const ACCESS_HINT = { open: 'Visible to every signed-in user', allen_staff: 'Visible to Allen Microsoft accounts', blocked: 'No access yet' };

// One Allen source: title, where it comes from, access badge, then the rows or an access note.
export function SourceBlock({ srcKey, result, title, children }) {
  const src = ALLEN_SOURCES[srcKey];
  return (
    <section className="panel live-src" aria-label={title || src.label}>
      <div className="live-src-head">
        <h2 title={ACCESS_HINT[src.access]}>{title || src.label}</h2>
        {src.access === 'blocked' && <span className="tag live-access-blocked" title={ACCESS_TEXT.blocked}>{ACCESS_HINT.blocked}</span>}
      </div>
      <p className="small muted live-src-from" title={ACCESS_HINT[src.access]}>{src.human}</p>
      {!result ? <Spinner /> : result.state === 'ok' ? children : (
        <>
          <NothingToDisplay>Nothing to display</NothingToDisplay>
          <p className={`live-note ${result.state}`} role="note">{result.note || 'No rows.'}</p>
        </>
      )}
      {result?.state === 'ok' && result.note && <p className="small muted">{result.note}</p>}
    </section>
  );
}

const TICKET_COLS = [
  { key: 'date_out', label: 'Time', render: (r) => niceTime(r.date_out), get: (r) => r.date_out },
  { key: 'ticket_no', label: 'Ticket' },
  { key: 'phase_code', label: 'Phase' },
  { key: 'mix_code', label: 'Mix' },
  { key: 'mix_description', label: 'Product' },
  { key: 'tons', label: 'Tons', num: true, render: (r) => n2(r.tons), total: 'sum' },
  { key: 'truck', label: 'Truck' },
  { key: 'hauler_name', label: 'Hauler' },
  { key: 'site_name', label: 'Plant' },
];
const PHASE_COLS = [
  { key: 'phase_code', label: 'Phase' },
  { key: 'mix_code', label: 'Mix' },
  { key: 'mix_description', label: 'Product' },
  { key: 'tickets', label: 'Tickets', num: true, total: 'sum' },
  { key: 'tons', label: 'Tons to date', num: true, render: (r) => n2(r.tons), total: 'sum' },
  { key: 'first', label: 'First', render: (r) => (r.first ? niceDate(r.first) : '') },
  { key: 'last', label: 'Last', render: (r) => (r.last ? niceDate(r.last) : '') },
];
const RECENT_COLS = [
  { key: 'date_out', label: 'Time', render: (r) => niceTime(r.date_out), get: (r) => r.date_out },
  { key: 'plant', label: 'Plant' },
  { key: 'ticket_no', label: 'Ticket' },
  { key: 'job_code', label: 'Job' },
  { key: 'phase_code', label: 'Phase' },
  { key: 'mat_code', label: 'Mix' },
  { key: 'net_tons', label: 'Tons', num: true, render: (r) => n2(r.net_tons), total: 'sum' },
  { key: 'truck_code', label: 'Truck' },
];

function IlsTab({ job }) {
  const tickets = useLoad(async () => (job ? readSourceAll(db, 'plant_tickets', (q) => q
    .select('ticket_no,ticket_date,date_out,phase_code,mix_code,mix_description,tons,truck,hauler_name,site_name')
    .eq('job_number', job.job_number).order('date_out', { ascending: false })) : null), [job?.job_number]);
  const recent = useLoad(async () => readSource(db, 'ils_recent', (q) => {
    let x = q.select('*').order('date_out', { ascending: false }).limit(300);
    if (job) x = x.eq('job_code', job.job_number);
    return x;
  }), [job?.job_number]);
  const rows = tickets.data?.rows || [];
  const phases = useMemo(() => ilsByPhase(rows), [rows]);
  const days = useMemo(() => ilsByDay(rows).slice(0, 14), [rows]);
  const total = phases.reduce((s, p) => s + p.tons, 0);
  return (
    <>
      <ErrorNote error={tickets.error || recent.error} />
      {job ? (
        <SourceBlock srcKey="plant_tickets" result={tickets.data} title={`Tons to date · ${job.job_number}`}>
          <div className="stats live-stats">
            <div className="stat"><b>{n2(total)}</b><span>Tons to date</span></div>
            <div className="stat"><b>{rows.length}</b><span>Tickets</span></div>
            <div className="stat"><b>{days[0] ? n2(days[0].tons) : 0}</b><span>{days[0] ? `Tons on ${niceDate(days[0].date)}` : 'No tickets yet'}</span></div>
          </div>
          <h3>By phase and mix</h3>
          <DataGrid columns={PHASE_COLS} rows={phases} rowKey="key" totals exportName={`ils_tons_${job.job_number}`} emptyText="Nothing to display" />
          <h3>Last {days.length} ticket days</h3>
          <ul className="live-days">{days.map((d) => <li key={d.date}><b>{niceDate(d.date)}</b> {n2(d.tons)} tons · {d.tickets} tickets</li>)}</ul>
          <h3>Tickets</h3>
          <DataGrid columns={TICKET_COLS} rows={rows.slice(0, 500)} rowKey={(r) => `${r.ticket_no}-${r.date_out}`} exportName={`ils_tickets_${job.job_number}`} emptyText="Nothing to display" />
        </SourceBlock>
      ) : <section className="panel"><p className="muted">Pick a job to see its tons to date by phase and mix.</p></section>}
      <SourceBlock srcKey="ils_recent" result={recent.data}>
        <DataGrid columns={RECENT_COLS} rows={recent.data?.rows || []} rowKey={(r) => `${r.plant}-${r.ticket_no}-${r.line_no}`} exportName="ils_recent" emptyText="Nothing to display" />
      </SourceBlock>
    </>
  );
}

const QC_COLS = [
  { key: 'sampled_at', label: 'Sampled', render: (r) => niceTime(r.sampled_at), get: (r) => r.sampled_at },
  { key: 'jmf_number', label: 'JMF' },
  { key: 'mix_type', label: 'Mix' },
  { key: 'lot_number', label: 'Lot', num: true },
  { key: 'sublot_number', label: 'Sublot', num: true },
  { key: 'air_voids', label: 'Voids %', num: true, render: (r) => n2(r.air_voids) },
  { key: 'vma', label: 'VMA %', num: true, render: (r) => n2(r.vma) },
  { key: 'ac_pct', label: 'AC %', num: true, render: (r) => n2(r.ac_pct) },
  { key: 'location', label: 'Plant' },
  { key: 'is_process_control', label: 'Type', render: (r) => (r.is_process_control ? 'Process control' : 'Acceptance'), get: (r) => (r.is_process_control ? 'Process control' : 'Acceptance') },
];
const MIX_COLS = [
  { key: 'mix', label: 'JMF / mix' },
  { key: 'mix_type', label: 'Type' },
  { key: 'tests', label: 'Tests', num: true, total: 'sum' },
  { key: 'air_voids', label: 'Avg voids %', num: true, render: (r) => n2(r.air_voids) },
  { key: 'vma', label: 'Avg VMA %', num: true, render: (r) => n2(r.vma) },
  { key: 'ac_pct', label: 'Avg AC %', num: true, render: (r) => n2(r.ac_pct) },
  { key: 'last', label: 'Last test', render: (r) => (r.last ? niceDate(r.last) : '') },
];
const DESIGN_COLS = [
  { key: 'jmf_number', label: 'JMF' },
  { key: 'mix_type', label: 'Mix type' },
  { key: 'design_air_voids', label: 'Design voids %', num: true },
  { key: 'design_vma', label: 'Design VMA %', num: true },
  { key: 'optimum_ac_pct', label: 'Optimum AC %', num: true },
  { key: 'effective_date', label: 'Effective', render: (r) => (r.effective_date ? niceDate(r.effective_date) : '') },
  { key: 'active', label: 'Active', render: (r) => (r.active ? 'Yes' : 'No'), get: (r) => (r.active ? 'Yes' : 'No') },
];
const CORE_COLS = [
  { key: 'cored_at', label: 'Cored', render: (r) => (r.cored_at ? niceDate(r.cored_at) : '') },
  { key: 'core_number', label: 'Core', num: true },
  { key: 'lot_number', label: 'Lot', num: true },
  { key: 'sublot_number', label: 'Sublot', num: true },
  { key: 'station', label: 'Station' },
  { key: 'thickness_in', label: 'Thickness (in)', num: true },
  { key: 'gmb', label: 'Gmb', num: true },
];
const QC_DAILY_COLS = [
  { key: 'test_date', label: 'Date', render: (r) => niceDate(r.test_date) },
  { key: 'location_id', label: 'Plant id', num: true },
  { key: 'mat_code', label: 'Mix' },
  { key: 'tests', label: 'Tests', num: true, total: 'sum' },
  { key: 'kytc_acceptance_tests', label: 'KYTC acceptance', num: true, total: 'sum' },
  { key: 'process_control_tests', label: 'Process control', num: true, total: 'sum' },
];

function QcTab({ job }) {
  const tests = useLoad(async () => (job ? readSource(db, 'qc_volumetrics', (q) => q
    .select('id,sampled_at,jmf_number,mix_type,lot_number,sublot_number,air_voids,vma,ac_pct,location,is_process_control,voided_at,legacy_mix_desc')
    .eq('allen_job_number', job.job_number).is('voided_at', null).order('sampled_at', { ascending: false }).limit(1000)) : null), [job?.job_number]);
  const testRows = tests.data?.rows || [];
  const jmfs = [...new Set(testRows.map((r) => r.jmf_number).filter(Boolean))];
  const ids = testRows.map((r) => r.id).slice(0, 200);
  const designs = useLoad(async () => (jmfs.length ? readSource(db, 'mix_designs', (q) => q
    .select('id,jmf_number,mix_type,design_air_voids,design_vma,optimum_ac_pct,effective_date,active').in('jmf_number', jmfs).order('jmf_number')) : null), [jmfs.join(',')]);
  const cores = useLoad(async () => (ids.length ? readSource(db, 'cores', (q) => q
    .select('id,cored_at,core_number,lot_number,sublot_number,station,thickness_in,gmb,voided_at').in('volumetric_test_id', ids).is('voided_at', null).order('cored_at', { ascending: false }).limit(500)) : null), [ids.join(',')]);
  const daily = useLoad(async () => (job ? null : readSource(db, 'qc_tests_daily', (q) => q.select('*')
    .gte('test_date', addDays(today(), -13)).order('test_date', { ascending: false }).limit(1000))), [job?.job_number]);
  const mixes = useMemo(() => qcByMix(testRows), [testRows]);
  return (
    <>
      <ErrorNote error={tests.error || designs.error || cores.error || daily.error} />
      {job ? (
        <>
          <SourceBlock srcKey="qc_volumetrics" result={tests.data} title={`QC tests · ${job.job_number}`}>
            <h3>By mix</h3>
            <DataGrid columns={MIX_COLS} rows={mixes} rowKey="mix" exportName={`qc_mix_${job.job_number}`} emptyText="Nothing to display" />
            <h3>Tests</h3>
            <DataGrid columns={QC_COLS} rows={testRows} rowKey="id" exportName={`qc_tests_${job.job_number}`} emptyText="Nothing to display" />
          </SourceBlock>
          {jmfs.length > 0 && (
            <SourceBlock srcKey="mix_designs" result={designs.data}>
              <DataGrid columns={DESIGN_COLS} rows={designs.data?.rows || []} rowKey="id" exportName={`mix_designs_${job.job_number}`} emptyText="Nothing to display" />
            </SourceBlock>
          )}
          {ids.length > 0 && (
            <SourceBlock srcKey="cores" result={cores.data}>
              <DataGrid columns={CORE_COLS} rows={cores.data?.rows || []} rowKey="id" exportName={`cores_${job.job_number}`} emptyText="Nothing to display" />
            </SourceBlock>
          )}
        </>
      ) : (
        <SourceBlock srcKey="qc_tests_daily" result={daily.data} title="QC tests per plant, last 14 days">
          <DataGrid columns={QC_DAILY_COLS} rows={daily.data?.rows || []} rowKey={(r) => `${r.test_date}-${r.location_id}-${r.mat_code}`} exportName="qc_tests_daily" emptyText="Nothing to display" />
        </SourceBlock>
      )}
    </>
  );
}

const PO_COLS = [
  { key: 'po_number', label: 'PO' },
  { key: 'po_date', label: 'Date', render: (r) => (r.po_date ? niceDate(r.po_date) : '') },
  { key: 'vendor', label: 'Vendor' },
  { key: 'project', label: 'Project' },
  { key: 'kytc_cid', label: 'CID' },
  { key: 'ordered_by', label: 'Ordered by' },
];
const QT_PO_COLS = [
  { key: 'po_number', label: 'PO' },
  { key: 'date_ordered', label: 'Ordered', render: (r) => (r.date_ordered ? niceDate(r.date_ordered) : '') },
  { key: 'vendor_name', label: 'Vendor' },
  { key: 'ordered_by', label: 'Ordered by' },
  { key: 'expected_date', label: 'Expected' },
  { key: 'status', label: 'Status' },
];

function PoTab({ job }) {
  const jobRow = useLoad(async () => (job ? (await db.from('v_jobs').select('job_number,cid').eq('job_number', job.job_number).maybeSingle()).data : null), [job?.job_number]);
  // Vendor and PO header only: foremen see who is supplying the job, not dollar amounts.
  const po = useLoad(async () => readSource(db, 'po_orders', (q) => q.select('id,po_number,po_date,vendor,project,kytc_cid,ordered_by').order('po_date', { ascending: false }).limit(1000)), []);
  const qt = useLoad(async () => readSource(db, 'qt_purchase_orders', (q) => q.select('id,po_number,date_ordered,vendor_name,ordered_by,expected_date,status').order('date_ordered', { ascending: false }).limit(500)), []);
  const poRows = (po.data?.rows || []).filter((r) => poMatchesJob(r, job ? { ...job, cid: jobRow.data?.cid } : null));
  const poResult = po.data && (po.data.state === 'ok' && !poRows.length ? { ...po.data, state: 'empty', note: 'No purchase orders name this job number or CID.' } : po.data);
  return (
    <>
      <ErrorNote error={po.error || qt.error || jobRow.error} />
      <SourceBlock srcKey="po_orders" result={poResult} title={job ? `Purchase orders · ${job.job_number}` : 'Purchase orders'}>
        <DataGrid columns={PO_COLS} rows={poRows} rowKey="id" exportName="purchase_orders" emptyText="Nothing to display" />
      </SourceBlock>
      <SourceBlock srcKey="qt_purchase_orders" result={qt.data}>
        <p className="small muted">Quote-tool POs are kept by project in that tool, not by job number, so they are not filtered by the job picked above.</p>
        <DataGrid columns={QT_PO_COLS} rows={qt.data?.rows || []} rowKey="id" exportName="quote_tool_pos" emptyText="Nothing to display" />
      </SourceBlock>
    </>
  );
}

const WX_COLS = [
  { key: 'day', label: 'Day', render: (r) => niceDate(r.day) },
  { key: 'plant', label: 'Plant' },
  { key: 'temp_min_f', label: 'Low °F', num: true },
  { key: 'temp_max_f', label: 'High °F', num: true },
  { key: 'precip_in', label: 'Rain (in)', num: true },
  { key: 'wind_mph', label: 'Wind mph', num: true },
  { key: 'paving_ok', label: 'Paving OK', render: (r) => (r.paving_ok == null ? '' : r.paving_ok ? 'Yes' : 'No'), get: (r) => r.paving_ok },
];
const RAIN_COLS = [
  { key: 'work_date', label: 'Date', render: (r) => niceDate(r.work_date) },
  { key: 'job_number', label: 'Job' },
  { key: 'foreman_name', label: 'Foreman' },
  { key: 'plant', label: 'Plant' },
  { key: 'note', label: 'Note' },
];

function WeatherTab({ job }) {
  const from = addDays(today(), -30);
  const wx = useLoad(async () => readSource(db, 'plant_weather', (q) => q.select('plant,day,kind,temp_min_f,temp_max_f,precip_in,wind_mph,paving_ok')
    .gte('day', addDays(today(), -7)).order('day', { ascending: false }).order('plant').limit(500)), []);
  const rain = useLoad(async () => readSource(db, 'rainout', (q) => {
    let x = q.select('id,work_date,job_number,foreman_name,plant,note').gte('work_date', from).order('work_date', { ascending: false }).limit(500);
    if (job) x = x.eq('job_number', job.job_number);
    return x;
  }), [job?.job_number]);
  return (
    <>
      <ErrorNote error={wx.error || rain.error} />
      <SourceBlock srcKey="plant_weather" result={wx.data}>
        <DataGrid columns={WX_COLS} rows={wx.data?.rows || []} rowKey={(r) => `${r.plant}-${r.day}-${r.kind}`} exportName="plant_weather" emptyText="Nothing to display" />
      </SourceBlock>
      <SourceBlock srcKey="rainout" result={rain.data} title={job ? `Rainouts · ${job.job_number}, last 30 days` : 'Rainouts, last 30 days'}>
        <DataGrid columns={RAIN_COLS} rows={rain.data?.rows || []} rowKey="id" exportName="rainouts" emptyText="Nothing to display" />
      </SourceBlock>
      <p className="small muted">This is plant weather. Job-site weather needs an outside weather service, which has not been chosen.</p>
    </>
  );
}

const TAB_BODY = { ils: IlsTab, qc: QcTab, po: PoTab, weather: WeatherTab };

// Tools → Live ILS / Live QC Data / Purchase Orders / Plant Weather (read only).
export default function LiveData() {
  const { tab = 'ils' } = useParams();
  const [params, setParams] = useSearchParams();
  const jobNo = params.get('job') || '';
  const job = jobNo ? { job_number: jobNo, job_name: params.get('name') || '' } : null;
  const Body = TAB_BODY[tab];
  if (!Body) return <Navigate to="/live/ils" replace />;
  const label = LIVE_TABS.find(([k]) => k === tab)[1];
  const q = jobNo ? `?job=${encodeURIComponent(jobNo)}` : '';
  return (
    <div className="page live-page">
      <div className="page-head"><h1>{label}</h1></div>
      <div className="hj-tabs" role="tablist" aria-label="Live Allen data">
        {LIVE_TABS.map(([k, l]) => (
          <Link key={k} role="tab" aria-selected={k === tab} className={k === tab ? 'on' : ''} to={`/live/${k}${q}`}>{l}</Link>
        ))}
      </div>
      <div className="live-bar" role="group" aria-label="Job">
        <label className="grow">Job
          <JobPicker value={job} onChange={(j) => setParams({ job: j.job_number, ...(j.job_name ? { name: j.job_name } : {}) })} placeholder="All jobs (pick one to filter)" />
        </label>
        {jobNo && <button type="button" className="hj-link-btn" onClick={() => setParams({})}>All jobs</button>}
      </div>
      <p className="small muted">Read-only data from Allen's other systems. Nothing here is typed in or changed by TACCon.</p>
      <Body job={job} />
    </div>
  );
}
