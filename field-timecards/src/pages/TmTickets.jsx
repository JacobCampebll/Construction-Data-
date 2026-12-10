import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { db, must, friendly } from '../lib/supabase.js';
import { niceDate, today, addDays } from '../lib/dates.js';
import { tmTicketPdf, showPdf } from '../lib/pdf.js';
import { JobPicker, ListPicker, ErrorNote, Modal, PdfReady, useLoad } from '../components/ui.jsx';
import { LINE_TYPES, money } from './ChangeOrders.jsx';
import { Spinner } from '../components/hj/Feedback.jsx';

// T&M tickets: one job and date, priced from a T&M rate sheet with markup (office only).
const TK_STATUS = { draft: 'Draft', signed: 'Signed', void: 'Void' };
const n = (v) => (v == null || v === '' ? '' : Number(v).toLocaleString('en-US', { maximumFractionDigits: 3 }));

export default function TmTickets() {
  const { id } = useParams();
  return id ? <Ticket id={id} /> : <TicketList />;
}

// Totals per line type, with the markup the view already worked out.
export function ticketTotals(lines) {
  const rows = LINE_TYPES.map(([k, label]) => {
    const ls = lines.filter((l) => l.line_type === k);
    const amount = ls.reduce((s, l) => s + Number(l.amount || 0), 0);
    const markup = ls.reduce((s, l) => s + Number(l.markup || 0), 0);
    return { key: k, label, count: ls.length, amount, pct: ls[0] ? Number(ls[0].markup_pct || 0) : 0, markup, total: amount + markup, missing: ls.filter((l) => l.price_missing).length };
  });
  return { rows, total: rows.reduce((s, r) => s + r.total, 0), missing: rows.reduce((s, r) => s + r.missing, 0) };
}

