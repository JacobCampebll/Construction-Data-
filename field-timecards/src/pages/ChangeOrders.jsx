import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { db, must, friendly } from '../lib/supabase.js';
import { niceDate } from '../lib/dates.js';
import { STATUS_TEXT } from '../lib/status.js';
import { toCsv, download } from '../lib/csv.js';
import { changeOrderPdf, showPdf } from '../lib/pdf.js';
import { JobPicker, ErrorNote, Modal, PdfReady, useLoad } from '../components/ui.jsx';
import { Spinner, NothingToDisplay } from '../components/hj/Feedback.jsx';
import DataGrid from '../components/hj/DataGrid.jsx';
import Icon from '../components/hj/Icon.jsx';
import FilterStrip from '../components/hj/FilterStrip.jsx';
import { CO_STATUS, CO_LEGEND, coBucket, coTab, coStatusTotals, coSearch, coByBuckets, moreFiltersText, columnsShowing } from '../lib/changeOrders.js';

export const LINE_TYPES = [['labor', 'Labor'], ['equipment', 'Equipment'], ['material', 'Materials'], ['sub', 'Subcontractors'], ['other', 'Other']];
const MARKUP = { labor: 'labor_markup_pct', equipment: 'equipment_markup_pct', material: 'material_markup_pct', sub: 'sub_markup_pct' };
export const money = (v) => (v == null || v === '' ? '' : Number(v).toLocaleString('en-US', { style: 'currency', currency: 'USD' }));

// Totals for one change order: subtotal, markup and total per line type.
export function coTotals(lines, sheet) {
  const out = LINE_TYPES.map(([k, label]) => {
    const ls = lines.filter((l) => l.line_type === k);
    const sub = ls.reduce((s, l) => s + Number(l.amount || 0), 0);
    const pct = Number(sheet?.[MARKUP[k]] || 0);
    const markup = Math.round(sub * pct) / 100;
    return { key: k, label, count: ls.length, subtotal: sub, pct, markup, total: sub + markup, missing: ls.filter((l) => l.price_missing).length };
  });
  return { rows: out, total: out.reduce((s, r) => s + r.total, 0), missing: out.reduce((s, r) => s + r.missing, 0) };
}

export default function ChangeOrders() {
  const { id } = useParams();
  return id ? <ChangeOrder id={id} /> : <ChangeOrderList />;
}

const coDate = (c) => (c.created_at ? String(c.created_at).slice(0, 10) : '');

export const CO_COLUMNS = (sel, toggle, onPreview) => [
  {
    key: 'pick', label: '', sortable: false, filterable: false, csv: () => '', width: '2rem',
    render: (c) => <input type="checkbox" aria-label={`Select change order ${c.co_number}`} checked={sel.has(c.id)} onChange={() => toggle(c.id)} />,
  },
  ...(onPreview ? [{
    key: 'preview', label: 'Preview', sortable: false, filterable: false, csv: () => '', width: '3.5rem',
    render: (c) => <button type="button" className="hj-icon-btn" aria-label={`Preview change order ${c.co_number}`} title="Preview" onClick={() => onPreview(c)}><Icon name="eye" size={15} /></button>,
  }] : []),
  { key: 'co_number', label: 'PCO #', render: (c) => <Link to={`/change-orders/${c.id}`}><b>{c.co_number}</b></Link> },
  { key: 'title', label: 'Subject', render: (c) => <Link to={`/change-orders/${c.id}`}>{c.title}</Link> },
  { key: 'description', label: 'Description', render: (c) => <span className="co-desc">{c.description || ''}</span> },
  {
    key: 'status', label: 'Status', get: (c) => CO_STATUS[c.status] || c.status,
    render: (c) => { const b = CO_LEGEND.find((l) => l.key === coBucket(c.status)); return <span className="co-status"><i style={{ background: b.color }} aria-hidden="true" />{CO_STATUS[c.status] || c.status} <span className="muted small">({b.label})</span></span>; },
  },
  { key: 'customer_ref', label: 'Change Order', get: (c) => c.customer_ref || '' },
  { key: 'job_number', label: 'Code', band: 'Job' },
  { key: 'job_name', label: 'Description', band: 'Job', get: (c) => c.job_name || '' },
  { key: 'created', label: 'Date', band: 'Identification', get: coDate, render: (c) => (coDate(c) ? niceDate(coDate(c)) : '') },
  { key: 'lines', label: 'Lines', num: true, hidden: true, render: (c) => <>{c.lines}{c.missing > 0 && <span className="tag bad-tag" title="Lines with no price">{c.missing} unpriced</span>}</> },
  { key: 'amount', label: 'Amount', num: true, total: 'sum', fmt: money, render: (c) => money(c.amount) },
];

