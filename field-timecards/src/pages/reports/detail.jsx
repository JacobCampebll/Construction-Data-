import { useEffect, useMemo, useState } from 'react';
import { db } from '../../lib/supabase.js';
import { useSession } from '../../lib/session.jsx';
import {
  common, fetchAll, useRows, Loading, ResultTable,
  sum, rate, h2, cardLink, codeLink,
} from './kit.jsx';
import { matchesPeople } from './panel.jsx';
import { loadJobToDate, loadForemanCodes, loadSetupTags, costLines } from './data.js';
import { signaturePivot, mergeMatSubs, costByCode, costExpectations, round, COST_NOTE } from '../../lib/reportCalc.js';

// Everything a query depends on, as one string for useRows.
export const fkey = (f) => JSON.stringify([f.from, f.to, f.job?.job_number, f.jobs, f.foreman, f.foremen, f.codes, f.scope, f.statuses, f.tag]);

// Ids of inactive employees or equipment, for the Active option.
export function useInactive(table, on) {
  const [ids, setIds] = useState(null);
  useEffect(() => {
    if (!on) { setIds(null); return; }
    db.from(table).select('id').eq('active', false).limit(10000).then(({ data }) => setIds(new Set((data || []).map((r) => r.id))));
  }, [table, on]);
  return ids;
}

const jobLabel = (r) => `${r.job_number} ${r.job_name || ''}`.trim();

