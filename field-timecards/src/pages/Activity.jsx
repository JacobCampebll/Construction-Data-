import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { db, friendly } from '../lib/supabase.js';
import { today, addDays, niceTime, niceDate, easternMidnight } from '../lib/dates.js';
import { describe, changes, TABLE_LABEL, tableLabel } from '../lib/audit.js';
import { toCsv, download } from '../lib/csv.js';
import { JobPicker, ErrorNote } from '../components/ui.jsx';
import { lookupCards, cardLabel, CardRef } from '../lib/cardLinks.jsx';
import { Spinner } from '../components/hj/Feedback.jsx';
import { actorName } from '../lib/people.js';

const PAGE = 200;
const AREAS = [
  ['', 'Everything'],
  ['cards', 'Time cards (all parts)'],
  ['status', 'Status changes only'],
  ['setup', 'Setup and lists'],
  ['payroll_batch', 'Payroll'],
];
const CARD_TABLES = ['time_card', 'card_cost_code', 'card_employee', 'card_equipment', 'card_hours', 'card_material', 'card_sub', 'card_photo', 'card_signoff'];
const SETUP_TABLES = ['app_user', 'employee', 'equipment', 'pay_class', 'vendor', 'material', 'cost_code', 'hour_code', 'setting', 'signoff_question', 'tag', 'cost_code_tag', 'job_tag'];

export default function Activity() {
  const [from, setFrom] = useState(addDays(today(), -6));
  const [to, setTo] = useState(today());
  const [who, setWho] = useState('');
  const [job, setJob] = useState(null);
  const [area, setArea] = useState('');
  const [rows, setRows] = useState(null);
  const [cards, setCards] = useState({});
  const [more, setMore] = useState(false);
  const [err, setErr] = useState('');

  async function load(offset = 0) {
    setErr('');
    let q = db.from('audit_log').select('*')
      .gte('at', easternMidnight(from)).lt('at', easternMidnight(addDays(to, 1)))
      .order('at', { ascending: false }).range(offset, offset + PAGE - 1);
    if (who.trim()) q = q.ilike('actor', `%${who.trim().replace(/[%,()]/g, ' ')}%`);
    if (area === 'cards') q = q.in('table_name', CARD_TABLES);
    if (area === 'status') q = q.eq('table_name', 'time_card').eq('action', 'update');
    if (area === 'setup') q = q.in('table_name', SETUP_TABLES);
    if (area === 'payroll_batch') q = q.eq('table_name', 'payroll_batch');
    if (job) {
      const { data: ids, error } = await db.from('time_card').select('id').eq('job_number', job.job_number);
      if (error) { setErr(friendly(error)); return; }
      if (!ids.length) { setRows([]); setMore(false); return; }
      q = q.in('card_id', ids.map((c) => c.id));
    }
    const { data, error } = await q;
    if (error) { setErr(friendly(error)); setRows((r) => r || []); return; }
    let list = data;
    if (area === 'status') list = list.filter((r) => r.before?.status !== r.after?.status);
    setRows((r) => (offset ? [...(r || []), ...list] : list));
    setMore(data.length === PAGE);
    const found = await lookupCards(list, cards);
    if (Object.keys(found).length) setCards((m) => ({ ...m, ...found }));
  }

  useEffect(() => { setRows(null); load(0); }, [from, to, job?.job_number, area]);

  const cardText = (r) => {
    const c = cards[r.card_id] || (r.table_name === 'time_card' ? (r.after || r.before) : null);
    const label = cardLabel(c);
    return cards[r.card_id]?.deleted ? `${label ? `${label} ` : ''}(deleted)` : label;
  };

  function csv() {
    download(`activity_${from}_${to}.csv`, toCsv(rows || [], [
      { label: 'When', get: (r) => niceTime(r.at) },
      { label: 'Who', get: (r) => actorName(r.actor) },
      { label: 'What', get: describe },
      { label: 'Card', get: cardText },
      { label: 'Change', get: (r) => changes(r).join('; ') },
    ]));
  }

  return (
    <div className="page">
      <div className="page-head"><h1>Activity</h1></div>
      <section className="panel stack">
        <div className="filter-row">
          <label>From<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label>To<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          <label>Area
            <select value={area} onChange={(e) => setArea(e.target.value)}>
              {AREAS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          <label>Who<input value={who} placeholder="name or email" onChange={(e) => setWho(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && load(0)} onBlur={() => load(0)} /></label>
          <label className="grow">Job<JobPicker value={job} onChange={setJob} placeholder="All jobs" /></label>
          {job && <button className="btn small ghost" onClick={() => setJob(null)}>All jobs</button>}
          <button className="btn small" disabled={!rows?.length} onClick={csv}>CSV</button>
        </div>
        <ErrorNote error={err} />
        {rows === null ? <Spinner /> : rows.length === 0 ? <p className="muted">No activity for these filters.</p> : (
          <div className="grid-scroll">
            <table className="data history">
              <thead><tr><th>When</th><th>Who</th><th>What</th><th>Card</th><th>Change</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="nowrap">{niceTime(r.at)}</td>
                    <td>{actorName(r.actor)}</td>
                    <td>{describe(r)}</td>
                    <td>{r.card_id ? <CardRef id={r.card_id} card={cards[r.card_id]} text={cardText(r)} /> : <span className="muted">{TABLE_LABEL[r.table_name] ? '' : tableLabel(r.table_name)}</span>}</td>
                    <td className="small">{changes(r).slice(0, 8).map((c, i) => <div key={i}>{c}</div>)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {more && <button className="btn" onClick={() => load(rows.length)}>Load more</button>}
      </section>
    </div>
  );
}