// Legend: colored square and label, with the $ amount under each; original value at right.
export function CoLegend({ totals, allJobs = true }) {
  return (
    <div className="co-legend" aria-label="Change order totals">
      {CO_LEGEND.map((l) => (
        <span key={l.key} className="co-legend-item" data-bucket={l.key}>
          <span className="co-legend-label"><i style={{ background: l.color }} aria-hidden="true" />{l.label}{l.key === 'rejected' && <span className="muted" title="Void change orders count as rejected"> ?</span>}</span>
          <b>{money(totals[l.key])}</b>
        </span>
      ))}
      <span className="co-legend-item co-original">
        <span className="co-legend-label">Original value{allJobs ? ', all jobs' : ''}</span>
        <b>{money(totals.original)}</b>
      </span>
    </div>
  );
}

// Quick look at one change order from the list (eye column).
function CoPreview({ co, onClose }) {
  const b = CO_LEGEND.find((l) => l.key === coBucket(co.status));
  return (
    <Modal title={`Change order ${co.co_number}: ${co.title}`} onClose={onClose}>
      <dl className="co-preview">
        <dt>Job</dt><dd>{co.job_number} {co.job_name}</dd>
        <dt>Status</dt><dd>{CO_STATUS[co.status] || co.status} ({b.label})</dd>
        {co.customer_ref && <><dt>Customer reference</dt><dd>{co.customer_ref}</dd></>}
        <dt>Date</dt><dd>{coDate(co) ? niceDate(coDate(co)) : ''}</dd>
        <dt>Lines</dt><dd>{co.lines}{co.missing > 0 ? ` (${co.missing} unpriced)` : ''}</dd>
        <dt>Amount</dt><dd><b>{money(co.amount)}</b> before markup</dd>
      </dl>
      {co.description && <p>{co.description}</p>}
      <div className="actions">
        <Link className="btn primary" to={`/change-orders/${co.id}`}>Open change order</Link>
        <button type="button" className="btn" onClick={onClose}>Close</button>
      </div>
    </Modal>
  );
}

