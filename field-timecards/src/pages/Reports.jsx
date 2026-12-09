import { useEffect, useMemo, useState } from 'react';
import { db, must, friendly } from '../lib/supabase.js';
import { useSession } from '../lib/session.jsx';
import { loadCard } from '../lib/cards.js';
import { dailyReportPdf, showPdf } from '../lib/pdf.js';
import { today, addDays, weekStartOf, weekDays, dayLabel } from '../lib/dates.js';
import { hrs, qty, toCsv, download } from '../lib/csv.js';
import { JobPicker, ErrorNote, PdfReady } from '../components/ui.jsx';

const TABS = [
  ['emp', 'Weekly employee hours'],
  ['eq', 'Weekly equipment hours'],
  ['cc', 'Cost code progress'],
  ['daily', 'Daily report PDF'],
];

export default function Reports() {
  const [tab, setTab] = useState('emp');
  return (
    <div className="page">
      <div className="page-head"><h1>Reports</h1></div>
      <div className="tabs">
        {TABS.map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {tab === 'emp' && <WeeklyHours kind="employee" />}
      {tab === 'eq' && <WeeklyHours kind="equipment" />}
      {tab === 'cc' && <CostCodeProgress />}
      {tab === 'daily' && <DailyPdf />}
    </div>
  );
}

function WeeklyHours({ kind }) {
  const { weekStart, isOffice } = useSession();
  const [ws, setWs] = useState(weekStartOf(today(), weekStart));
  const [job, setJob] = useState(null);
  const [approvedOnly, setApprovedOnly] = useState(false);
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const days = weekDays(ws);

  useEffect(() => {
    setRows(null); setErr('');
    let q = db.from('v_hours_detail').select('*').eq('row_type', kind)
      .gte('work_date', ws).lte('work_date', addDays(ws, 6)).neq('status', 'rejected');
    if (approvedOnly) q = q.in('status', ['approved', 'sent_to_payroll']);
    if (job) q = q.eq('job_number', job.job_number);
    q.limit(20000).then(({ data, error }) => { if (error) setErr(friendly(error)); setRows(data || []); });
  }, [ws, job?.job_number, approvedOnly, kind]);

  const table = useMemo(() => {
    const m = {};
    for (const r of rows || []) {
      const id = kind === 'employee' ? r.employee_id : r.equipment_id;
      const t = (m[id] ||= {
        id, no: kind === 'employee' ? r.employee_no : r.equipment_no,
        name: kind === 'employee' ? r.employee_name : r.equipment_description,
        cls: r.pay_class, days: {}, total: 0, jobs: new Set(),
      });
      t.days[r.work_date] = (t.days[r.work_date] || 0) + Number(r.hours);
      t.total += Number(r.hours);
      t.jobs.add(r.job_number);
    }
    return Object.values(m).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }, [rows, kind]);

  function csv() {
    download(`${kind}_hours_${ws}.csv`, toCsv(table, [
      { label: kind === 'employee' ? 'Employee' : 'Equipment', key: 'no' },
      { label: 'Name', key: 'name' },
      ...(kind === 'employee' ? [{ label: 'Class', key: 'cls' }] : []),
      ...days.map((d) => ({ label: d, get: (r) => r.days[d] || 0 })),
      { label: 'Total', key: 'total' },
      { label: 'Jobs', get: (r) => [...r.jobs].join(' ') },
    ]));
  }

  return (
    <section className="panel">
      <div className="filter-row">
        <div className="seg small">
          <button onClick={() => setWs(addDays(ws, -7))}>◀</button>
          <button onClick={() => setWs(weekStartOf(today(), weekStart))}>This week</button>
          <button onClick={() => setWs(addDays(ws, 7))}>▶</button>
        </div>
        <strong>{dayLabel(ws)} – {dayLabel(addDays(ws, 6))}</strong>
        <label className="grow">Job<JobPicker value={job} onChange={setJob} placeholder="All jobs" /></label>
        {job && <button className="btn small ghost" onClick={() => setJob(null)}>All jobs</button>}
        <label className="check"><input type="checkbox" checked={approvedOnly} onChange={(e) => setApprovedOnly(e.target.checked)} /> Approved only</label>
        <button className="btn small" disabled={!table.length} onClick={csv}>Download CSV</button>
      </div>
      {!isOffice && <p className="muted small">Showing hours on your own cards.</p>}
      <ErrorNote error={err} />
      {rows === null ? <p className="muted">Loading…</p> : table.length === 0 ? <p className="muted">No hours this week.</p> : (
        <div className="grid-scroll">
          <table className="data">
            <thead>
              <tr>
                <th className="sticky">{kind === 'employee' ? 'Employee' : 'Equipment'}</th>
                {kind === 'employee' && <th>Class</th>}
                {days.map((d) => <th key={d} className="num">{dayLabel(d)}</th>)}
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {table.map((r) => (
                <tr key={r.id}>
                  <td className="sticky"><b>{r.no}</b> {r.name}</td>
                  {kind === 'employee' && <td>{r.cls}</td>}
                  {days.map((d) => <td key={d} className="num">{hrs(r.days[d])}</td>)}
                  <td className={`num b ${kind === 'employee' && r.total > 40 ? 'over' : ''}`}>{hrs(r.total)}</td>
                </tr>
              ))}
              <tr className="subtotal">
                <td className="sticky">Total</td>
                {kind === 'employee' && <td />}
                {days.map((d) => <td key={d} className="num">{hrs(table.reduce((s, r) => s + (r.days[d] || 0), 0))}</td>)}
                <td className="num b">{hrs(table.reduce((s, r) => s + r.total, 0))}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function CostCodeProgress() {
  const [job, setJob] = useState(null);
  const [rows, setRows] = useState(null);
  const [mmr, setMmr] = useState([]);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!job) { setRows(null); return; }
    setErr('');
    Promise.all([
      db.from('v_cost_code_progress').select('*').eq('job_number', job.job_number).order('code'),
      db.from('v_phase_budget').select('*').eq('job_number', job.job_number).order('phase'),
    ]).then(([a, b]) => {
      if (a.error) setErr(friendly(a.error));
      setRows(a.data || []); setMmr(b.data || []);
    });
  }, [job?.job_number]);

  function csv() {
    download(`cost_codes_${job.job_number}.csv`, toCsv(rows, [
      { label: 'Code', key: 'code' }, { label: 'Description', key: 'description' }, { label: 'Unit', key: 'unit' },
      { label: 'Budget qty', key: 'budget_qty' }, { label: 'Qty to date', key: 'qty_to_date' }, { label: 'Qty remaining', key: 'qty_remaining' },
      { label: '% complete', key: 'pct_complete' }, { label: 'Budget hours', key: 'budget_hours' }, { label: 'Hours to date', key: 'hours_to_date' },
      { label: 'Hours remaining', key: 'hours_remaining' }, { label: 'Hours per unit', key: 'hours_per_unit' },
    ]));
  }

  return (
    <section className="panel stack">
      <div className="filter-row">
        <label className="grow">Job<JobPicker value={job} onChange={setJob} /></label>
        {rows?.length > 0 && <button className="btn small" onClick={csv}>Download CSV</button>}
      </div>
      <ErrorNote error={err} />
      {!job ? <p className="muted">Pick a job.</p> : rows === null ? <p className="muted">Loading…</p> : (
        <>
          {rows.length === 0 ? <p className="muted">No cost codes loaded and no production entered for this job yet.</p> : (
            <div className="grid-scroll">
              <table className="data">
                <thead>
                  <tr>
                    <th>Code</th><th>Description</th><th>Unit</th>
                    <th className="num">Budget qty</th><th className="num">To date</th><th className="num">Remaining</th><th>% complete</th>
                    <th className="num">Budget hrs</th><th className="num">Hrs to date</th><th className="num">Hrs left</th><th className="num">Hrs/unit</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.code}>
                      <td><b>{r.code}</b>{!r.has_budget && <span className="tag">no budget</span>}</td>
                      <td>{r.description}</td><td>{r.unit}</td>
                      <td className="num">{qty(r.budget_qty)}</td><td className="num">{qty(r.qty_to_date)}</td>
                      <td className={`num ${r.qty_remaining < 0 ? 'over' : ''}`}>{qty(r.qty_remaining)}</td>
                      <td><Bar pct={r.pct_complete} /></td>
                      <td className="num">{qty(r.budget_hours)}</td><td className="num">{qty(r.hours_to_date)}</td>
                      <td className={`num ${r.hours_remaining < 0 ? 'over' : ''}`}>{qty(r.hours_remaining)}</td>
                      <td className="num">{r.hours_per_unit ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {mmr.length > 0 && (
            <>
              <h3>Monday Morning Report phases <small className="muted">report of {mmr[0].report_date}</small></h3>
              <table className="data">
                <thead><tr><th>Phase</th><th>Unit</th><th className="num">Budget</th><th className="num">Used</th><th className="num">Remaining</th></tr></thead>
                <tbody>
                  {mmr.map((p, i) => (
                    <tr key={i}><td>{p.phase}</td><td>{p.unit}</td><td className="num">{qty(p.budget)}</td><td className="num">{qty(p.used)}</td>
                      <td className={`num ${p.remain < 0 ? 'over' : ''}`}>{qty(p.remain)}</td></tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </>
      )}
    </section>
  );
}

function Bar({ pct }) {
  if (pct == null) return null;
  const w = Math.max(0, Math.min(100, Number(pct)));
  return <div className="bar" title={`${pct}%`}><span style={{ width: `${w}%` }} className={pct > 100 ? 'over' : ''} /><em>{pct}%</em></div>;
}

function DailyPdf() {
  const [job, setJob] = useState(null);
  const [date, setDate] = useState(today());
  const [cards, setCards] = useState(null);
  const [sel, setSel] = useState(new Set());
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [pdfOut, setPdfOut] = useState(null);

  useEffect(() => {
    setErr('');
    let q = db.from('time_card').select('id,job_number,job_name,foreman_name,shift,status').eq('work_date', date).order('job_number').order('foreman_name');
    if (job) q = q.eq('job_number', job.job_number);
    q.then(({ data, error }) => {
      if (error) setErr(friendly(error));
      setCards(data || []);
      setSel(new Set((data || []).filter((c) => c.status !== 'rejected').map((c) => c.id)));
    });
  }, [job?.job_number, date]);

  async function make() {
    setBusy(true); setErr(''); setPdfOut(null);
    try {
      const fulls = [];
      for (const id of sel) fulls.push(await loadCard(id));
      const [pcs, qs] = await Promise.all([
        db.from('pay_class').select('id,code').then(must),
        db.from('signoff_question').select('id,prompt').eq('active', true).order('sort').then(must),
      ]);
      const doc = dailyReportPdf(fulls.filter(Boolean), { payClasses: pcs, questions: qs });
      setPdfOut(showPdf(doc, `daily_report_${job ? job.job_number + '_' : ''}${date}.pdf`));
    } catch (e) { setErr(friendly(e)); }
    setBusy(false);
  }

  return (
    <section className="panel stack">
      <div className="filter-row">
        <label>Date<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="grow">Job (optional)<JobPicker value={job} onChange={setJob} placeholder="All jobs" /></label>
        {job && <button className="btn small ghost" onClick={() => setJob(null)}>All jobs</button>}
      </div>
      <ErrorNote error={err} />
      {cards === null ? <p className="muted">Loading…</p> : cards.length === 0 ? <p className="muted">No cards on that date.</p> : (
        <ul className="list pick">
          {cards.map((c) => (
            <li key={c.id}>
              <label className="radio-row">
                <input type="checkbox" checked={sel.has(c.id)} onChange={() => setSel((s) => { const n = new Set(s); n.has(c.id) ? n.delete(c.id) : n.add(c.id); return n; })} />
                <span><b>{c.job_number}</b> {c.job_name} · {c.foreman_name}{c.shift > 1 ? ` · shift ${c.shift}` : ''}</span>
                <span className={`status s-${c.status}`}>{c.status.replace(/_/g, ' ')}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <button className="btn primary" disabled={busy || sel.size === 0} onClick={make}>{busy ? 'Building…' : `Make PDF (${sel.size} card${sel.size === 1 ? '' : 's'})`}</button>
      <PdfReady pdf={pdfOut} onClose={() => setPdfOut(null)} />
    </section>
  );
}
