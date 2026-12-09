import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { db, must } from '../../lib/supabase.js';
import { today, niceDate } from '../../lib/dates.js';
import { toCsv, download } from '../../lib/csv.js';
import { useLoad, ErrorNote } from '../../components/ui.jsx';
import { fetchAll, n2 } from '../reports/kit.jsx';
import { Spinner } from '../../components/hj/Feedback.jsx';

const norm = (s) => String(s || '').toLowerCase();

// Hours and quantities by job and cost code for a date range (rejected cards left out).
export default function JobView({ weekStart }) {
  const [from, setFrom] = useState(weekStart);
  const [to, setTo] = useState(today());
  const [tagId, setTagId] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState({});

  const tags = useLoad(async () => must(await db.from('tag').select('id,name').eq('active', true).in('applies_to', ['any', 'job']).order('name')), []);
  const tagJobs = useLoad(async () => (tagId ? new Set(must(await db.from('job_tag').select('job_number').eq('tag_id', tagId)).map((r) => r.job_number)) : null), [tagId]);
  const prod = useLoad(() => fetchAll(() => db.from('v_production')
    .select('job_number,job_name,card_id,code,description,unit,quantity,labor_hours,equipment_hours')
    .gte('work_date', from).lte('work_date', to).neq('status', 'rejected')
    .order('job_number').order('code')), [from, to]);

  const jobs = useMemo(() => {
    const s = norm(q.trim());
    const byJob = new Map();
    for (const r of prod.data || []) {
      if (tagJobs.data && !tagJobs.data.has(r.job_number)) continue;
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
  }, [prod.data, tagJobs.data, q]);

  // A search or a short list opens every job; otherwise each job starts closed.
  const autoOpen = q.trim() !== '' || jobs.length <= 4;
  const isOpen = (jn) => open[jn] ?? autoOpen;
  useEffect(() => setOpen({}), [q, tagId, from, to]);

  const totals = jobs.reduce((t, j) => ({ labor: t.labor + j.labor, equip: t.equip + j.equip, cards: t.cards + j.cards.size }), { labor: 0, equip: 0, cards: 0 });

  function csv() {
    const rows = jobs.flatMap((j) => j.codes.map((c) => ({ ...c, job_number: j.job_number, job_name: j.job_name })));
    download(`job_view_${from}_${to}.csv`, toCsv(rows, [
      { label: 'Job', key: 'job_number' }, { label: 'Job name', key: 'job_name' }, { label: 'Cost code', key: 'code' }, { label: 'Description', key: 'description' },
      { label: 'Quantity', get: (c) => (c.hasQty ? c.quantity : '') }, { label: 'Unit', key: 'unit' }, { label: 'Labor hours', key: 'labor' }, { label: 'Equipment hours', key: 'equip' },
    ]));
  }

  return (
    <section className="panel stack job-view">
      <div className="sub-head">
        <h3>Labor and equipment hours and quantities by job and cost code</h3>
        <button className="btn small" onClick={csv} disabled={!jobs.length}>CSV</button>
      </div>
      <div className="filter-row">
        <label>From<input type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
        <label>To<input type="date" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
        <label>Job tag
          <select value={tagId} onChange={(e) => setTagId(e.target.value)}>
            <option value="">All jobs</option>
            {(tags.data || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        <label className="grow">Search<input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Job number, job name or cost code" /></label>
      </div>
      <ErrorNote error={prod.error || tags.error || tagJobs.error} />
      {prod.loading ? <Spinner /> : jobs.length === 0 ? (
        <p className="muted">No time card hours {q || tagId ? 'match these filters' : 'in these dates'} ({niceDate(from)} to {niceDate(to)}).</p>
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