function ChangeOrderList() {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'executed' ? 'executed' : 'potential';
  const [job, setJob] = useState(null);
  const [adding, setAdding] = useState(false);
  const [sel, setSel] = useState(() => new Set());
  const [search, setSearch] = useState('');
  const [buckets, setBuckets] = useState(() => new Set());
  const [preview, setPreview] = useState(null);
  const [hiddenCols, setHiddenCols] = useState(() => new Set(['lines']));
  const data = useLoad(async () => {
    let q = db.from('change_order').select('*').order('job_number', { ascending: false }).order('co_number').limit(1000);
    if (job) q = q.eq('job_number', job.job_number);
    const cos = must(await q);
    const ids = cos.map((c) => c.id);
    const lines = ids.length ? must(await db.from('v_co_lines').select('change_order_id,amount,price_missing').in('change_order_id', ids).limit(20000)) : [];
    const tot = {};
    for (const l of lines) {
      const t = (tot[l.change_order_id] ||= { amount: 0, lines: 0, missing: 0 });
      t.amount += Number(l.amount || 0); t.lines += 1; if (l.price_missing) t.missing += 1;
    }
    const jobNums = [...new Set(cos.map((c) => c.job_number))];
    const names = jobNums.length ? (await db.from('v_jobs').select('job_number,job_name').in('job_number', jobNums)).data || [] : [];
    const nameOf = Object.fromEntries(names.map((j) => [j.job_number, j.job_name]));
    return cos.map((c) => ({ ...c, job_name: nameOf[c.job_number] || '', ...(tot[c.id] || { amount: 0, lines: 0, missing: 0 }) }));
  }, [job?.job_number]);

  const all = data.data || [];
  const totals = useMemo(() => coStatusTotals(all), [all]);
  const rows = useMemo(() => coByBuckets(coSearch(all.filter((c) => coTab(c.status) === tab), search), buckets), [all, tab, search, buckets]);
  const toggle = (id) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const columns = useMemo(() => CO_COLUMNS(sel, toggle, setPreview), [sel]);
  const flip = (set, k) => { const n = new Set(set); if (n.has(k)) n.delete(k); else n.add(k); return n; };
  const setTab = (t) => { setSel(new Set()); setParams(t === 'executed' ? { tab: t } : {}); };

  function downloadAll() {
    const picked = sel.size ? rows.filter((c) => sel.has(c.id)) : rows;
    download(`change_orders_${tab}.csv`, toCsv(picked, [
      { label: 'PCO #', key: 'co_number' }, { label: 'Subject', key: 'title' }, { label: 'Description', key: 'description' },
      { label: 'Status', get: (c) => CO_STATUS[c.status] || c.status }, { label: 'Change Order', key: 'customer_ref' },
      { label: 'Job', key: 'job_number' }, { label: 'Job Description', key: 'job_name' }, { label: 'Date', get: coDate },
      { label: 'Lines', key: 'lines' }, { label: 'Amount', key: 'amount' },
    ]));
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1>Change Orders</h1>
        <button className="btn primary" onClick={() => setAdding(true)}>+ New change order</button>
      </div>
      <div className="hj-tabs" role="tablist" aria-label="Change order type">
        <button role="tab" aria-selected={tab === 'potential'} className={tab === 'potential' ? 'on' : ''} onClick={() => setTab('potential')}>Potential Changes</button>
        <button role="tab" aria-selected={tab === 'executed'} className={tab === 'executed' ? 'on' : ''} onClick={() => setTab('executed')}>Executed Changes</button>
      </div>
      <FilterStrip
        className="co-strip"
        cells={[
          {
            key: 'jobs', label: 'JOB(S)', icon: 'jobs', title: 'Pick a job', value: job ? `${job.job_number}: ${job.job_name || ''}` : 'All jobs',
            popover: (close) => (
              <div className="stack">
                <JobPicker value={job} onChange={(j) => { setJob(j); if (j) close(); }} placeholder="Type a job number or name" autoFocus />
                {job && <button type="button" className="hj-link-btn" onClick={() => { setJob(null); close(); }}>All jobs</button>}
              </div>
            ),
          },
          {
            key: 'search', label: 'SEARCH',
            value: <span className="co-search"><Icon name="search" size={12} /><input type="search" aria-label="Search change orders" placeholder="Search…" value={search} onChange={(e) => setSearch(e.target.value)} /></span>,
          },
          {
            key: 'more', label: 'MORE FILTERS', icon: 'funnel', title: 'Status filters', value: moreFiltersText(buckets),
            popover: (
              <fieldset className="co-buckets">
                <legend className="hj-strip-label">Status</legend>
                {CO_LEGEND.map((l) => (
                  <label key={l.key} className="hj-radio"><input type="checkbox" checked={buckets.has(l.key)} onChange={() => setBuckets((b) => flip(b, l.key))} />{l.label}</label>
                ))}
              </fieldset>
            ),
          },
          {
            key: 'columns', label: 'COLUMNS', icon: 'columns', title: 'Show or hide columns', value: columnsShowing(columns, hiddenCols),
            popover: (
              <div>
                {columns.filter((c) => c.label).map((c) => (
                  <label key={c.key} className="hj-radio"><input type="checkbox" checked={!hiddenCols.has(c.key)} onChange={() => setHiddenCols((h) => flip(h, c.key))} />{c.band ? `${c.band} ${c.label}` : c.label}</label>
                ))}
              </div>
            ),
          },
        ]}
      />
      <section className="panel stack">
        <CoLegend totals={totals} allJobs={!job} />
        <div className="co-top">
          <button type="button" className="hj-link-btn" onClick={downloadAll} disabled={!rows.length}><Icon name="download" size={13} />DOWNLOAD ALL</button>
          <span className="hj-help-tip" role="img" aria-label="About the tabs" title="Potential changes are open (pending) or void (rejected). Executed changes are closed (approved). Foremen charge time card columns, materials and subs to an open change order. Amounts are before markup."><Icon name="help" size={14} /></span>
        </div>
        {!data.loading && rows.length === 0 && <div className="hj-hatched"><NothingToDisplay /></div>}
        <ErrorNote error={data.error} />
        {data.loading ? <Spinner /> : rows.length > 0 && (
          <DataGrid
            columns={columns} rows={rows} rowKey="id" columnChooser={false} totalsToggle
            hiddenKeys={hiddenCols} onHiddenKeys={setHiddenCols}
            exportName={`change_orders_${tab}`} emptyText="Nothing to display" className="co-grid"
            paging={rows.length > 100 ? { pageSize: 50, sizes: [25, 50, 100] } : false}
          />
        )}
      </section>
      {preview && <CoPreview co={preview} onClose={() => setPreview(null)} />}
      {adding && <EditCo co={{ job_number: job?.job_number, job_name: job?.job_name }} onClose={() => setAdding(false)} onSaved={(c) => nav(`/change-orders/${c.id}`)} />}
    </div>
  );
}