function TicketList() {
  const nav = useNavigate();
  const [job, setJob] = useState(null);
  const [from, setFrom] = useState(addDays(today(), -30));
  const [to, setTo] = useState(today());
  const [adding, setAdding] = useState(false);
  const data = useLoad(async () => {
    let q = db.from('tm_ticket').select('*, change_order(co_number,title)').gte('work_date', from).lte('work_date', to)
      .order('work_date', { ascending: false }).order('ticket_number').limit(1000);
    if (job) q = q.eq('job_number', job.job_number);
    const tks = must(await q);
    const ids = tks.map((t) => t.id);
    const lines = ids.length ? must(await db.from('v_tm_ticket_lines').select('ticket_id,total,price_missing').in('ticket_id', ids).limit(20000)) : [];
    const tot = {};
    for (const l of lines) {
      const t = (tot[l.ticket_id] ||= { total: 0, lines: 0, missing: 0 });
      t.total += Number(l.total || 0); t.lines += 1; if (l.price_missing) t.missing += 1;
    }
    return tks.map((t) => ({ ...t, ...(tot[t.id] || { total: 0, lines: 0, missing: 0 }) }));
  }, [job?.job_number, from, to]);

  return (
    <div className="page">
      <div className="page-head">
        <h1>T&M tickets</h1>
        <div className="actions">
          <Link className="btn" to="/tm-rates">T&M rates</Link>
          <button className="btn primary" onClick={() => setAdding(true)}>+ New T&M ticket</button>
        </div>
      </div>
      <section className="panel stack">
        <div className="filter-row">
          <label className="grow">Job<JobPicker value={job} onChange={setJob} placeholder="All jobs" /></label>
          {job && <button className="btn small ghost" onClick={() => setJob(null)}>All jobs</button>}
          <label>From<input type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
          <label>To<input type="date" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
        </div>
        <p className="small muted">A T&M ticket is the daily extra-work ticket the customer signs. Labor and equipment are priced from the T&M rate sheet (the ticket's, else its change order's, else the default), with markup.</p>
        <ErrorNote error={data.error} />
        {data.loading ? <Spinner /> : (data.data || []).length === 0 ? <p className="muted">No T&M tickets for these dates.</p> : (
          <div className="grid-scroll">
            <table className="data">
              <thead><tr><th>Date</th><th>Job</th><th>Ticket</th><th>Change order</th><th>Customer rep</th><th>Status</th><th className="num">Lines</th><th className="num">Total</th><th /></tr></thead>
              <tbody>{data.data.map((t) => (
                <tr key={t.id} className={t.status === 'void' ? 'dim' : ''}>
                  <td>{niceDate(t.work_date)}</td><td>{t.job_number}</td><td><b>{t.ticket_number}</b></td>
                  <td>{t.change_order ? `${t.change_order.co_number} ${t.change_order.title}` : <span className="muted">none</span>}</td>
                  <td>{t.customer_rep || ''}</td>
                  <td><span className={`tag ${t.status === 'signed' ? 'ok-tag' : ''}`}>{TK_STATUS[t.status]}</span></td>
                  <td className="num">{t.lines}{t.missing > 0 && <span className="tag bad-tag" title="Lines with no rate">{t.missing} unpriced</span>}</td>
                  <td className="num">{money(t.total)}</td>
                  <td><Link className="btn small" to={`/tm-tickets/${t.id}`}>Open</Link></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>
      {adding && <EditTicket ticket={{ job_number: job?.job_number, job_name: job?.job_name }} onClose={() => setAdding(false)} onSaved={(t) => nav(`/tm-tickets/${t.id}`)} />}
    </div>
  );
}

// Lines from the time cards on the ticket's job and date. With a change order, only the
// work charged to it; without one, all of that day's work on the job.
async function linesFromCards(t) {
  const cards = must(await db.from('time_card').select('id,status').eq('job_number', t.job_number).eq('work_date', t.work_date).neq('status', 'rejected'));
  if (!cards.length) return [];
  const ids = cards.map((c) => c.id);
  const ccs = must(await db.from('card_cost_code').select('id,code,change_order_id').in('card_id', ids));
  const ccBy = Object.fromEntries(ccs.map((c) => [c.id, c]));
  const onTicket = (ccId, own) => !t.change_order_id || (own || ccBy[ccId]?.change_order_id) === t.change_order_id;

  const hours = must(await db.from('v_hours_cost').select('card_id,row_type,card_cost_code_id,employee_id,equipment_id,pay_class,hours').in('card_id', ids));
  const classes = must(await db.from('pay_class').select('id,code'));
  const classId = Object.fromEntries(classes.map((c) => [c.code, c.id]));
  const out = {};
  for (const h of hours) {
    if (!onTicket(h.card_cost_code_id)) continue;
    const key = h.row_type === 'employee' ? `l|${h.employee_id}|${h.pay_class}` : `e|${h.equipment_id}`;
    const l = (out[key] ||= h.row_type === 'employee'
      ? { line_type: 'labor', employee_id: h.employee_id, pay_class_id: classId[h.pay_class] || null, quantity: 0, unit: 'HR', from_card_id: h.card_id, codes: new Set() }
      : { line_type: 'equipment', equipment_id: h.equipment_id, quantity: 0, unit: 'HR', from_card_id: h.card_id, codes: new Set() });
    l.quantity += Number(h.hours);
    l.codes.add(ccBy[h.card_cost_code_id]?.code);
  }
  const lines = Object.values(out).map(({ codes, ...l }) => ({ ...l, cost_code: [...codes].filter(Boolean).join(', ') || null }));

  const [mats, subs] = await Promise.all([
    db.from('card_material').select('id,card_id,item,quantity,unit,card_cost_code_id,change_order_id').in('card_id', ids).then(must),
    db.from('card_sub').select('id,card_id,sub_name,description,quantity,unit,card_cost_code_id,change_order_id').in('card_id', ids).then(must),
  ]);
  const srcIds = [...mats, ...subs].map((x) => x.id);
  const prices = srcIds.length ? must(await db.from('co_price').select('source_id,unit_price').in('source_id', srcIds)) : [];
  const price = Object.fromEntries(prices.map((p) => [p.source_id, p.unit_price]));
  for (const m of mats) {
    if (!onTicket(m.card_cost_code_id, m.change_order_id)) continue;
    lines.push({ line_type: 'material', description: m.item, quantity: Number(m.quantity || 0), unit: m.unit, unit_price: price[m.id] ?? null, cost_code: ccBy[m.card_cost_code_id]?.code || null, from_card_id: m.card_id });
  }
  for (const s of subs) {
    if (!onTicket(s.card_cost_code_id, s.change_order_id)) continue;
    lines.push({ line_type: 'sub', description: [s.sub_name, s.description].filter(Boolean).join(' - '), quantity: Number(s.quantity || 0), unit: s.unit, unit_price: price[s.id] ?? null, cost_code: ccBy[s.card_cost_code_id]?.code || null, from_card_id: s.card_id });
  }
  return lines.map((l, i) => ({ ...l, ticket_id: t.id, sort: i + 1 }));
}

async function fillFromCards(t, replace) {
  if (replace) must(await db.from('tm_ticket_line').delete().eq('ticket_id', t.id).not('from_card_id', 'is', null));
  const lines = await linesFromCards(t);
  if (lines.length) must(await db.from('tm_ticket_line').insert(lines));
  return lines.length;
}

function EditTicket({ ticket, onClose, onSaved }) {
  const isNew = !ticket.id;
  const [job, setJob] = useState(ticket.job_number ? { job_number: ticket.job_number, job_name: ticket.job_name || '' } : null);
  const [v, setV] = useState({
    ticket_number: ticket.ticket_number || '', work_date: ticket.work_date || today(), change_order_id: ticket.change_order_id || '',
    tm_sheet_id: ticket.tm_sheet_id || '', customer_rep: ticket.customer_rep || '', description: ticket.description || '', note: ticket.note || '', status: ticket.status || 'draft',
  });
  const [fill, setFill] = useState(true);
  const [cos, setCos] = useState([]);
  const [sheets, setSheets] = useState([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { db.from('tm_rate_sheet').select('id,name,is_default').eq('active', true).order('name').then(({ data }) => setSheets(data || [])); }, []);
  useEffect(() => {
    if (!job) { setCos([]); return; }
    db.from('change_order').select('id,co_number,title,status').eq('job_number', job.job_number).neq('status', 'void').order('co_number').then(({ data }) => setCos(data || []));
    if (isNew) {
      db.from('tm_ticket').select('ticket_number').eq('job_number', job.job_number).then(({ data }) => {
        const nums = (data || []).map((r) => parseInt(r.ticket_number, 10)).filter((x) => !Number.isNaN(x));
        setV((x) => ({ ...x, ticket_number: String((nums.length ? Math.max(...nums) : 0) + 1) }));
      });
    }
  }, [job?.job_number]);

  async function save() {
    setErr('');
    if (!job) return setErr('Pick a job.');
    if (!v.ticket_number.trim() || !v.work_date) return setErr('Ticket number and date are required.');
    const row = { job_number: job.job_number, ticket_number: v.ticket_number.trim(), work_date: v.work_date, change_order_id: v.change_order_id || null,
      tm_sheet_id: v.tm_sheet_id || null, customer_rep: v.customer_rep.trim() || null, description: v.description.trim() || null, note: v.note.trim() || null, status: v.status };
    setBusy(true);
    try {
      const saved = must(isNew ? await db.from('tm_ticket').insert(row).select().single() : await db.from('tm_ticket').update(row).eq('id', ticket.id).select().single());
      if (isNew && fill) await fillFromCards(saved, false);
      onSaved(saved);
    } catch (e) { setErr(/duplicate|unique/i.test(e.message) ? `Job ${job.job_number} already has ticket ${row.ticket_number}.` : friendly(e)); }
    setBusy(false);
  }

  const def = sheets.find((s) => s.is_default);
  const co = cos.find((c) => c.id === v.change_order_id);
  return (
    <Modal title={isNew ? 'New T&M ticket' : `Edit T&M ticket ${ticket.ticket_number}`} onClose={onClose}>
      <div className="stack">
        <label>Job *{isNew ? <JobPicker value={job} onChange={setJob} autoFocus={!job} /> : <input value={ticket.job_number} disabled />}</label>
        <div className="grid3">
          <label>Ticket number *<input value={v.ticket_number} onChange={(e) => setV({ ...v, ticket_number: e.target.value })} /></label>
          <label>Date *<input type="date" value={v.work_date} onChange={(e) => setV({ ...v, work_date: e.target.value })} /></label>
          <label>Status<select value={v.status} onChange={(e) => setV({ ...v, status: e.target.value })}>{Object.entries(TK_STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        </div>
        <label>Change order
          <select value={v.change_order_id} onChange={(e) => setV({ ...v, change_order_id: e.target.value })}>
            <option value="">None</option>
            {cos.map((c) => <option key={c.id} value={c.id}>{c.co_number} {c.title}{c.status !== 'open' ? ` (${c.status})` : ''}</option>)}
          </select>
        </label>
        <label>T&M rate sheet
          <select value={v.tm_sheet_id} onChange={(e) => setV({ ...v, tm_sheet_id: e.target.value })}>
            <option value="">{co ? "The change order's sheet" : def ? `Default (${def.name})` : 'Default sheet (none set yet)'}</option>
            {sheets.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label>Customer representative<input value={v.customer_rep} onChange={(e) => setV({ ...v, customer_rep: e.target.value })} placeholder="who signs for the customer" /></label>
        <label>Work done<textarea rows={3} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></label>
        {isNew && (
          <label className="check"><input type="checkbox" checked={fill} onChange={(e) => setFill(e.target.checked)} /> Fill lines from the time cards for this job and date{v.change_order_id ? ' (work charged to the change order only)' : ''}</label>
        )}
        <ErrorNote error={err} />
        <div className="actions">
          <button className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
          <button className="btn" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </Modal>
  );
}

function Ticket({ id }) {
  const nav = useNavigate();
  const [editing, setEditing] = useState(false);
  const [line, setLine] = useState(null);
  const [pdf, setPdf] = useState(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const data = useLoad(async () => {
    const t = must(await db.from('tm_ticket').select('*, change_order(id,co_number,title,customer_ref,tm_sheet_id)').eq('id', id).maybeSingle());
    if (!t) return null;
    const sheetQ = db.from('tm_rate_sheet').select('id,name,labor_markup_pct,equipment_markup_pct,material_markup_pct,sub_markup_pct');
    const sheetId = t.tm_sheet_id || t.change_order?.tm_sheet_id;
    const [lines, job, usedSheet] = await Promise.all([
      db.from('v_tm_ticket_lines').select('*').eq('ticket_id', id).order('line_type').order('sort').then(must),
      db.from('v_jobs').select('job_number,job_name').eq('job_number', t.job_number).maybeSingle().then((r) => r.data),
      (sheetId ? sheetQ.eq('id', sheetId) : sheetQ.eq('is_default', true)).maybeSingle().then((r) => r.data),
    ]);
    return { t: { ...t, job_name: job?.job_name || '' }, lines, sheet: usedSheet };
  }, [id]);

  if (data.loading) return <div className="page"><Spinner /></div>;
  if (!data.data) return <div className="page"><ErrorNote error={data.error || 'T&M ticket not found.'} /><Link to="/tm-tickets">Back to T&M tickets</Link></div>;
  const { t, lines, sheet } = data.data;
  const totals = ticketTotals(lines);

  async function refill() {
    if (!window.confirm('Replace the lines that came from time cards with fresh ones? Lines you added by hand stay.')) return;
    setErr(''); setMsg('');
    try { const k = await fillFromCards(t, true); setMsg(`${k} line${k === 1 ? '' : 's'} from time cards.`); data.reload(); } catch (e) { setErr(friendly(e)); }
  }
  async function removeLine(l) {
    if (!window.confirm('Remove this line?')) return;
    try { must(await db.from('tm_ticket_line').delete().eq('id', l.id)); data.reload(); } catch (e) { setErr(friendly(e)); }
  }
  async function removeTicket() {
    if (!window.confirm(`Delete T&M ticket ${t.ticket_number}? Its lines go with it.`)) return;
    try { must(await db.from('tm_ticket').delete().eq('id', t.id)); nav('/tm-tickets'); } catch (e) { setErr(friendly(e)); }
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1>T&M ticket {t.ticket_number} <span className="muted">· {t.job_number}</span></h1>
        <div className="actions">
          <Link className="btn" to="/tm-tickets">All tickets</Link>
          <button className="btn" onClick={() => setEditing(true)}>Edit</button>
          <button className="btn primary" onClick={() => setPdf(showPdf(tmTicketPdf({ t, lines, totals, sheet }), `TM_${t.job_number}_${t.ticket_number}.pdf`))}>Print</button>
        </div>
      </div>
      <section className="panel stack">
        <div className="kv">
          <div><span>Job</span>{t.job_number} {t.job_name}</div>
          <div><span>Date</span>{niceDate(t.work_date)}</div>
          <div><span>Status</span>{TK_STATUS[t.status]}</div>
          <div><span>Change order</span>{t.change_order ? <Link to={`/change-orders/${t.change_order.id}`}>{t.change_order.co_number} {t.change_order.title}</Link> : 'None'}</div>
          <div><span>Rate sheet</span>{sheet?.name || 'No sheet (set a default in Setup → Rates)'}</div>
          <div><span>Customer rep</span>{t.customer_rep || ''}</div>
        </div>
        {t.description && <p>{t.description}</p>}
      </section>

      <section className="panel stack">
        <div className="sub-head">
          <h2>Lines</h2>
          <div className="actions">
            <button className="btn small" onClick={refill}>Refill from time cards</button>
            <button className="btn small primary" onClick={() => setLine({ line_type: 'labor', quantity: '', unit: 'HR' })}>+ Add line</button>
          </div>
        </div>
        {msg && <p className="small">{msg}</p>}
        <ErrorNote error={err} />
        {totals.missing > 0 && <p className="small bad-text">{totals.missing} line{totals.missing === 1 ? ' has' : 's have'} no rate. Add the rate to the sheet, or type a unit price on the line.</p>}
        {lines.length === 0 ? <p className="muted">No lines yet. Refill from time cards, or add lines by hand.</p> : LINE_TYPES.map(([k, label]) => {
          const ls = lines.filter((l) => l.line_type === k);
          if (!ls.length) return null;
          const r = totals.rows.find((x) => x.key === k);
          return (
            <div key={k} className="grid-scroll">
              <h3>{label}</h3>
              <table className="data">
                <thead><tr><th>Item</th><th>Cost code</th><th className="num">Qty</th><th>Unit</th><th className="num">Rate</th><th className="num">Amount</th><th className="num">Markup</th><th className="num">Total</th><th /></tr></thead>
                <tbody>{ls.map((l) => (
                  <tr key={l.id}>
                    <td>{itemText(l)}{l.from_card_id && <Link className="small muted" to={`/card/${l.from_card_id}`}> · card</Link>}</td>
                    <td>{l.cost_code || ''}</td>
                    <td className="num">{n(l.quantity)}</td><td>{l.unit || ''}</td>
                    <td className="num">{l.rate == null ? <span className="tag bad-tag">no rate</span> : money(l.rate)}{l.rate != null && l.rate_from === 'typed' && (k === 'labor' || k === 'equipment') && <span className="small muted"> typed</span>}</td>
                    <td className="num">{money(l.amount)}</td>
                    <td className="num">{l.markup_pct ? `${Number(l.markup_pct)}%` : ''}</td>
                    <td className="num">{money(l.total)}</td>
                    <td className="nowrap"><button className="btn small" onClick={() => setLine(l)}>Edit</button> <button className="btn small ghost danger-text" onClick={() => removeLine(l)}>Remove</button></td>
                  </tr>
                ))}</tbody>
                <tfoot><tr><td colSpan={5}>{label} total</td><td className="num">{money(r.amount)}</td><td className="num">{money(r.markup)}</td><td className="num"><b>{money(r.total)}</b></td><td /></tr></tfoot>
              </table>
            </div>
          );
        })}
        {lines.length > 0 && <p className="right"><b>Ticket total {money(totals.total)}</b></p>}
      </section>
      <p><button className="btn small ghost danger-text" onClick={removeTicket}>Delete this ticket</button></p>

      {editing && <EditTicket ticket={t} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); data.reload(); }} />}
      {line && <EditLine ticketId={t.id} line={line} onClose={() => setLine(null)} onSaved={() => { setLine(null); data.reload(); }} />}
      {pdf && <PdfReady pdf={pdf} onClose={() => setPdf(null)} />}
    </div>
  );
}

export const itemText = (l) => {
  if (l.line_type === 'labor') return [l.employee_no, l.employee_name, l.pay_class && `(${l.pay_class})`, l.description].filter(Boolean).join(' ') || 'Labor';
  if (l.line_type === 'equipment') return [l.equipment_no, l.equipment_description, l.description].filter(Boolean).join(' ') || 'Equipment';
  return l.description || '';
};

function EditLine({ ticketId, line, onClose, onSaved }) {
  const isNew = !line.id;
  const [v, setV] = useState({
    line_type: line.line_type, employee_id: line.employee_id || '', pay_class_id: line.pay_class_id || '', equipment_id: line.equipment_id || '',
    description: line.description || '', quantity: line.quantity ?? '', unit: line.unit || '', unit_price: line.unit_price ?? '', cost_code: line.cost_code || '',
  });
  const [lists, setLists] = useState({ employee: [], equipment: [], pay_class: [] });
  const [err, setErr] = useState('');
  useEffect(() => {
    Promise.all([
      db.from('employee').select('id,employee_no,first_name,last_name').eq('active', true).order('last_name').limit(5000),
      db.from('equipment').select('id,equipment_no,description').eq('active', true).order('equipment_no').limit(5000),
      db.from('pay_class').select('id,code,description').order('code'),
    ]).then(([e, q, p]) => setLists({ employee: e.data || [], equipment: q.data || [], pay_class: p.data || [] }));
  }, []);
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });

  async function save() {
    setErr('');
    const t = v.line_type;
    if (t === 'labor' && !v.employee_id && !v.pay_class_id) return setErr('Pick an employee or a pay class.');
    if (t === 'equipment' && !v.equipment_id) return setErr('Pick the equipment.');
    if (!['labor', 'equipment'].includes(t) && !v.description.trim()) return setErr('Describe the line.');
    if (v.quantity === '' || Number(v.quantity) < 0) return setErr('Enter a quantity.');
    const row = {
      line_type: t, employee_id: t === 'labor' ? v.employee_id || null : null, pay_class_id: t === 'labor' ? v.pay_class_id || null : null,
      equipment_id: t === 'equipment' ? v.equipment_id || null : null, description: v.description.trim() || null,
      quantity: Number(v.quantity), unit: v.unit.trim() || null, unit_price: v.unit_price === '' ? null : Number(v.unit_price), cost_code: v.cost_code.trim() || null,
    };
    try {
      must(isNew ? await db.from('tm_ticket_line').insert({ ...row, ticket_id: ticketId, sort: 999 }) : await db.from('tm_ticket_line').update(row).eq('id', line.id));
      onSaved();
    } catch (e) { setErr(friendly(e)); }
  }

  const priced = ['labor', 'equipment'].includes(v.line_type);
  return (
    <Modal title={isNew ? 'Add line' : 'Edit line'} onClose={onClose}>
      <div className="stack">
        <label>Kind<select value={v.line_type} onChange={(e) => setV({ ...v, line_type: e.target.value, unit: ['labor', 'equipment'].includes(e.target.value) ? 'HR' : v.unit })}>{LINE_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        {v.line_type === 'labor' && <>
          <label>Employee<select value={v.employee_id} onChange={set('employee_id')}><option value="">(none)</option>{lists.employee.map((e) => <option key={e.id} value={e.id}>{e.employee_no} {e.last_name}, {e.first_name}</option>)}</select></label>
          <label>Pay class<select value={v.pay_class_id} onChange={set('pay_class_id')}><option value="">The employee's pay class</option>{lists.pay_class.map((p) => <option key={p.id} value={p.id}>{p.code} {p.description}</option>)}</select></label>
        </>}
        {v.line_type === 'equipment' && <label>Equipment<ListPicker ariaLabel="Equipment" placeholder="Type a unit number or description" items={lists.equipment.map((q) => ({ id: q.id, code: q.equipment_no, label: q.description }))} value={v.equipment_id} onChange={(id) => setV({ ...v, equipment_id: id })} /></label>}
        <label>Description{priced ? ' (optional)' : ' *'}<input value={v.description} onChange={set('description')} /></label>
        <div className="grid3">
          <label>Quantity *<input type="number" min="0" step="any" value={v.quantity} onChange={set('quantity')} /></label>
          <label>Unit<input value={v.unit} onChange={set('unit')} /></label>
          <label>Unit price{priced ? ' (blank = rate sheet)' : ''}<input type="number" min="0" step="any" value={v.unit_price} onChange={set('unit_price')} /></label>
        </div>
        <label>Cost code<input value={v.cost_code} onChange={set('cost_code')} /></label>
        <ErrorNote error={err} />
        <div className="actions">
          <button className="btn primary" onClick={save}>Save</button>
          <button className="btn" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </Modal>
  );
}