// ---------------------------------------------------------------------------
// Employee detail / Equipment detail: every hours entry, grouped as you like
// ---------------------------------------------------------------------------
export function HoursDetail({ kind, f, who: whoMode = 'all', whoText = '' }) {
  const emp = kind === 'employee';
  const inactive = useInactive(emp ? 'employee' : 'equipment', whoMode === 'active');
  const st = useRows(() => fetchAll(() => common(db.from('v_hours_detail').select('*').eq('row_type', kind), f, { codeCol: 'cost_code' })
    .order('work_date').order('job_number')), [fkey(f), kind]);

  const who = (r) => (emp ? `${r.employee_name} #${r.employee_no}` : `${r.equipment_no} ${r.equipment_description || ''}`);
  const columns = [
    { key: 'work_date', label: 'Date', show: (r) => cardLink(r), csv: (r) => r.work_date },
    { key: 'who', label: emp ? 'Employee' : 'Equipment', get: who },
    ...(emp ? [{ key: 'pay_class', label: 'Class' }] : []),
    { key: 'job', label: 'Job', get: jobLabel },
    { key: 'foreman_name', label: 'Foreman' },
    { key: 'code', label: 'Cost code', get: (r) => `${r.cost_code} ${r.cost_code_description || ''}`, show: (r) => codeLink(r.job_number, r.cost_code, `${r.cost_code} ${r.cost_code_description || ''}`, f) },
    { key: 'status', label: 'Status', get: (r) => r.status.replace(/_/g, ' ') },
    { key: 'hours', label: 'Hours', num: true, total: 'sum' },
  ];
  const rows = (st.rows || []).filter((r) => {
    const id = emp ? r.employee_id : r.equipment_id;
    if (whoMode === 'none') return false;
    if (whoMode === 'active' && inactive?.has(id)) return false;
    if (whoMode === 'custom') return emp ? matchesPeople(whoText, r.employee_name, r.employee_no) : matchesPeople(whoText, r.equipment_no, r.equipment_description);
    return true;
  });
  return (
    <div className="stack">
      <Loading st={st}>
        <ResultTable rows={rows} columns={columns} initialSort={[{ key: 'who', dir: 'asc' }, { key: 'work_date', dir: 'asc' }]} name={`${kind}_detail_${f.from}_${f.to}`} title={emp ? 'Employee Detail' : 'Equipment Detail'} />
      </Loading>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Production analysis: quantity against hours, by cost code
// ---------------------------------------------------------------------------
export function ProductionDetail({ f, rows: given, st: givenSt }) {
  const own = useRows(async () => (given ? null : fetchAll(() => common(db.from('v_production').select('*'), f, { codeCol: 'code' }).order('work_date'))), [fkey(f), Boolean(given)]);
  const st = givenSt || own;
  const rows = given || st.rows || [];
  const rateTotal = (list) => rate(sum(list, 'quantity'), sum(list, 'labor_hours'));
  const columns = [
    { key: 'work_date', label: 'Date', show: (r) => cardLink(r), csv: (r) => r.work_date },
    { key: 'job', label: 'Job', get: jobLabel },
    { key: 'foreman_name', label: 'Foreman' },
    { key: 'code', label: 'Cost code', get: (r) => `${r.code} ${r.description || ''}${r.unit ? ` (${r.unit})` : ''}`, show: (r) => codeLink(r.job_number, r.code, `${r.code} ${r.description || ''}`, f) },
    { key: 'unit', label: 'Unit' },
    { key: 'quantity', label: 'Qty', num: true, total: 'sum' },
    { key: 'crew', label: 'Crew', num: true },
    { key: 'labor_hours', label: 'Labor hrs', num: true, total: 'sum' },
    { key: 'equipment_hours', label: 'Equip hrs', num: true, total: 'sum' },
    { key: 'units_per_labor_hour', label: 'Units / labor hr', num: true, total: rateTotal },
    { key: 'inspector_note', label: 'Inspector notes', cls: 'small' },
  ];
  return (
    <div className="stack">
      <p className="small muted">Units per labor hour = quantity ÷ labor hours on that cost code. Subtotals use the totals, not an average of days.</p>
      <Loading st={st}><ResultTable rows={rows} columns={columns} initialGroups={['code']} initialSort={{ key: 'work_date', dir: 'asc' }} name={`production_${f.from}_${f.to}`} title="Production detail by day" /></Loading>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Cost Code Detail (C4, C5): one row per card × cost code, HeavyJob's columns. Expected figures
// use the code's budget (Setup → Cost Codes); expected cost uses FB-1. Office sees dollars;
// everyone else sees hours and Actual Equipment Hours. ▸ opens who charged the code that day.
// ---------------------------------------------------------------------------
export function CostCodeDetail({ f }) {
  const { isOffice } = useSession();
  const st = useRows(async () => {
    const [days, hours, rangeCost] = await Promise.all([
      fetchAll(() => common(db.from('v_production').select('*'), f, { codeCol: 'code' }).order('work_date')),
      fetchAll(() => common(db.from('v_hours_detail').select('*'), f, { codeCol: 'cost_code' }).order('work_date')),
      isOffice ? fetchAll(() => common(costLines(db.from('v_cost_detail')), f, { codeCol: 'cost_code' }).neq('line_type', 'quantity')) : [],
    ]);
    const jobs = [...new Set(days.map((r) => r.job_number))];
    const [jtd, foremen] = await Promise.all([
      loadJobToDate(jobs, { office: isOffice }),
      loadForemanCodes(days.map((r) => r.card_id)).catch(() => new Map()),
    ]);
    return { days, hours, range: costByCode(rangeCost, (r) => r.card_cost_code_id), ...jtd, foremen };
  }, [fkey(f), isOffice]);
  const d = st.rows;
  const rows = useMemo(() => {
    if (!d) return [];
    const budget = new Map(d.progress.map((p) => [`${p.job_number}|${p.code}`, p]));
    return d.days.map((r) => {
      const k = `${r.job_number}|${r.code}`;
      const b = budget.get(k) || {};
      const j = d.jtd.get(k) || {};
      const base = { budget_qty: b.budget_qty, budget_hours: b.budget_hours, actual_qty: r.quantity, jtd_hours: b.hours_to_date };
      const all = costExpectations({ ...base, jtd_cost: j.total });
      const le = costExpectations({ ...base, jtd_cost: (j.labor || 0) + (j.equipment || 0) });
      const a = d.range.get(r.id) || {};
      const actualAll = round(a.total || 0, 2);
      const expected = b.budget_qty && b.budget_hours;
      return {
        ...r, foreman_code: d.foremen.get(r.card_id) || '',
        expected_hours: expected ? all.expectedHours : null,
        expected_le: expected ? le.expectedCost : null, actual_le: round((a.labor || 0) + (a.equipment || 0), 2),
        expected_all: expected ? all.expectedCost : null, actual_all: actualAll,
        variance_all: expected ? round(all.expectedCost - actualAll, 2) : null,
      };
    });
  }, [d]);
  const byWho = useMemo(() => {
    const m = new Map();
    for (const h of d?.hours || []) {
      const k = `${h.card_id}|${h.cost_code}`;
      const who = h.row_type === 'employee' ? `${h.employee_name} #${h.employee_no}` : `${h.equipment_no} ${h.equipment_description || ''}`.trim();
      const list = m.get(k) || [];
      const x = list.find((w) => w.who === who);
      if (x) x.hours += Number(h.hours) || 0;
      else list.push({ kind: h.row_type === 'employee' ? 'Employee' : 'Equipment', who, hours: Number(h.hours) || 0 });
      m.set(k, list);
    }
    return m;
  }, [d]);
  const money$ = (k, label, o = {}) => ({ key: k, label, num: true, kind: 'money', total: 'sum', csv: (r) => r[k], ...o });
  const columns = [
    { key: 'work_date', label: 'Date', show: (r) => cardLink(r), csv: (r) => r.work_date },
    { key: 'job', label: 'Job', get: jobLabel, hidden: true },
    { key: 'code', label: 'Cost Code', show: (r) => codeLink(r.job_number, r.code, r.code, f) },
    { key: 'description', label: 'Cost Code Description' },
    { key: 'foreman_code', label: 'Code', band: 'Foreman' },
    { key: 'foreman_name', label: 'Name', band: 'Foreman' },
    { key: 'unit', label: 'Unit' },
    { key: 'quantity', label: 'Actual Quantity', num: true, total: 'sum' },
    { key: 'expected_hours', label: 'Expected Labor Hours', num: true, total: 'sum', title: 'Actual quantity × budget hours per unit' },
    { key: 'labor_hours', label: 'Actual Labor Hours', num: true, total: 'sum' },
    ...(isOffice ? [
      money$('expected_le', 'Expected Labor & Equipment Cost', { title: COST_NOTE }),
      money$('actual_le', 'Actual Labor & Equipment Cost'),
      money$('expected_all', 'Expected All Cost', { title: COST_NOTE }),
      money$('actual_all', 'Actual All Cost'),
      money$('variance_all', 'All Cost Variance'),
    ] : [{ key: 'equipment_hours', label: 'Actual Equipment Hours', num: true, total: 'sum' }]),
    { key: 'internal_note', label: 'Internal Notes', cls: 'small', hidden: true },
    { key: 'inspector_note', label: 'Public Notes', cls: 'small', hidden: true },
  ];
  const detail = (r) => {
    const who = byWho.get(`${r.card_id}|${r.code}`);
    if (!who?.length) return null;
    return (
      <table className="data small hj-who-table" aria-label="Who charged it">
        <thead><tr><th>Who charged it</th><th>Type</th><th className="num">Hours</th></tr></thead>
        <tbody>{who.map((w) => <tr key={`${w.kind}${w.who}`}><td>{w.who}</td><td>{w.kind}</td><td className="num">{h2(w.hours)}</td></tr>)}</tbody>
      </table>
    );
  };
  return (
    <Loading st={st}>
      <ResultTable rows={rows} columns={columns} rowDetail={detail} initialSort={{ key: 'work_date', dir: 'desc' }}
        name={`cost_code_detail_${f.from}_${f.to}`} title="Cost Code Detail" empty="No cost code entries for these filters." />
      {isOffice && <p className="small muted hj-report-foot">Expected cost: {COST_NOTE.toLowerCase()}, using each cost code&apos;s job-to-date cost per labor hour.</p>}
    </Loading>
  );
}

// ---------------------------------------------------------------------------
// Signatures: crew sign-off answers
// ---------------------------------------------------------------------------
export function Signatures({ f, include = 'both', who = 'all', whoText = '' }) {
  const inactive = useInactive('employee', who === 'active');
  const st = useRows(() => fetchAll(() => common(db.from('v_signoff_detail').select('*'), f)
    .order('work_date', { ascending: false }).order('job_number').order('employee_name').order('sort')), [fkey(f)]);
  const all = (st.rows || []).filter((r) => (who === 'active' ? !inactive?.has(r.employee_id) : who === 'custom' ? matchesPeople(whoText, r.employee_name, r.employee_no) : true));
  const { questions, rows } = useMemo(() => signaturePivot(all, include), [all, include]);
  const answer = (a) => (a ? <span className={`tag ${a === 'no' ? 'bad-tag' : a === 'yes' ? 'ok-tag' : ''}`}>{a}</span> : <span className="tag warn">missing</span>);
  const columns = [
    { key: 'work_date', label: 'Date', show: (r) => cardLink(r), csv: (r) => r.work_date },
    { key: 'job', label: 'Job', get: jobLabel },
    { key: 'foreman_name', label: 'Foreman' },
    { key: 'employee_name', label: 'Employee', get: (r) => `${r.employee_name} #${r.employee_no}` },
    ...questions.map((q, i) => ({ key: `q${i}`, label: `Question ${i + 1}`, title: q.prompt, get: (r) => r.answers[q.id] || 'missing', show: (r) => answer(r.answers[q.id]) })),
    { key: 'signed', label: 'Signed', get: (r) => (r.signed ? 'Yes' : 'No') },
    { key: 'notes', label: 'Notes', get: (r) => r.notes.join('; ') },
  ];
  return (
    <Loading st={st}>
      {questions.length > 0 && (
        <ol className="hj-question-key small">
          {questions.map((q, i) => <li key={q.id}><b>Question {i + 1}:</b> {q.prompt}</li>)}
        </ol>
      )}
      <ResultTable rows={rows} columns={columns} initialSort={[{ key: 'work_date', dir: 'desc' }, { key: 'employee_name', dir: 'asc' }]} name={`signatures_${f.from}_${f.to}`} title="Signatures" empty={include === 'unsigned' ? 'Every employee has signed.' : undefined} />
    </Loading>
  );
}

// ---------------------------------------------------------------------------
// Materials and subs
// ---------------------------------------------------------------------------
export function MaterialsSubs({ f, mats = 'all', matText = '', subs = 'all', subText = '' }) {
  const st = useRows(async () => {
    const [m, s] = await Promise.all([
      mats === 'none' ? [] : fetchAll(() => common(db.from('v_material_detail').select('*'), f, { codeCol: 'cost_code' }).order('work_date')),
      subs === 'none' ? [] : fetchAll(() => common(db.from('v_sub_detail').select('*'), f, { codeCol: 'cost_code' }).order('work_date')),
    ]);
    return mergeMatSubs(
      m.filter((r) => mats !== 'custom' || matchesPeople(matText, r.item, r.material_code, r.vendor)),
      s.filter((r) => subs !== 'custom' || matchesPeople(subText, r.subcontractor, r.description)),
    );
  }, [fkey(f), mats, matText, subs, subText]);
  const rows = st.rows || [];
  const columns = [
    { key: 'work_date', label: 'Date', show: (r) => cardLink(r), csv: (r) => r.work_date },
    { key: 'type', label: 'Type' },
    { key: 'job', label: 'Job', get: jobLabel },
    { key: 'name', label: 'Material / Sub' },
    { key: 'description', label: 'Description' },
    { key: 'quantity', label: 'Qty', num: true, total: 'sum' },
    { key: 'unit', label: 'Unit' },
    { key: 'loads', label: 'Loads', num: true, total: 'sum' },
    { key: 'received_installed', label: 'Rec / inst' },
    { key: 'workers', label: 'Workers', num: true },
    { key: 'hours', label: 'Sub hours', num: true, total: 'sum' },
    { key: 'vendor', label: 'Vendor' },
    { key: 'ticket_number', label: 'Ticket' },
    { key: 'po_number', label: 'PO' },
    { key: 'cost_code', label: 'Cost code', show: (r) => codeLink(r.job_number, r.cost_code, r.cost_code, f) },
  ];
  return (
    <div className="stack">
      <Loading st={st}>
        <ResultTable rows={rows} columns={columns} initialSort={[{ key: 'work_date', dir: 'asc' }, { key: 'name', dir: 'asc' }]} name={`materials_subs_${f.from}_${f.to}`} title="Materials and Subs" />
      </Loading>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Costs By Tag (C7, office) / Quantities By Tag (C8): every card × cost code row, with the tags
// it carries. Setup Tags = the cost code's tags and the job's tags. Transaction tags are not
// stored yet (FB-C), so that column is blank. ?tag= starts the Setup Tags column filter.
// ---------------------------------------------------------------------------
export const TXN_TAG_NOTE = 'Transaction tags are not stored yet';
export function ByTag({ f, mode = 'qty', tagParam = '' }) {
  const { isOffice } = useSession();
  const costs$ = mode === 'cost' && isOffice;
  const st = useRows(async () => {
    const [prod, rangeCost] = await Promise.all([
      fetchAll(() => common(db.from('v_production').select('*'), f, { codeCol: 'code' }).order('work_date')),
      costs$ ? fetchAll(() => common(costLines(db.from('v_cost_detail')), f, { codeCol: 'cost_code' }).neq('line_type', 'quantity')) : [],
    ]);
    const [tags, foremen] = await Promise.all([
      loadSetupTags(prod.map((r) => r.cost_code_id), prod.map((r) => r.job_number)),
      loadForemanCodes(prod.map((r) => r.card_id)).catch(() => new Map()),
    ]);
    const cost = costByCode(rangeCost, (r) => r.card_cost_code_id);
    const rows = prod.map((r) => {
      const c = cost.get(r.id) || {};
      const setup = [...new Set([...(tags.byCode.get(r.cost_code_id) || []), ...(tags.byJob.get(r.job_number) || [])])].sort();
      return {
        ...r, foreman_code: foremen.get(r.card_id) || '', setup_tags: setup.join(', '), txn_tags: '',
        labor_cost: c.labor || 0, equipment_cost: c.equipment || 0, all_cost: c.total || 0,
      };
    });
    return { rows, tags: tags.tags };
  }, [fkey(f), costs$]);
  const rows = st.rows?.rows || [];
  const tagList = st.rows?.tags || [];
  // ?tag= may carry a tag id (older links) or a name.
  const start = tagParam ? (tagList.find((t) => t.id === tagParam)?.name || tagParam) : '';
  const money$ = (k, label) => ({ key: k, label, num: true, kind: 'money', total: 'sum', csv: (r) => Number(r[k] || 0).toFixed(2) });
  const date = { key: 'work_date', label: 'Date', show: (r) => cardLink(r), csv: (r) => r.work_date };
  const tagCols = [
    { key: 'setup_tags', label: 'Setup Tags' },
    { key: 'txn_tags', label: 'Transaction Tags', title: TXN_TAG_NOTE, show: () => <span className="muted" title={TXN_TAG_NOTE} /> },
    { key: 'internal_note', label: 'Internal Notes', band: 'Notes', cls: 'small' },
    { key: 'inspector_note', label: 'Public Notes', band: 'Notes', cls: 'small' },
  ];
  const columns = costs$ ? [
    date,
    { key: 'job_number', label: 'Job Code', band: 'Job' },
    { key: 'code', label: 'Cost Code', band: 'Cost Code', show: (r) => codeLink(r.job_number, r.code, r.code, f) },
    { key: 'quantity', label: 'Actual Quantity', num: true, total: 'sum' },
    { key: 'unit', label: 'Unit' },
    { key: 'foreman_code', label: 'Foreman Code', band: 'Foreman' },
    { key: 'labor_hours', label: 'Labor Actual Hours', num: true, total: 'sum' },
    money$('labor_cost', 'Labor Actual Cost'),
    { key: 'equipment_hours', label: 'Equipment Actual Hours', num: true, total: 'sum' },
    money$('equipment_cost', 'Equipment Actual Cost'),
    money$('all_cost', 'All Actual Cost'),
    ...tagCols,
  ] : [
    date,
    { key: 'job_number', label: 'Job Code', band: 'Job' },
    { key: 'foreman_code', label: 'Foreman Code', band: 'Foreman' },
    { key: 'code', label: 'Cost Code & Description', band: 'Cost Code', get: (r) => `${r.code}: ${r.description || ''}`.trim(), show: (r) => codeLink(r.job_number, r.code, `${r.code}: ${r.description || ''}`, f) },
    // HeavyJob's Quantities By Tag has no Show Totals: quantities mix units.
    { key: 'quantity', label: 'Quantity', num: true },
    { key: 'unit', label: 'Unit' },
    ...tagCols,
  ];
  return (
    <Loading st={st}>
      <ResultTable key={start} rows={rows} columns={columns} initialSort={{ key: 'work_date', dir: 'desc' }} initialFilters={start ? { setup_tags: start } : undefined}
        name={`${mode === 'cost' ? 'costs' : 'quantities'}_by_tag_${f.from}_${f.to}`} title={mode === 'cost' ? 'Costs By Tag Report' : 'Quantities By Tag Report'} />
      {st.rows && !tagList.length && <p className="small muted hj-report-foot">Tags are set up in Setup → Transaction Tags.</p>}
    </Loading>
  );
}