function EditCo({ co, onClose, onSaved }) {
  const isNew = !co.id;
  const [job, setJob] = useState(co.job_number ? { job_number: co.job_number, job_name: co.job_name || '' } : null);
  const [v, setV] = useState({ co_number: co.co_number || '', title: co.title || '', description: co.description || '', customer_ref: co.customer_ref || '', tm_sheet_id: co.tm_sheet_id || '', status: co.status || 'open' });
  const [sheets, setSheets] = useState([]);
  const [err, setErr] = useState('');

  useEffect(() => {
    db.from('tm_rate_sheet').select('id,name,is_default').eq('active', true).order('name').then(({ data }) => setSheets(data || []));
    if (isNew && co.job_number) {
      db.from('change_order').select('co_number').eq('job_number', co.job_number).then(({ data }) => {
        const nums = (data || []).map((r) => parseInt(r.co_number, 10)).filter((n) => !Number.isNaN(n));
        setV((x) => ({ ...x, co_number: x.co_number || String((nums.length ? Math.max(...nums) : 0) + 1) }));
      });
    }
  }, []);

  async function save() {
    setErr('');
    if (!job) return setErr('Pick a job.');
    if (!v.co_number.trim() || !v.title.trim()) return setErr('Number and title are required.');
    const row = { job_number: job.job_number, co_number: v.co_number.trim(), title: v.title.trim(), description: v.description.trim() || null,
      customer_ref: v.customer_ref.trim() || null, tm_sheet_id: v.tm_sheet_id || null, status: v.status };
    try {
      const saved = must(isNew ? await db.from('change_order').insert(row).select().single() : await db.from('change_order').update(row).eq('id', co.id).select().single());
      onSaved(saved);
    } catch (e) { setErr(/duplicate|unique/i.test(e.message) ? `Job ${job.job_number} already has change order ${row.co_number}.` : friendly(e)); }
  }

  const def = sheets.find((s) => s.is_default);
  return (
    <Modal title={isNew ? 'New change order' : `Edit change order ${co.co_number}`} onClose={onClose}>
      <div className="stack">
        <label>Job *{isNew ? <JobPicker value={job} onChange={setJob} autoFocus={!job} /> : <input value={`${co.job_number} ${co.job_name || ''}`} disabled />}</label>
        <div className="grid3">
          <label>Number *<input value={v.co_number} onChange={(e) => setV({ ...v, co_number: e.target.value })} /></label>
          <label>Customer reference<input value={v.customer_ref} onChange={(e) => setV({ ...v, customer_ref: e.target.value })} placeholder="their CO or PO #" /></label>
          <label>Status<select value={v.status} onChange={(e) => setV({ ...v, status: e.target.value })}>{Object.entries(CO_STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        </div>
        <label>Title *<input value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} placeholder="e.g. Extra curb at Main St" /></label>
        <label>Description<textarea rows={3} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></label>
        <label>T&M rate sheet
          <select value={v.tm_sheet_id} onChange={(e) => setV({ ...v, tm_sheet_id: e.target.value })}>
            <option value="">{def ? `Default (${def.name})` : 'Default sheet (none set yet)'}</option>
            {sheets.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <p className="small muted">Only open change orders can be picked by foremen. Closing one stops new charges; the office can still edit.</p>
        <ErrorNote error={err} />
        <div className="actions"><button className="btn primary" onClick={save}>Save</button><button className="btn" onClick={onClose}>Cancel</button></div>
      </div>
    </Modal>
  );
}

function ChangeOrder({ id }) {
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [approvedOnly, setApprovedOnly] = useState(false);
  const [pdf, setPdf] = useState(null);
  const [err, setErr] = useState('');
  const data = useLoad(async () => {
    const co = must(await db.from('change_order').select('*').eq('id', id).single());
    const [lines, prices, sheets, job, tickets] = await Promise.all([
      db.from('v_co_lines').select('*').eq('change_order_id', id).order('work_date').order('line_type').limit(20000).then(must),
      db.from('co_price').select('*').eq('change_order_id', id).then(must),
      db.from('tm_rate_sheet').select('*').then(must),
      db.from('v_jobs').select('job_number,job_name').eq('job_number', co.job_number).maybeSingle().then((r) => r.data),
      db.from('tm_ticket').select('id,ticket_number,work_date,status,customer_rep').eq('change_order_id', id).order('work_date').then((r) => r.data || []),
    ]);
    const sheet = sheets.find((s) => s.id === co.tm_sheet_id) || sheets.find((s) => s.is_default) || null;
    return { co: { ...co, job_name: job?.job_name || '' }, lines, prices, sheet, tickets };
  }, [id]);

  const d = data.data;
  const lines = useMemo(() => (d?.lines || []).filter((l) => !approvedOnly || !l.card_id || ['approved', 'sent_to_payroll'].includes(l.card_status)), [d, approvedOnly]);
  const totals = useMemo(() => coTotals(lines, d?.sheet), [lines, d]);

  if (data.error) return <div className="page"><ErrorNote error={data.error} /><Link to="/change-orders">Back</Link></div>;
  if (!d) return <div className="loading"><Spinner /></div>;
  const { co, sheet } = d;
  const priceFor = (l) => d.prices.find((p) => p.source_id === l.source_id && p.source_table === (l.line_type === 'material' ? 'card_material' : 'card_sub'));

  async function setPrice(l, field, raw) {
    const v = raw === '' ? null : Number(String(raw).replace(/[$,]/g, ''));
    if (v != null && Number.isNaN(v)) { setErr('Enter a number.'); return; }
    const cur = priceFor(l);
    if ((cur?.[field] ?? null) === v) return;
    setErr('');
    try {
      const other = field === 'unit_price' ? 'amount' : 'unit_price';
      const patch = { [field]: v, ...(v != null ? { [other]: null } : {}) };
      if (cur) must(await db.from('co_price').update(patch).eq('id', cur.id));
      else must(await db.from('co_price').insert({ change_order_id: co.id, source_table: l.line_type === 'material' ? 'card_material' : 'card_sub', source_id: l.source_id, line_type: l.line_type, ...patch }));
      data.reload();
    } catch (e) { setErr(friendly(e)); }
  }
  async function removeExtra(l) {
    if (!confirm(`Remove "${l.description}"?`)) return;
    try { must(await db.from('co_price').delete().eq('id', l.source_id)); data.reload(); } catch (e) { setErr(friendly(e)); }
  }
  function csv() {
    download(`change_order_${co.job_number}_${co.co_number}.csv`, toCsv(lines, [
      { label: 'Type', key: 'line_type' }, { label: 'Date', key: 'work_date' }, { label: 'Foreman', key: 'foreman_name' }, { label: 'Ref', key: 'ref' },
      { label: 'Description', key: 'description' }, { label: 'Class', key: 'class' }, { label: 'Cost code', key: 'cost_code' },
      { label: 'Quantity', key: 'quantity' }, { label: 'Unit', key: 'unit' }, { label: 'Rate', key: 'unit_price' }, { label: 'Amount', key: 'amount' },
      { label: 'Card status', get: (l) => STATUS_TEXT[l.card_status] || '' },
    ]));
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <Link to="/change-orders" className="small">‹ Change orders</Link>
          <h1>CO {co.co_number}: {co.title}</h1>
          <p className="muted small">Job {co.job_number} {co.job_name} · {CO_STATUS[co.status]} · rate sheet {sheet ? sheet.name : <b className="danger-text">none: set one under Setup → Rates</b>}{co.customer_ref ? ` · customer ref ${co.customer_ref}` : ''}</p>
        </div>
        <div className="actions">
          <button className="btn" onClick={() => setEditing(true)}>Edit</button>
          <button className="btn" onClick={csv}>CSV</button>
          <button className="btn primary" onClick={() => setPdf(showPdf(changeOrderPdf({ co, sheet, lines, totals, approvedOnly }), `CO_${co.job_number}_${co.co_number}.pdf`))}>Summary PDF</button>
        </div>
      </div>
      {pdf && <PdfReady pdf={pdf} onClose={() => setPdf(null)} />}
      {co.description && <section className="panel"><p>{co.description}</p></section>}
      <ErrorNote error={err} />

      <section className="panel stack">
        <div className="sub-head">
          <h2>T&M tickets</h2>
          <Link className="btn small" to="/tm-tickets">T&M tickets page</Link>
        </div>
        {d.tickets.length === 0 ? <p className="muted small">No T&M tickets on this change order yet. Create one on the T&M tickets page and pick this change order.</p> : (
          <ul className="list">{d.tickets.map((t) => (
            <li key={t.id}><Link to={`/tm-tickets/${t.id}`}>Ticket {t.ticket_number}</Link> · {niceDate(t.work_date)} · {t.status}{t.customer_rep ? ` · ${t.customer_rep}` : ''}</li>
          ))}</ul>
        )}
      </section>

      <section className="panel stack">
        <div className="filter-row">
          <label className="check"><input type="checkbox" checked={approvedOnly} onChange={(e) => setApprovedOnly(e.target.checked)} /> Approved cards only</label>
          {totals.missing > 0 && <span className="tag bad-tag">{totals.missing} line{totals.missing === 1 ? '' : 's'} with no price</span>}
        </div>
        <table className="data report">
          <thead><tr><th>Type</th><th className="num">Lines</th><th className="num">Subtotal</th><th className="num">Markup</th><th className="num">Total</th></tr></thead>
          <tbody>{totals.rows.filter((r) => r.count).map((r) => (
            <tr key={r.key}><td>{r.label}</td><td className="num">{r.count}</td><td className="num">{money(r.subtotal)}</td><td className="num">{r.pct ? `${r.pct}% · ${money(r.markup)}` : ''}</td><td className="num">{money(r.total)}</td></tr>
          ))}</tbody>
          <tfoot><tr className="total"><td colSpan={4}>Total</td><td className="num">{money(totals.total)}</td></tr></tfoot>
        </table>
      </section>

      {LINE_TYPES.map(([k, label]) => {
        const ls = lines.filter((l) => l.line_type === k);
        if (!ls.length && k !== 'other') return null;
        return (
          <section key={k} className="panel stack">
            <div className="sub-head"><h2>{label}</h2>{k === 'other' && <button className="btn small" onClick={() => setAdding(true)}>+ Extra line</button>}</div>
            {k === 'other' && !ls.length && <p className="small muted">Rentals, permits, overtime premium, anything not on a time card.</p>}
            {ls.length > 0 && (
              <div className="grid-scroll">
                <table className="data small">
                  <thead><tr><th>Date</th>{k !== 'other' && <th>Foreman</th>}<th>Description</th>{['labor', 'equipment'].includes(k) && <th>Class</th>}<th>Cost code</th><th className="num">Qty</th><th>Unit</th><th className="num">Rate</th><th className="num">Amount</th><th /></tr></thead>
                  <tbody>{ls.map((l) => {
                    const p = l.priced_by_office ? priceFor(l) : null;
                    return (
                      <tr key={`${k}-${l.source_id}`} className={l.price_missing ? 'warn-row' : ''}>
                        <td>{l.work_date ? niceDate(l.work_date) : ''}</td>
                        {k !== 'other' && <td>{l.card_id ? <Link to={`/card/${l.card_id}`}>{l.foreman_name}</Link> : ''}{l.card_status && !['approved', 'sent_to_payroll'].includes(l.card_status) && <span className="small muted"> ({STATUS_TEXT[l.card_status]})</span>}</td>}
                        <td>{l.ref ? <span className="muted">{l.ref} </span> : null}{l.description}{k === 'other' && l.class ? <div className="small muted">{l.class}</div> : null}</td>
                        {['labor', 'equipment'].includes(k) && <td>{l.class}</td>}
                        <td>{l.cost_code}</td>
                        <td className="num">{l.quantity ?? ''}</td><td>{l.unit}</td>
                        <td className="num">{l.priced_by_office
                          ? <input className="mini num" key={`u${p?.unit_price}`} defaultValue={p?.unit_price ?? ''} placeholder="unit $" onBlur={(e) => setPrice(l, 'unit_price', e.target.value)} />
                          : l.unit_price != null ? money(l.unit_price) : <span className="danger-text small">no rate</span>}</td>
                        <td className="num">{l.priced_by_office
                          ? <input className="mini num" key={`a${p?.amount}`} defaultValue={p?.amount ?? ''} placeholder={l.amount != null ? money(l.amount) : 'lump $'} onBlur={(e) => setPrice(l, 'amount', e.target.value)} />
                          : money(l.amount)}</td>
                        <td>{!l.card_id && <button className="btn small ghost danger-text" title="Remove extra line" onClick={() => removeExtra(l)}>×</button>}</td>
                      </tr>
                    );
                  })}</tbody>
                </table>
              </div>
            )}
            {['labor', 'equipment'].includes(k) && ls.some((l) => l.price_missing) && <p className="small danger-text">Some lines have no rate. Add {k === 'labor' ? 'a T&M labor rate for the pay class' : 'a T&M equipment rate or an equipment rate'} under Setup → Rates.</p>}
            {['material', 'sub'].includes(k) && <p className="small muted">Enter a unit price, or a lump sum in Amount.</p>}
          </section>
        );
      })}
      {lines.length === 0 && <section className="panel"><p className="muted">Nothing charged yet. A foreman picks this change order under "Charge to" when adding a cost code column on a time card, or on a material or sub line.</p></section>}
      {editing && <EditCo co={co} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); data.reload(); }} />}
      {adding && <AddExtra co={co} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); data.reload(); }} />}
    </div>
  );
}

