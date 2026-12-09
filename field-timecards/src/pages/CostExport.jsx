import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { db, must, friendly } from '../lib/supabase.js';
import { useSession } from '../lib/session.jsx';
import { today, addDays, weekStartOf, niceDate } from '../lib/dates.js';
import { download } from '../lib/csv.js';
import { rollUp, buildCostFile, checkFormat, DEFAULT_COST_FORMAT } from '../lib/costExport.js';
import { fetchAll } from './reports/kit.jsx';
import { JobPicker, ErrorNote, useLoad } from '../components/ui.jsx';
import { money } from './ChangeOrders.jsx';
import { Spinner } from '../components/hj/Feedback.jsx';

const n2 = (v) => (v ? Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 }) : '');

// Accounting cost export (office only). Download only: nothing is sent anywhere.
export default function CostExport() {
  const { settings, isAdmin, weekStart } = useSession();
  const lastWeek = weekStartOf(addDays(today(), -7), weekStart);
  const [from, setFrom] = useState(lastWeek);
  const [to, setTo] = useState(addDays(lastWeek, 6));
  const [job, setJob] = useState(null);
  const [withSubmitted, setWithSubmitted] = useState(false);
  const [err, setErr] = useState('');

  const fmt = settings.cost_export_format && !checkFormat(settings.cost_export_format) ? settings.cost_export_format : DEFAULT_COST_FORMAT;
  const statuses = withSubmitted ? ['submitted', 'approved', 'sent_to_payroll'] : ['approved', 'sent_to_payroll'];

  const data = useLoad(async () => fetchAll(() => {
    let q = db.from('v_cost_detail').select('*').gte('work_date', from).lte('work_date', to).in('status', statuses).order('work_date').order('card_id');
    if (job) q = q.eq('job_number', job.job_number);
    return q;
  }), [from, to, job?.job_number, withSubmitted]);

  const rows = data.data || [];
  const groups = useMemo(() => rollUp(rows, fmt.group_by), [rows, fmt.group_by]);
  const sum = (k) => groups.reduce((s, g) => s + Number(g[k] || 0), 0);
  const unpriced = rows.filter((r) => r.cost_missing && (r.line_type === 'material' || r.line_type === 'sub'));
  const noRate = rows.filter((r) => r.cost_missing && (r.line_type === 'labor' || r.line_type === 'equipment'));

  function exportFile() {
    const stamp = today().replace(/-/g, '');
    download(`cost_${from}_${to}_${stamp}${fmt.extension || '.csv'}`, buildCostFile(groups, fmt));
  }

  async function setCost(r, field, raw) {
    const v = raw === '' ? null : Number(String(raw).replace(/[$,]/g, ''));
    if (v != null && (Number.isNaN(v) || v < 0)) { setErr('Enter a number.'); return; }
    if (v == null) return;
    setErr('');
    const table = r.line_type === 'material' ? 'card_material' : 'card_sub';
    const row = { source_table: table, source_id: r.source_id, unit_cost: field === 'unit_cost' ? v : null, amount: field === 'amount' ? v : null };
    try { must(await db.from('line_cost').upsert(row, { onConflict: 'source_table,source_id' })); data.reload(); } catch (e) { setErr(friendly(e)); }
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1>Cost export</h1>
        <button className="btn primary" disabled={!groups.length} onClick={exportFile}>Download {fmt.extension === '.txt' ? 'file' : 'CSV'}</button>
      </div>
      <section className="panel stack">
        <div className="filter-row">
          <label>From<input type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
          <label>To<input type="date" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
          <label className="grow">Job<JobPicker value={job} onChange={setJob} placeholder="All jobs" /></label>
          {job && <button className="btn small ghost" onClick={() => setJob(null)}>All jobs</button>}
          <label className="check"><input type="checkbox" checked={withSubmitted} onChange={(e) => setWithSubmitted(e.target.checked)} /> Include submitted cards</label>
        </div>
        <p className="small muted">
          Office only. Job cost by {fmt.group_by === 'job_cost_code_day' ? 'job, cost code and day' : 'job and cost code'} from {withSubmitted ? 'submitted and ' : ''}approved cards: quantities, labor and equipment hours and cost (wages or equipment rate, workers comp and adjustments), and material and sub cost.
          The file is a download only; it is not sent to any other system. {isAdmin ? <>Columns and order are set in <Link to="/setup/export">Setup → Export to Accounting</Link>.</> : 'An admin sets the columns in Setup → Export to Accounting.'}
        </p>
        <ErrorNote error={data.error || err} />
        {data.loading ? <Spinner /> : groups.length === 0 ? <p className="muted">No card costs in these dates.</p> : (
          <>
            <div className="stats">
              <div className="stat"><b>{groups.length}</b><span>Rows in the file</span></div>
              <div className="stat"><b>{money(sum('labor_cost'))}</b><span>Labor ({n2(sum('labor_hours'))} h)</span></div>
              <div className="stat"><b>{money(sum('equipment_cost'))}</b><span>Equipment ({n2(sum('equipment_hours'))} h)</span></div>
              <div className="stat"><b>{money(sum('material_cost'))}</b><span>Materials</span></div>
              <div className="stat"><b>{money(sum('sub_cost'))}</b><span>Subs</span></div>
              <div className="stat"><b>{money(sum('total_cost'))}</b><span>Total cost</span></div>
            </div>
            {noRate.length > 0 && <p className="small bad-text">{noRate.length} labor or equipment entr{noRate.length === 1 ? 'y has' : 'ies have'} no rate, so {noRate.length === 1 ? 'it is' : 'they are'} counted at $0. {isAdmin ? <Link to="/setup/employee-rates">Add rates</Link> : 'An admin adds rates in Setup → Rates.'}</p>}
            <div className="grid-scroll">
              <table className="data report">
                <thead><tr><th>Job</th><th>Cost code</th>{fmt.group_by === 'job_cost_code_day' && <th>Date</th>}<th className="num">Qty</th><th>Unit</th><th className="num">Labor h</th><th className="num">Labor $</th><th className="num">Equip h</th><th className="num">Equip $</th><th className="num">Material $</th><th className="num">Sub $</th><th className="num">Total $</th><th /></tr></thead>
                <tbody>{groups.map((g) => (
                  <tr key={`${g.job_number}|${g.cost_code}|${g.co_number}|${g.work_date || ''}`}>
                    <td>{g.job_number}</td>
                    <td>{g.cost_code} <span className="muted">{g.cost_code_description}</span>{g.co_number && <span className="tag">CO {g.co_number}</span>}</td>
                    {fmt.group_by === 'job_cost_code_day' && <td>{niceDate(g.work_date)}</td>}
                    <td className="num">{g.quantity == null ? '' : n2(g.quantity)}</td><td>{g.unit}</td>
                    <td className="num">{n2(g.labor_hours)}</td><td className="num">{money(g.labor_cost)}</td>
                    <td className="num">{n2(g.equipment_hours)}</td><td className="num">{money(g.equipment_cost)}</td>
                    <td className="num">{money(g.material_cost)}</td><td className="num">{money(g.sub_cost)}</td>
                    <td className="num"><b>{money(g.total_cost)}</b></td>
                    <td>{g.missing_costs > 0 && <span className="tag bad-tag" title="Lines with no cost">{g.missing_costs} no cost</span>}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {unpriced.length > 0 && (
        <section className="panel stack">
          <h2>Materials and subs with no cost ({unpriced.length})</h2>
          <p className="small muted">Type the unit cost or the total from the invoice. It is saved on the line and wins over the material cost rate. Materials get a cost automatically once a material cost is set in Setup → Rates.</p>
          <div className="grid-scroll">
            <table className="data">
              <thead><tr><th>Date</th><th>Job</th><th>Cost code</th><th>Kind</th><th>Item</th><th className="num">Qty</th><th>Unit</th><th>Unit cost</th><th>or total</th></tr></thead>
              <tbody>{unpriced.map((r) => (
                <tr key={r.source_id}>
                  <td>{niceDate(r.work_date)}</td><td>{r.job_number}</td><td>{r.cost_code || ''}</td><td>{r.line_type === 'sub' ? 'Sub' : 'Material'}</td>
                  <td>{[r.ref, r.item].filter(Boolean).join(' · ')}</td><td className="num">{n2(r.quantity)}</td><td>{r.unit || ''}</td>
                  <td><input className="price-in" inputMode="decimal" placeholder="$/unit" aria-label="Unit cost" onBlur={(e) => setCost(r, 'unit_cost', e.target.value)} /></td>
                  <td><input className="price-in" inputMode="decimal" placeholder="$ total" aria-label="Total cost" onBlur={(e) => setCost(r, 'amount', e.target.value)} /></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
