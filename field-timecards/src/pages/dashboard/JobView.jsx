import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { db } from '../../lib/supabase.js';
import { today, niceDate } from '../../lib/dates.js';
import { toCsv, download } from '../../lib/csv.js';
import { useLoad, ErrorNote } from '../../components/ui.jsx';
import { fetchAll, n2 } from '../reports/kit.jsx';
import { Spinner } from '../../components/hj/Feedback.jsx';

const norm = (s) => String(s || '').toLowerCase();

/*
 * Hours and quantities by job and cost code for a date range (rejected cards left out).
 * The Dashboard strip supplies the filters: tagJobs (Set of job numbers, or null for every job),
 * search (job, job name or cost code), view ('total' = jobs closed with sums, 'detail' = every job open)
 * and runKey (bumped by RUN REPORT to reload).
 */
export default function JobView({ weekStart, tagJobs = null, search = '', view = 'total', runKey = 0, onStatus }) {
  const [from, setFrom] = useState(weekStart);
  const [to, setTo] = useState(today());
  const q = search;
  const [open, setOpen] = useState({});

  const prod = useLoad(() => fetchAll(() => db.from('v_production')
    .select('job_number,job_name,card_id,code,description,unit,quantity,labor_hours,equipment_hours')
    .gte('work_date', from).lte('work_date', to).neq('status', 'rejected')
    .order('job_number').order('code')), [from, to, runKey]);

  const jobs = useMemo(() => {
    const s = norm(q.trim());
    const byJob = new Map();
    for (const r of prod.data || []) {
      if (tagJobs && !tagJobs.has(r.job_number)) continue;
      const jobHit = !s || norm(r.job_number).includes(s) || norm(r.job_name).includes(s);
      const codeHit = !s || norm(r.code).includes(s) || norm(r.description).includes(s);
      if (!jobHit && !codeHit) continue;
      let j = byJob.get(r.job_number);
      if (!j) byJob.set(r.job_number, (j = { job_number: r.job_number, job_name: r.job_name, cards: new Set(), codes: new Map(), labor: 0, equip: 0 }));
      j.cards.add(r.card_id);
      j.labor += Number(r.labor_hours || 0);
      j.equip += Number(r.equipment_hours || 0);
      const k = `${r.code}|${r.unit || ''}`;
      let c = j.codes.get(k);
      if (!c) j.codes.set(k, (c = { code: r.code, description: r.description, unit: r.unit, quantity: 0, hasQty: false, labor: 0, equip: 0 }));
      if (r.quantity != null) { c.quantity += Number(r.quantity); c.hasQty = true; }
      c.labor += Number(r.labor_hours || 0);
      c.equip += Number(r.equipment_hours || 0);
    }
    return [...byJob.values()].map((j) => ({ ...j, codes: [...j.codes.values()].sort((a, b) => a.code.localeCompare(b.code)) }));
  }, [prod.data, tagJobs, q]);

  // Detail view, a search or a short list opens every job; otherwise each job starts closed.
  const autoOpen = view === 'detail' || q.trim() !== '' || jobs.length <= 4;
  const isOpen = (jn) => open[jn] ?? autoOpen;
  useEffect(() => setOpen({}), [q, tagJobs, from, to, view]);

  // Tell the Dashboard when a run's data is back (it shows a spinner and the "Last run" stamp).
  useEffect(() => { onStatus?.({ loading: prod.loading, jobs: jobs.length }); }, [prod.loading, jobs.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const totals = jobs.reduce((t, j) => ({ labor: t.labor + j.labor, equip: t.equip + j.equip, cards: t.cards + j.cards.size }), { labor: 0, equip: 0, cards: 0 });

  function csv() {
    const rows = jobs.flatMap((j) => j.codes.map((c) => ({ ...c, job_number: j.job_number, job_name: j.job_name })));
    download(`job_view_${from}_${to}.csv`, toCsv(rows, [
      { label: 'Job', key: 'job_number' }, { label: 'Job name', key: 'job_name' }, { label: 'Cost code', key: 'code' }, { label: 'Description', key: 'description' },
      { label: 'Quantity', get: (c) => (c.hasQty ? c.quantity : '') }, { label: 'Unit', key: 'unit' }, { label: 'Labor hours', key: 'labor' }, { label: 'Equipment hours', key: 'equip' },
    ]));
  }

  return (
    <section className="panel stack job-view" data-testid="job-view">
      <div className="sub-head">
        <h3>Hours and quantities by job</h3>
        <button className="btn small" onClick={csv} disabled={!jobs.length}>CSV</button>
      </div>
      <div className="filter-row">
        <label>From<input type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
        <label>To<input type="date" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
      </div>
      <ErrorNote error={prod.error} />
      {prod.loading ? <Spinner /> : jobs.length === 0 ? (
        <p className="muted">No time card hours {q || tagJobs ? 'match these filters' : 'in these dates'} ({niceDate(from)} to {niceDate(to)}).</p>
      ) : (
        <>
          <p className="small muted">{jobs.length} job{jobs.length === 1 ? '' : 's'} · {totals.cards} card{totals.cards === 1 ? '' : 's'} · {n2(totals.labor)} labor h · {n2(totals.equip)} equipment h · rejected cards left out</p>
          <div className="job-list">
            {jobs.map((j) => (
              <div key={j.job_number} className="job-block">
                <button className="group-head" aria-expanded={isOpen(j.job_number)} onClick={() => setOpen({ ...open, [j.job_number]: !isOpen(j.job_number) })}>
                  <span className="caret">{isOpen(j.job_number) ? '▾' : '▸'}</span>
                  <b>{j.job_number}</b> <span className="job-name">{j.job_name}</span>
                  <span className="job-sums small">{n2(j.labor)} labor h · {n2(j.equip)} equip h · {j.cards.size} card{j.cards.size === 1 ? '' : 's'}</span>
                </button>
                {isOpen(j.job_number) && (
                  <div className="grid-scroll">
                    <table className="data small">
                      <thead><tr><th>Cost code</th><th>Description</th><th className="num">Quantity</th><th>Unit</th><th className="num">Labor h</th><th className="num">Equip h</th><th className="num">Units / labor h</th></tr></thead>
                      <tbody>{j.codes.map((c) => (
                        <tr key={`${c.code}|${c.unit}`}>
                          <td>{c.code}</td><td>{c.description}</td>
                          <td className="num">{c.hasQty ? n2(c.quantity) : ''}</td><td>{c.unit}</td>
                          <td className="num">{n2(c.labor)}</td><td className="num">{n2(c.equip)}</td>
                          <td className="num">{c.hasQty && c.labor ? n2(c.quantity / c.labor) : ''}</td>
                        </tr>
                      ))}</tbody>
                    </table>
                    <Link className="small" to={`/reports/job-summary?job=${encodeURIComponent(j.job_number)}`}>Full job summary</Link>
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