function AddExtra({ co, onClose, onSaved }) {
  const [v, setV] = useState({ line_type: 'other', work_date: '', description: '', quantity: '', unit: '', unit_price: '', amount: '', note: '' });
  const [err, setErr] = useState('');
  const num = (x) => (x === '' ? null : Number(String(x).replace(/[$,]/g, '')));
  async function save() {
    setErr('');
    if (!v.description.trim()) return setErr('Description is required.');
    const row = { change_order_id: co.id, source_table: 'extra', line_type: v.line_type, work_date: v.work_date || null, description: v.description.trim(),
      quantity: num(v.quantity), unit: v.unit.trim() || null, unit_price: num(v.unit_price), amount: num(v.amount), note: v.note.trim() || null };
    if ([row.quantity, row.unit_price, row.amount].some((x) => x != null && Number.isNaN(x))) return setErr('Quantity, price and amount must be numbers.');
    if (row.amount == null && (row.quantity == null || row.unit_price == null)) return setErr('Enter quantity and unit price, or a lump sum amount.');
    try { must(await db.from('co_price').insert(row)); onSaved(); } catch (e) { setErr(friendly(e)); }
  }
  const f = (k, label, props = {}) => <label>{label}<input value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} {...props} /></label>;
  return (
    <Modal title="Add an extra line" onClose={onClose}>
      <div className="stack">
        <div className="grid3">
          <label>Type<select value={v.line_type} onChange={(e) => setV({ ...v, line_type: e.target.value })}>{LINE_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          {f('work_date', 'Date', { type: 'date' })}
        </div>
        {f('description', 'Description *', { placeholder: 'e.g. Rented arrow board' })}
        <div className="grid3">{f('quantity', 'Quantity', { inputMode: 'decimal' })}{f('unit', 'Unit')}{f('unit_price', 'Unit price', { inputMode: 'decimal' })}</div>
        {f('amount', 'Or lump sum amount', { inputMode: 'decimal' })}
        {f('note', 'Note')}
        <p className="small muted">Markup for the type is added on the summary. Use type Other for lines with no markup.</p>
        <ErrorNote error={err} />
        <div className="actions"><button className="btn primary" onClick={save}>Add</button><button className="btn" onClick={onClose}>Cancel</button></div>
      </div>
    </Modal>
  );
}
