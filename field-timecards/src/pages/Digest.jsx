import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { db, must, friendly } from '../lib/supabase.js';
import { today, addDays, niceDate } from '../lib/dates.js';
import { digestPdf, showPdf } from '../lib/pdf.js';
import { STATUS_TEXT } from '../lib/status.js';
import { Status, ErrorNote, PdfReady } from '../components/ui.jsx';
import { n2, sum } from './reports/kit.jsx';
import { Spinner } from '../components/hj/Feedback.jsx';

// Everything that happened on one day, across all jobs.
export default function Digest() {
  const [params, setParams] = useSearchParams();
  const date = params.get('d') || addDays(today(), -1);
  const setDate = (d) => setParams({ d });
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [pdf, setPdf] = useState(null);

  useEffect(() => {
    setData(null); setErr('');
    const on = (t, cols = '*') => db.from(t).select(cols).eq('work_date', date).limit(5000);
    Promise.all([
      on('v_card_summary').order('job_number'),
      on('v_production').order('job_number').order('code'),
      on('v_material_detail').order('job_number'),
      on('v_sub_detail').order('job_number'),
      on('v_schedule_status').order('foreman_name'),
    ]).then((rs) => {
      const [cards, prod, mats, subs, sched] = rs.map(must);
      setData({ date, cards, prod, mats, subs, missing: sched.filter((r) => r.card_count === 0) });
    }).catch((e) => setErr(friendly(e)));
  }, [date]);

  function mail() {
    const lines = [`Daily digest for ${niceDate(date)}`, ''];
    lines.push(`${data.cards.length} card(s), ${n2(sum(data.cards, 'labor_hours'))} labor hours, ${n2(sum(data.cards, 'equipment_hours'))} equipment hours.`);
    if (data.missing.length) lines.push(`No card from: ${data.missing.map((m) => m.foreman_name).join(', ')}.`);
    lines.push('');
    for (const c of data.cards) lines.push(`${c.job_number} ${c.job_name || ''} - ${c.foreman_name} - ${STATUS_TEXT[c.status] || c.status} - ${n2(c.labor_hours)} h`);
    lines.push('', `Full digest: ${window.location.origin}/digest?d=${date}`);
    window.location.href = `mailto:?subject=${encodeURIComponent(`Daily digest ${niceDate(date)}`)}&body=${encodeURIComponent(lines.join('\n'))}`;
  }

  const jobs = data ? Object.entries(data.cards.reduce((m, c) => ((m[c.job_number] ||= []).push(c), m), {})) : [];

  return (
    <div className="page">
      <div className="page-head">
        <h1>Daily digest</h1>
        <div className="actions">
          <button className="btn" onClick={() => setDate(addDays(date, -1))}>‹ Prev</button>
          <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
          <button className="btn" onClick={() => setDate(addDays(date, 1))} disabled={date >= today()}>Next ›</button>
        </div>
      </div>
      <ErrorNote error={err} />
      {!data ? !err && <Spinner /> : (
        <>
          <div className="actions">
            <button className="btn primary" onClick={() => setPdf(showPdf(digestPdf(data), `digest_${date}.pdf`))}>PDF</button>
            <button className="btn" onClick={() => window.print()}>Print</button>
            <button className="btn" onClick={mail}>Email summary</button>
          </div>
          {pdf && <PdfReady pdf={pdf} onClose={() => setPdf(null)} />}
          <div className="stats">
            <div className="stat"><b>{data.cards.length}</b><span>Cards</span></div>
            <div className="stat"><b>{jobs.length}</b><span>Jobs</span></div>
            <div className="stat"><b>{n2(sum(data.cards, 'labor_hours'))}</b><span>Labor hours</span></div>
            <div className="stat"><b>{n2(sum(data.cards, 'equipment_hours'))}</b><span>Equipment hours</span></div>
            <div className={`stat${data.missing.length ? ' bad' : ''}`}><b>{data.missing.length}</b><span>Scheduled, no card</span></div>
            <div className="stat"><b>{sum(data.cards, 'photo_count')}</b><span>Photos</span></div>
          </div>

          {data.missing.length > 0 && (
            <section className="panel">
              <h2>Scheduled with no card</h2>
              <ul className="list">{data.missing.map((m) => (
                <li key={m.foreman_key}><div><b>{m.foreman_name}</b> <span className="small muted">{m.superintendent_code} · {m.scheduled_job_numbers?.length ? m.scheduled_job_numbers.join(', ') : m.scheduled_jobs}</span></div>
                  <Link className="btn small" to={`/new?date=${date}&foreman=${encodeURIComponent(m.foreman_key)}`}>Start card</Link></li>
              ))}</ul>
            </section>
          )}

          {jobs.length === 0 && <section className="panel"><p className="muted">No time cards for {niceDate(date)}.</p></section>}
          {jobs.map(([job, cards]) => {
            const prod = data.prod.filter((p) => p.job_number === job);
            const mats = data.mats.filter((m) => m.job_number === job);
            const subs = data.subs.filter((s) => s.job_number === job);
            return (
              <section key={job} className="panel stack">
                <h2>{job} <span className="muted">{cards[0].job_name}</span></h2>
                <table className="data">
                  <thead><tr><th>Foreman</th><th>Status</th><th className="num">Crew</th><th className="num">Labor h</th><th className="num">Equip h</th><th className="num">Photos</th><th>Sign-offs</th></tr></thead>
                  <tbody>{cards.map((c) => (
                    <tr key={c.id}>
                      <td><Link to={`/card/${c.id}`}>{c.foreman_name}</Link>{c.shift > 1 ? ` (shift ${c.shift})` : ''}</td>
                      <td><Status value={c.status} /></td>
                      <td className="num">{c.crew_count}</td><td className="num">{n2(c.labor_hours)}</td><td className="num">{n2(c.equipment_hours)}</td>
                      <td className="num">{c.photo_count ? <Link to={`/files?job=${job}`}>{c.photo_count}</Link> : 0}</td>
                      <td>{c.signoffs_no > 0 && <span className="tag bad-tag">{c.signoffs_no} no</span>} {c.signoffs_missing > 0 && <span className="tag warn">{c.signoffs_missing} missing</span>}</td>
                    </tr>
                  ))}</tbody>
                </table>
                {prod.length > 0 && (
                  <table className="data">
                    <thead><tr><th>Cost code</th><th>Description</th><th className="num">Qty</th><th>Unit</th><th className="num">Labor h</th><th className="num">Units / labor h</th></tr></thead>
                    <tbody>{prod.map((p) => <tr key={p.id}><td>{p.code}</td><td>{p.description}</td><td className="num">{p.quantity ?? ''}</td><td>{p.unit}</td><td className="num">{n2(p.labor_hours)}</td><td className="num">{p.units_per_labor_hour ?? ''}</td></tr>)}</tbody>
                  </table>
                )}
                {mats.length > 0 && <p className="small"><b>Materials:</b> {mats.map((m) => `${m.item || m.material_code} ${m.quantity ?? ''} ${m.unit || ''}${m.vendor ? ` (${m.vendor})` : ''}`).join('; ')}</p>}
                {subs.length > 0 && <p className="small"><b>Subs:</b> {subs.map((s) => `${s.subcontractor}${s.description ? ` - ${s.description}` : ''}${s.hours ? `, ${s.hours} h` : ''}`).join('; ')}</p>}
                {cards.filter((c) => c.diary).map((c) => <p key={c.id} className="small"><b>{c.foreman_name}:</b> {c.diary}</p>)}
              </section>
            );
          })}
        </>
      )}
    </div>
  );
}
