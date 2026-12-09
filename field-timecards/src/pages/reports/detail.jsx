import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { db, must } from '../../lib/supabase.js';
import { useSession } from '../../lib/session.jsx';
import { niceDate, niceTime } from '../../lib/dates.js';
import {
  useFilters, Filters, common, like, fetchAll, useRows, GroupTable, CsvButton, Stats, GroupBy, Loading,
  n2, sum, rate, cardLink,
} from './kit.jsx';

const jobLabel = (r) => `${r.job_number} ${r.job_name || ''}`.trim();
const dayLabel = (r) => niceDate(r.work_date);

// ---------------------------------------------------------------------------
// Employee detail / Equipment detail: every hours entry, grouped as you like
// ---------------------------------------------------------------------------
export function HoursDetail({ kind }) {
  const emp = kind === 'employee';
  const [f, setF] = useFilters();
  const [g, setG] = useState(emp ? 'who' : 'who');
  const st = useRows(() => fetchAll(() => {
    let q = common(db.from('v_hours_detail').select('*').eq('row_type', kind), f);
    if (f.text.trim()) {
      q = emp
        ? q.or(`employee_name.ilike.${like(f.text)},employee_no.ilike.${like(f.text)}`)
        : q.or(`equipment_no.ilike.${like(f.text)},equipment_description.ilike.${like(f.text)}`);
    }
    return q.order('work_date').order('job_number');
  }), [f.from, f.to, f.job?.job_number, f.scope, f.text, kind]);

  const who = (r) => (emp ? `${r.employee_name} #${r.employee_no}` : `${r.equipment_no} ${r.equipment_description || ''}`);
  const groups = { who, job: jobLabel, day: dayLabel, code: (r) => `${r.cost_code} ${r.cost_code_description || ''}`, none: null };
  const columns = [
    { key: 'work_date', label: 'Date', show: (r) => cardLink(r), csv: (r) => r.work_date },
    { key: 'who', label: emp ? 'Employee' : 'Equipment', get: who },
    ...(emp ? [{ key: 'pay_class', label: 'Class' }] : []),
    { key: 'job', label: 'Job', get: jobLabel },
    { key: 'foreman_name', label: 'Foreman' },
    { key: 'code', label: 'Cost code', get: (r) => `${r.cost_code} ${r.cost_code_description || ''}` },
    { key: 'hours', label: 'Hours', num: true, total: 'sum' },
  ];
  const rows = st.rows || [];
  const people = new Set(rows.map(who)).size;
  return (
    <section className="panel stack">
      <Filters f={f} set={setF} show={['dates', 'job', 'scope', 'text']} textLabel={emp ? 'Employee' : 'Equipment'}>
        <GroupBy value={g} onChange={setG} options={[['who', emp ? 'Employee' : 'Equipment'], ['job', 'Job'], ['day', 'Date'], ['code', 'Cost code'], ['none', 'Nothing']]} />
        <CsvButton name={`${kind}_detail_${f.from}_${f.to}`} rows={rows} columns={columns} groupBy={groups[g]} />
      </Filters>
      <Loading st={st}>
        <Stats items={[[emp ? 'Employees' : 'Units', people], ['Hours', n2(sum(rows, 'hours'))], ['Days', new Set(rows.map((r) => r.work_date)).size], ['Jobs', new Set(rows.map((r) => r.job_number)).size]]} />
        <GroupTable rows={rows} columns={columns} groupBy={groups[g]} />
      </Loading>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Production analysis: quantity against hours, by cost code
// ---------------------------------------------------------------------------
export function Production() {
  const [f, setF] = useFilters();
  const [g, setG] = useState('code');
  const st = useRows(() => fetchAll(() => {
    let q = common(db.from('v_production').select('*'), f);
    if (f.text.trim()) q = q.or(`code.ilike.${like(f.text)},description.ilike.${like(f.text)}`);
    return q.order('work_date');
  }), [f.from, f.to, f.job?.job_number, f.scope, f.text]);
  const rows = st.rows || [];
  const rateTotal = (list) => rate(sum(list, 'quantity'), sum(list, 'labor_hours'));
  const groups = {
    code: (r) => `${r.code} ${r.description || ''}${r.unit ? ` (${r.unit})` : ''}`,
    job: jobLabel, foreman: (r) => r.foreman_name, none: null,
  };
  const columns = [
    { key: 'work_date', label: 'Date', show: (r) => cardLink(r), csv: (r) => r.work_date },
    { key: 'job', label: 'Job', get: jobLabel },
    { key: 'foreman_name', label: 'Foreman' },
    { key: 'code', label: 'Cost code', get: (r) => `${r.code} ${r.description || ''}` },
    { key: 'unit', label: 'Unit' },
    { key: 'quantity', label: 'Qty', num: true, total: 'sum' },
    { key: 'crew', label: 'Crew', num: true },
    { key: 'labor_hours', label: 'Labor hrs', num: true, total: 'sum' },
    { key: 'equipment_hours', label: 'Equip hrs', num: true, total: 'sum' },
    { key: 'units_per_labor_hour', label: 'Units / labor hr', num: true, total: rateTotal },
    { key: 'inspector_note', label: 'Inspector notes', cls: 'small' },
  ];
  return (
    <section className="panel stack">
      <Filters f={f} set={setF} show={['dates', 'job', 'scope', 'text']} textLabel="Cost code">
        <GroupBy value={g} onChange={setG} options={[['code', 'Cost code'], ['job', 'Job'], ['foreman', 'Foreman'], ['none', 'Nothing']]} />
        <CsvButton name={`production_${f.from}_${f.to}`} rows={rows} columns={columns} groupBy={groups[g]} />
      </Filters>
      <p className="small muted">Units per labor hour = quantity ÷ labor hours on that cost code. Subtotals use the totals, not an average of days. Mixing units (tons and feet) in one group makes the total quantity meaningless, so group by cost code.</p>
      <Loading st={st}><GroupTable rows={rows} columns={columns} groupBy={groups[g]} /></Loading>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Cost code detail: one job's cost code, day by day, and who charged it
// ---------------------------------------------------------------------------
export function CostCodeDetail() {
  const [f, setF] = useFilters({ from: '2000-01-01' });
  const [code, setCode] = useState('');
  const codes = useRows(async () => (f.job ? must(await db.from('v_production').select('code,description,unit').eq('job_number', f.job.job_number).limit(5000)) : []), [f.job?.job_number]);
  const codeList = useMemo(() => {
    const m = new Map();
    for (const c of codes.rows || []) if (!m.has(c.code)) m.set(c.code, c);
    return [...m.values()].sort((a, b) => a.code.localeCompare(b.code));
  }, [codes.rows]);
  const st = useRows(async () => {
    if (!f.job || !code) return null;
    const [days, hours] = await Promise.all([
      fetchAll(() => common(db.from('v_production').select('*'), f).eq('code', code).order('work_date')),
      fetchAll(() => common(db.from('v_hours_detail').select('*'), f).eq('cost_code', code).order('work_date')),
    ]);
    return { days, hours };
  }, [f.from, f.to, f.job?.job_number, f.scope, code]);
  const d = st.rows;
  const byWho = useMemo(() => {
    const m = new Map();
    for (const h of d?.hours || []) {
      const k = h.row_type === 'employee' ? `E|${h.employee_name}` : `Q|${h.equipment_no}`;
      if (!m.has(k)) m.set(k, { id: k, kind: h.row_type === 'employee' ? 'Employee' : 'Equipment', name: h.row_type === 'employee' ? `${h.employee_name} #${h.employee_no}` : `${h.equipment_no} ${h.equipment_description || ''}`, hours: 0, days: new Set() });
      const x = m.get(k); x.hours += Number(h.hours); x.days.add(h.work_date);
    }
    return [...m.values()].map((x) => ({ ...x, days: x.days.size })).sort((a, b) => a.kind.localeCompare(b.kind) || b.hours - a.hours);
  }, [d]);
  const dayCols = [
    { key: 'work_date', label: 'Date', show: (r) => cardLink(r), csv: (r) => r.work_date },
    { key: 'foreman_name', label: 'Foreman' },
    { key: 'quantity', label: 'Qty', num: true, total: 'sum' },
    { key: 'crew', label: 'Crew', num: true },
    { key: 'labor_hours', label: 'Labor hrs', num: true, total: 'sum' },
    { key: 'equipment_hours', label: 'Equip hrs', num: true, total: 'sum' },
    { key: 'units_per_labor_hour', label: 'Units / labor hr', num: true, total: (l) => rate(sum(l, 'quantity'), sum(l, 'labor_hours')) },
    { key: 'internal_note', label: 'Notes', cls: 'small' },
    { key: 'inspector_note', label: 'Inspector notes', cls: 'small' },
  ];
  const whoCols = [
    { key: 'kind', label: 'Type' }, { key: 'name', label: 'Name' },
    { key: 'days', label: 'Days', num: true }, { key: 'hours', label: 'Hours', num: true, total: 'sum' },
  ];
  const c = codeList.find((x) => x.code === code);
  return (
    <section className="panel stack">
      <Filters f={f} set={(fn) => { setF(fn); setCode(''); }} show={['job']} />
      <Filters f={f} set={setF} show={['dates', 'scope']}>
        <label>Cost code
          <select value={code} onChange={(e) => setCode(e.target.value)} disabled={!f.job}>
            <option value="">{f.job ? (codeList.length ? 'Choose…' : 'No cost codes on cards yet') : 'Pick a job first'}</option>
            {codeList.map((x) => <option key={x.code} value={x.code}>{x.code} {x.description}</option>)}
          </select>
        </label>
        {d && <CsvButton name={`cost_code_${f.job?.job_number}_${code}`} rows={d.days} columns={dayCols} />}
      </Filters>
      {!f.job || !code ? <p className="muted">Pick a job and a cost code.</p> : (
        <Loading st={st}>
          {d && <>
            <Stats items={[['Quantity', `${n2(sum(d.days, 'quantity'))} ${c?.unit || ''}`], ['Labor hours', n2(sum(d.days, 'labor_hours'))], ['Equipment hours', n2(sum(d.days, 'equipment_hours'))], ['Units / labor hr', n2(rate(sum(d.days, 'quantity'), sum(d.days, 'labor_hours')))], ['Days', d.days.length]]} />
            <h3>By day</h3>
            <GroupTable rows={d.days} columns={dayCols} />
            <h3>Who charged it</h3>
            <GroupTable rows={byWho} columns={whoCols} />
          </>}
        </Loading>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Time card history: every card with its status trail
// ---------------------------------------------------------------------------
export function CardHistory() {
  const [f, setF] = useFilters({ scope: 'all' });
  const [g, setG] = useState('none');
  const st = useRows(() => fetchAll(() => {
    let q = common(db.from('v_card_summary').select('*'), f);
    if (f.text.trim()) q = q.ilike('foreman_name', like(f.text));
    return q.order('work_date', { ascending: false }).order('job_number');
  }), [f.from, f.to, f.job?.job_number, f.scope, f.text]);
  const rows = st.rows || [];
  const trail = (r) => [
    `Started ${niceTime(r.created_at)}`,
    r.submitted_at && `Submitted ${niceTime(r.submitted_at)} by ${r.submitted_by}`,
    r.approved_at && `Approved ${niceTime(r.approved_at)} by ${r.approved_by}`,
    r.rejected_at && `Rejected ${niceTime(r.rejected_at)} by ${r.rejected_by}: ${r.reject_reason || ''}`,
    r.sent_to_payroll_at && `Sent to payroll ${niceTime(r.sent_to_payroll_at)}`,
  ].filter(Boolean);
  const groups = { none: null, job: jobLabel, foreman: (r) => r.foreman_name, status: (r) => r.status.replace(/_/g, ' '), day: dayLabel };
  const columns = [
    { key: 'work_date', label: 'Date', show: (r) => cardLink(r), csv: (r) => r.work_date },
    { key: 'job', label: 'Job', get: jobLabel },
    { key: 'foreman_name', label: 'Foreman' },
    { key: 'status', label: 'Status', show: (r) => <span className={`status s-${r.status}`}>{r.status.replace(/_/g, ' ')}</span> },
    { key: 'crew_count', label: 'Crew', num: true },
    { key: 'labor_hours', label: 'Labor hrs', num: true, total: 'sum' },
    { key: 'equipment_hours', label: 'Equip hrs', num: true, total: 'sum' },
    { key: 'trail', label: 'History', cls: 'small', show: (r) => <>{trail(r).map((t, i) => <div key={i}>{t}</div>)}<Link to={`/card/${r.id}`} className="small">full change log</Link></>, csv: (r) => trail(r).join('; ') },
  ];
  const by = (s) => rows.filter((r) => r.status === s).length;
  return (
    <section className="panel stack">
      <Filters f={f} set={setF} show={['dates', 'job', 'scope', 'text']} textLabel="Foreman">
        <GroupBy value={g} onChange={setG} options={[['none', 'Nothing'], ['status', 'Status'], ['job', 'Job'], ['foreman', 'Foreman'], ['day', 'Date']]} />
        <CsvButton name={`card_history_${f.from}_${f.to}`} rows={rows} columns={columns} groupBy={groups[g]} />
      </Filters>
      <Loading st={st}>
        <Stats items={[['Cards', rows.length], ['Draft', by('draft')], ['Submitted', by('submitted')], ['Approved', by('approved')], ['Rejected', by('rejected')], ['Sent to payroll', by('sent_to_payroll')]]} />
        <GroupTable rows={rows} columns={columns} groupBy={groups[g]} />
      </Loading>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Signatures: crew sign-off answers
// ---------------------------------------------------------------------------
export function Signatures() {
  const [f, setF] = useFilters();
  const [only, setOnly] = useState('problems');
  const st = useRows(() => fetchAll(() => {
    let q = common(db.from('v_signoff_detail').select('*'), f);
    if (f.text.trim()) q = q.ilike('employee_name', like(f.text));
    return q.order('work_date', { ascending: false }).order('job_number').order('employee_name').order('sort');
  }), [f.from, f.to, f.job?.job_number, f.scope, f.text]);
  const all = st.rows || [];
  const rows = only === 'problems' ? all.filter((r) => !r.answer || r.answer === 'no') : all;
  const columns = [
    { key: 'work_date', label: 'Date', show: (r) => cardLink(r), csv: (r) => r.work_date },
    { key: 'job', label: 'Job', get: jobLabel },
    { key: 'foreman_name', label: 'Foreman' },
    { key: 'employee_name', label: 'Employee' },
    { key: 'prompt', label: 'Question', cls: 'small' },
    { key: 'answer', label: 'Answer', show: (r) => (r.answer ? <span className={`tag ${r.answer === 'no' ? 'bad-tag' : r.answer === 'yes' ? 'ok-tag' : ''}`}>{r.answer}</span> : <span className="tag warn">missing</span>), csv: (r) => r.answer || 'missing' },
    { key: 'note', label: 'Note', cls: 'small' },
    { key: 'answered_at', label: 'Answered', show: (r) => niceTime(r.answered_at), csv: (r) => r.answered_at },
  ];
  const cardKey = (r) => `${niceDate(r.work_date)} · ${jobLabel(r)} · ${r.foreman_name}`;
  return (
    <section className="panel stack">
      <Filters f={f} set={setF} show={['dates', 'job', 'scope', 'text']} textLabel="Employee">
        <label>Show
          <select value={only} onChange={(e) => setOnly(e.target.value)}>
            <option value="problems">Only "No" and missing</option>
            <option value="all">Every answer</option>
          </select>
        </label>
        <CsvButton name={`signoffs_${f.from}_${f.to}`} rows={rows} columns={columns} />
      </Filters>
      <Loading st={st}>
        <Stats items={[['Answers', all.filter((r) => r.answer).length], ['Yes', all.filter((r) => r.answer === 'yes').length], ['No', all.filter((r) => r.answer === 'no').length], ['Waived', all.filter((r) => r.answer === 'waived').length], ['Missing', all.filter((r) => !r.answer).length]]} />
        <GroupTable rows={rows} columns={columns} groupBy={cardKey} empty={only === 'problems' ? 'No "No" answers and nothing missing.' : undefined} />
      </Loading>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Materials and subs
// ---------------------------------------------------------------------------
export function MaterialsSubs() {
  const [f, setF] = useFilters();
  const [what, setWhat] = useState('materials');
  const [g, setG] = useState('item');
  const mats = what === 'materials';
  const st = useRows(() => fetchAll(() => {
    let q = common(db.from(mats ? 'v_material_detail' : 'v_sub_detail').select('*'), f);
    if (f.text.trim()) q = mats ? q.or(`item.ilike.${like(f.text)},vendor.ilike.${like(f.text)}`) : q.or(`subcontractor.ilike.${like(f.text)},description.ilike.${like(f.text)}`);
    return q.order('work_date');
  }), [f.from, f.to, f.job?.job_number, f.scope, f.text, what]);
  const rows = st.rows || [];
  const groups = mats
    ? { item: (r) => `${r.item || '—'}${r.unit ? ` (${r.unit})` : ''}`, vendor: (r) => r.vendor || '—', job: jobLabel, day: dayLabel, code: (r) => r.cost_code || 'No cost code', none: null }
    : { item: (r) => r.subcontractor || '—', job: jobLabel, day: dayLabel, code: (r) => r.cost_code || 'No cost code', none: null };
  const columns = mats ? [
    { key: 'work_date', label: 'Date', show: (r) => cardLink(r), csv: (r) => r.work_date },
    { key: 'job', label: 'Job', get: jobLabel },
    { key: 'item', label: 'Material' },
    { key: 'quantity', label: 'Qty', num: true, total: 'sum' },
    { key: 'unit', label: 'Unit' },
    { key: 'loads', label: 'Loads', num: true, total: 'sum' },
    { key: 'received_installed', label: 'Rec / inst' },
    { key: 'vendor', label: 'Vendor' },
    { key: 'ticket_number', label: 'Ticket' },
    { key: 'po_number', label: 'PO' },
    { key: 'cost_code', label: 'Cost code' },
  ] : [
    { key: 'work_date', label: 'Date', show: (r) => cardLink(r), csv: (r) => r.work_date },
    { key: 'job', label: 'Job', get: jobLabel },
    { key: 'subcontractor', label: 'Subcontractor' },
    { key: 'description', label: 'Work' },
    { key: 'quantity', label: 'Qty', num: true, total: 'sum' },
    { key: 'unit', label: 'Unit' },
    { key: 'workers', label: 'Workers', num: true },
    { key: 'hours', label: 'Hours', num: true, total: 'sum' },
    { key: 'po_number', label: 'PO' },
    { key: 'ticket_number', label: 'Ticket' },
    { key: 'cost_code', label: 'Cost code' },
  ];
  return (
    <section className="panel stack">
      <div className="seg">
        <button className={mats ? 'on' : ''} onClick={() => { setWhat('materials'); setG('item'); }}>Materials</button>
        <button className={!mats ? 'on' : ''} onClick={() => { setWhat('subs'); setG('item'); }}>Subcontractors</button>
      </div>
      <Filters f={f} set={setF} show={['dates', 'job', 'scope', 'text']} textLabel={mats ? 'Material or vendor' : 'Sub or work'}>
        <GroupBy value={g} onChange={setG} options={mats
          ? [['item', 'Material'], ['vendor', 'Vendor'], ['job', 'Job'], ['day', 'Date'], ['code', 'Cost code'], ['none', 'Nothing']]
          : [['item', 'Subcontractor'], ['job', 'Job'], ['day', 'Date'], ['code', 'Cost code'], ['none', 'Nothing']]} />
        <CsvButton name={`${what}_${f.from}_${f.to}`} rows={rows} columns={columns} groupBy={groups[g]} />
      </Filters>
      <Loading st={st}><GroupTable rows={rows} columns={columns} groupBy={groups[g]} /></Loading>
    </section>
  );
}

// ---------------------------------------------------------------------------
// By tag: production and hours for every cost code or job carrying a tag
// ---------------------------------------------------------------------------
export function ByTag() {
  const { isOffice } = useSession();
  const [f, setF] = useFilters();
  const [g, setG] = useState('code');
  const tags = useRows(async () => must(await db.from('tag').select('id,name,applies_to').eq('active', true).order('name')), []);
  const st = useRows(async () => {
    if (!f.tag) return [];
    const [prod, costs] = await Promise.all([
      fetchAll(() => common(db.from('v_tag_rollup').select('*').eq('tag_id', f.tag), f).order('work_date')),
      // Costs are office only; the view returns nothing to anyone else.
      isOffice ? fetchAll(() => common(db.from('v_tag_cost').select('tagged_by,card_id,card_cost_code_id,job_number,work_date,cost_code,line_type,cost,cost_missing').eq('tag_id', f.tag), f)) : [],
    ]);
    // Line each card cost code's cost up with its production row.
    const byKey = {};
    for (const c of costs) {
      const k = `${c.tagged_by}|${c.card_id}|${c.card_cost_code_id || ''}|${c.cost_code || ''}`;
      const t = (byKey[k] ||= { labor_cost: 0, equipment_cost: 0, material_cost: 0, sub_cost: 0, missing: 0 });
      t[`${c.line_type}_cost`] += Number(c.cost || 0);
      if (c.cost_missing) t.missing += 1;
    }
    const rows = prod.map((r) => {
      const k = `${r.tagged_by}|${r.card_id}|${r.card_cost_code_id || ''}|${r.code || ''}`;
      const t = byKey[k];
      delete byKey[k];
      return t ? { ...r, ...t, total_cost: t.labor_cost + t.equipment_cost + t.material_cost + t.sub_cost } : r;
    });
    // Costs with no production row (for example materials with no cost code on a job tag).
    for (const [k, t] of Object.entries(byKey)) {
      const [taggedBy, cardId, , code] = k.split('|');
      const c = costs.find((x) => x.card_id === cardId);
      const p = prod.find((x) => x.card_id === cardId) || {};
      rows.push({ id: k, tagged_by: taggedBy, card_id: cardId, code: code || '', description: code ? '' : '(no cost code)', job_number: p.job_number || c?.job_number,
        job_name: p.job_name, work_date: p.work_date || c?.work_date, ...t, total_cost: t.labor_cost + t.equipment_cost + t.material_cost + t.sub_cost });
    }
    return rows;
  }, [f.tag, f.from, f.to, f.job?.job_number, f.scope, isOffice]);
  const rows = st.rows || [];
  const groups = { code: (r) => `${r.code} ${r.description || ''}${r.unit ? ` (${r.unit})` : ''}`, job: jobLabel, day: dayLabel, none: null };
  const $ = (v) => (v == null || v === '' ? '' : Number(v).toLocaleString('en-US', { style: 'currency', currency: 'USD' }));
  const money = (k, label) => ({ key: k, label, num: true, total: 'sum', fmt: $, show: (r) => $(r[k]), csv: (r) => (r[k] == null ? '' : Number(r[k]).toFixed(2)) });
  const columns = [
    { key: 'work_date', label: 'Date', show: (r) => (r.work_date ? cardLink(r) : ''), csv: (r) => r.work_date },
    { key: 'job', label: 'Job', get: jobLabel },
    { key: 'code', label: 'Cost code', get: (r) => `${r.code} ${r.description || ''}` },
    { key: 'tagged_by', label: 'Tagged on', get: (r) => (r.tagged_by === 'job' ? 'Job' : 'Cost code') },
    { key: 'quantity', label: 'Qty', num: true, total: 'sum' },
    { key: 'unit', label: 'Unit' },
    { key: 'labor_hours', label: 'Labor hrs', num: true, total: 'sum' },
    { key: 'equipment_hours', label: 'Equip hrs', num: true, total: 'sum' },
    ...(isOffice ? [money('labor_cost', 'Labor $'), money('equipment_cost', 'Equip $'), money('material_cost', 'Material $'), money('sub_cost', 'Sub $'), money('total_cost', 'Total $')] : []),
  ];
  const missing = rows.reduce((s, r) => s + (r.missing || 0), 0);
  const tagName = (tags.rows || []).find((t) => t.id === f.tag)?.name || 'tag';
  return (
    <section className="panel stack">
      <Filters f={f} set={setF} show={['tag', 'dates', 'job', 'scope']} tags={tags.rows}>
        <GroupBy value={g} onChange={setG} options={[['code', 'Cost code'], ['job', 'Job'], ['day', 'Date'], ['none', 'Nothing']]} />
        <CsvButton name={`tag_${tagName}_${f.from}_${f.to}`} rows={rows} columns={columns} groupBy={groups[g]} />
      </Filters>
      {tags.rows && !tags.rows.length && <p className="muted">No tags yet. An admin adds them in Setup → Tags, then tags cost codes and jobs.</p>}
      {!f.tag ? <p className="muted">Choose a tag.</p> : (
        <Loading st={st}>
          <Stats items={[['Labor hours', n2(sum(rows, 'labor_hours'))], ['Equipment hours', n2(sum(rows, 'equipment_hours'))], ...(isOffice ? [['Total cost', $(sum(rows, 'total_cost'))]] : []), ['Jobs', new Set(rows.map((r) => r.job_number).filter(Boolean)).size], ['Days', new Set(rows.map((r) => r.work_date).filter(Boolean)).size]]} />
          {isOffice && <p className="small muted">Costs are office only: wages or equipment rates with workers comp and adjustments, and material and sub costs.{missing ? ` ${missing} line${missing === 1 ? ' has' : 's have'} no cost yet (see Cost export).` : ''}</p>}
          <GroupTable rows={rows} columns={columns} groupBy={groups[g]} />
        </Loading>
      )}
    </section>
  );
}
