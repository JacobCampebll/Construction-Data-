import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { db } from '../../lib/supabase.js';
import { useSession } from '../../lib/session.jsx';
import { niceDate, niceTime } from '../../lib/dates.js';
import {
  common, fetchAll, useRows, Stats, GroupBy, Loading, ResultTable,
  n2, sum, rate, cardLink,
} from './kit.jsx';
import { matchesPeople } from './panel.jsx';
import { signaturePivot, mergeMatSubs } from '../../lib/reportCalc.js';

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
const dayLabel = (r) => niceDate(r.work_date);

// ---------------------------------------------------------------------------
// Employee detail / Equipment detail: every hours entry, grouped as you like
// ---------------------------------------------------------------------------
export function HoursDetail({ kind, f, who: whoMode = 'all', whoText = '' }) {
  const emp = kind === 'employee';
  const [g, setG] = useState('none');
  const inactive = useInactive(emp ? 'employee' : 'equipment', whoMode === 'active');
  const st = useRows(() => fetchAll(() => common(db.from('v_hours_detail').select('*').eq('row_type', kind), f, { codeCol: 'cost_code' })
    .order('work_date').order('job_number')), [fkey(f), kind]);

  const who = (r) => (emp ? `${r.employee_name} #${r.employee_no}` : `${r.equipment_no} ${r.equipment_description || ''}`);
  const groups = { who, job: jobLabel, day: dayLabel, code: (r) => `${r.cost_code} ${r.cost_code_description || ''}`, none: null };
  const columns = [
    { key: 'work_date', label: 'Date', show: (r) => cardLink(r), csv: (r) => r.work_date },
    { key: 'who', label: emp ? 'Employee' : 'Equipment', get: who },
    ...(emp ? [{ key: 'pay_class', label: 'Class' }] : []),
    { key: 'job', label: 'Job', get: jobLabel },
    { key: 'foreman_name', label: 'Foreman' },
    { key: 'code', label: 'Cost code', get: (r) => `${r.cost_code} ${r.cost_code_description || ''}` },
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
  const people = new Set(rows.map(who)).size;
  return (
    <div className="stack">
      <div className="filter-row no-print">
        <GroupBy value={g} onChange={setG} options={[['none', 'Nothing'], ['who', emp ? 'Employee' : 'Equipment'], ['job', 'Job'], ['day', 'Date'], ['code', 'Cost code']]} />
      </div>
      <Loading st={st}>
        <Stats items={[[emp ? 'Employees' : 'Units', people], ['Hours', n2(sum(rows, 'hours'))], ['Days', new Set(rows.map((r) => r.work_date)).size], ['Jobs', new Set(rows.map((r) => r.job_number)).size]]} />
        <ResultTable rows={rows} columns={columns} groupBy={groups[g]} name={`${kind}_detail_${f.from}_${f.to}`} />
      </Loading>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Production analysis: quantity against hours, by cost code
// ---------------------------------------------------------------------------
export function ProductionDetail({ f, rows: given, st: givenSt }) {
  const [g, setG] = useState('code');
  const own = useRows(async () => (given ? null : fetchAll(() => common(db.from('v_production').select('*'), f, { codeCol: 'code' }).order('work_date'))), [fkey(f), Boolean(given)]);
  const st = givenSt || own;
  const rows = given || st.rows || [];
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
    <div className="stack">
      <div className="filter-row no-print">
        <GroupBy value={g} onChange={setG} options={[['code', 'Cost code'], ['job', 'Job'], ['foreman', 'Foreman'], ['none', 'Nothing']]} />
      </div>
      <p className="small muted">Units per labor hour = quantity ÷ labor hours on that cost code. Subtotals use the totals, not an average of days.</p>
      <Loading st={st}><ResultTable rows={rows} columns={columns} groupBy={groups[g]} name={`production_${f.from}_${f.to}`} /></Loading>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Cost code detail: one job's cost code, day by day, and who charged it
// ---------------------------------------------------------------------------
export function CostCodeDetail({ f }) {
  const st = useRows(async () => {
    const [days, hours] = await Promise.all([
      fetchAll(() => common(db.from('v_production').select('*'), f, { codeCol: 'code' }).order('work_date')),
      fetchAll(() => common(db.from('v_hours_detail').select('*'), f, { codeCol: 'cost_code' }).order('work_date')),
    ]);
    return { days, hours };
  }, [fkey(f)]);
  const d = st.rows;
  const codeOf = (r) => `${r.job_number} · ${r.code ?? r.cost_code} ${(r.description ?? r.cost_code_description) || ''}${r.unit ? ` (${r.unit})` : ''}`;
  const byWho = useMemo(() => {
    const m = new Map();
    for (const h of d?.hours || []) {
      const who = h.row_type === 'employee' ? `E|${h.employee_name}` : `Q|${h.equipment_no}`;
      const k = `${h.job_number}|${h.cost_code}|${who}`;
      if (!m.has(k)) m.set(k, { id: k, job_number: h.job_number, cost_code: h.cost_code, cost_code_description: h.cost_code_description, kind: h.row_type === 'employee' ? 'Employee' : 'Equipment', name: h.row_type === 'employee' ? `${h.employee_name} #${h.employee_no}` : `${h.equipment_no} ${h.equipment_description || ''}`, hours: 0, days: new Set() });
      const x = m.get(k); x.hours += Number(h.hours); x.days.add(h.work_date);
    }
    return [...m.values()].map((x) => ({ ...x, days: x.days.size })).sort((a, b) => a.kind.localeCompare(b.kind) || b.hours - a.hours);
  }, [d]);
  const dayCols = [
    { key: 'work_date', label: 'Date', show: (r) => cardLink(r), csv: (r) => r.work_date },
    { key: 'foreman_name', label: 'Foreman' },
    { key: 'quantity', label: 'Qty', num: true, total: 'sum' },
    { key: 'unit', label: 'Unit' },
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
  return (
    <Loading st={st}>
      {d && <>
        <Stats items={[['Cost codes', new Set(d.days.map((r) => `${r.job_number}|${r.code}`)).size], ['Quantity', n2(sum(d.days, 'quantity'))], ['Labor hours', n2(sum(d.days, 'labor_hours'))], ['Equipment hours', n2(sum(d.days, 'equipment_hours'))], ['Units / labor hr', n2(rate(sum(d.days, 'quantity'), sum(d.days, 'labor_hours')))], ['Days', new Set(d.days.map((r) => r.work_date)).size]]} />
        <h3>By day</h3>
        <ResultTable rows={d.days} columns={dayCols} groupBy={codeOf} name={`cost_code_detail_${f.from}_${f.to}`} empty="No cost code entries for these filters." />
        <h3>Who charged it</h3>
        <ResultTable rows={byWho} columns={whoCols} groupBy={codeOf} name={`cost_code_who_${f.from}_${f.to}`} empty="No hours for these filters." />
      </>}
    </Loading>
  );
}

// ---------------------------------------------------------------------------
// Time card history: every card with its status trail
// ---------------------------------------------------------------------------
export function CardHistory({ f, onlyChanged = false }) {
  const [g, setG] = useState('none');
  const st = useRows(() => fetchAll(() => common(db.from('v_card_summary').select('*'), f)
    .order('work_date', { ascending: false }).order('job_number')), [fkey(f)]);
  // Changed after approval: edited a minute or more after it was approved.
  const rows = (st.rows || []).filter((r) => !onlyChanged || (r.approved_at && new Date(r.updated_at) - new Date(r.approved_at) > 60000));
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
    <div className="stack">
      <div className="filter-row no-print">
        <GroupBy value={g} onChange={setG} options={[['none', 'Nothing'], ['status', 'Status'], ['job', 'Job'], ['foreman', 'Foreman'], ['day', 'Date']]} />
      </div>
      <Loading st={st}>
        <Stats items={[['Cards', rows.length], ['Draft', by('draft')], ['Submitted', by('submitted')], ['Approved', by('approved')], ['Rejected', by('rejected')], ['Sent to payroll', by('sent_to_payroll')]]} />
        <ResultTable rows={rows} columns={columns} groupBy={groups[g]} name={`card_history_${f.from}_${f.to}`} />
      </Loading>
    </div>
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
      <Stats items={[['Employees', rows.length], ['Signed', rows.filter((r) => r.signed).length], ['Not signed', rows.filter((r) => !r.signed).length], ['"No" answers', all.filter((r) => r.answer === 'no').length]]} />
      {questions.length > 0 && (
        <ol className="hj-question-key small">
          {questions.map((q, i) => <li key={q.id}><b>Question {i + 1}:</b> {q.prompt}</li>)}
        </ol>
      )}
      <ResultTable rows={rows} columns={columns} name={`signatures_${f.from}_${f.to}`} empty={include === 'unsigned' ? 'Every employee has signed.' : undefined} />
    </Loading>
  );
}

// ---------------------------------------------------------------------------
// Materials and subs
// ---------------------------------------------------------------------------
export function MaterialsSubs({ f, mats = 'all', matText = '', subs = 'all', subText = '' }) {
  const [g, setG] = useState('none');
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
  const groups = { type: (r) => r.type, item: (r) => `${r.name || '—'}${r.unit ? ` (${r.unit})` : ''}`, vendor: (r) => r.vendor || '—', job: jobLabel, day: dayLabel, code: (r) => r.cost_code || 'No cost code', none: null };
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
    { key: 'cost_code', label: 'Cost code' },
  ];
  return (
    <div className="stack">
      <div className="filter-row no-print">
        <GroupBy value={g} onChange={setG} options={[['none', 'Nothing'], ['type', 'Material / Sub'], ['item', 'Item'], ['vendor', 'Vendor'], ['job', 'Job'], ['day', 'Date'], ['code', 'Cost code']]} />
      </div>
      <Loading st={st}>
        <Stats items={[['Material lines', rows.filter((r) => r.type === 'Material').length], ['Subcontract lines', rows.filter((r) => r.type !== 'Material').length], ['Loads', n2(sum(rows, 'loads'))], ['Sub hours', n2(sum(rows, 'hours'))]]} />
        <ResultTable rows={rows} columns={columns} groupBy={groups[g]} name={`materials_subs_${f.from}_${f.to}`} />
      </Loading>
    </div>
  );
}

// ---------------------------------------------------------------------------
// By tag: production and hours for every cost code or job carrying a tag
// ---------------------------------------------------------------------------
// mode 'cost' (office: dollars) or 'qty' (quantities and hours).
export function ByTag({ f, mode = 'qty', tags }) {
  const { isOffice } = useSession();
  const costs$ = mode === 'cost' && isOffice;
  const allTags = !f.tag;
  // "All tags" groups by tag, then cost code; one tag starts grouped by cost code.
  const [g, setG] = useState(allTags ? 'tag' : 'code');
  useEffect(() => { setG(allTags ? 'tag' : 'code'); }, [allTags]);
  const st = useRows(async () => {
    const one = (q) => (f.tag ? q.eq('tag_id', f.tag) : q);
    const [prod, costs] = await Promise.all([
      fetchAll(() => common(one(db.from('v_tag_rollup').select('*')), f, { codeCol: 'code' }).order('work_date')),
      // Costs are office only; the view returns nothing to anyone else.
      costs$ ? fetchAll(() => common(one(db.from('v_tag_cost').select('tag_id,tagged_by,card_id,card_cost_code_id,job_number,work_date,cost_code,line_type,cost,cost_missing')), f)) : [],
    ]);
    // Line each card cost code's cost up with its production row.
    const byKey = {};
    for (const c of costs) {
      const k = `${c.tag_id || ''}|${c.tagged_by}|${c.card_id}|${c.card_cost_code_id || ''}|${c.cost_code || ''}`;
      const t = (byKey[k] ||= { labor_cost: 0, equipment_cost: 0, material_cost: 0, sub_cost: 0, missing: 0 });
      t[`${c.line_type}_cost`] += Number(c.cost || 0);
      if (c.cost_missing) t.missing += 1;
    }
    const rows = prod.map((r) => {
      const k = `${r.tag_id || ''}|${r.tagged_by}|${r.card_id}|${r.card_cost_code_id || ''}|${r.code || ''}`;
      const t = byKey[k];
      delete byKey[k];
      return t ? { ...r, ...t, total_cost: t.labor_cost + t.equipment_cost + t.material_cost + t.sub_cost } : r;
    });
    // Costs with no production row (for example materials with no cost code on a job tag).
    for (const [k, t] of Object.entries(byKey)) {
      const [tagId, taggedBy, cardId, , code] = k.split('|');
      const c = costs.find((x) => x.card_id === cardId);
      const p = prod.find((x) => x.card_id === cardId) || {};
      rows.push({ id: k, tag_id: tagId, tag: (tags || []).find((x) => x.id === tagId)?.name, tagged_by: taggedBy, card_id: cardId, code: code || '', description: code ? '' : '(no cost code)', job_number: p.job_number || c?.job_number,
        job_name: p.job_name, work_date: p.work_date || c?.work_date, ...t, total_cost: t.labor_cost + t.equipment_cost + t.material_cost + t.sub_cost });
    }
    return rows;
  }, [fkey(f), costs$]);
  const rows = st.rows || [];
  const codeLabel = (r) => `${r.code} ${r.description || ''}${r.unit ? ` (${r.unit})` : ''}`;
  const tagOf = (r) => r.tag || (tags || []).find((x) => x.id === r.tag_id)?.name || 'Tag';
  const groups = { tag: (r) => `${tagOf(r)} · ${codeLabel(r)}`, code: codeLabel, job: jobLabel, day: dayLabel, none: null };
  const $ = (v) => (v == null || v === '' ? '' : Number(v).toLocaleString('en-US', { style: 'currency', currency: 'USD' }));
  const money = (k, label) => ({ key: k, label, num: true, total: 'sum', fmt: $, show: (r) => $(r[k]), csv: (r) => (r[k] == null ? '' : Number(r[k]).toFixed(2)) });
  const columns = [
    { key: 'work_date', label: 'Date', show: (r) => (r.work_date ? cardLink(r) : ''), csv: (r) => r.work_date },
    { key: 'job', label: 'Job', get: jobLabel },
    { key: 'code', label: 'Cost code', get: (r) => `${r.code} ${r.description || ''}` },
    { key: 'tagged_by', label: 'Tagged on', get: (r) => (r.tagged_by === 'job' ? 'Job' : 'Cost code') },
    ...(costs$ ? [] : [{ key: 'quantity', label: 'Qty', num: true, total: 'sum' }, { key: 'unit', label: 'Unit' }]),
    { key: 'labor_hours', label: 'Labor hrs', num: true, total: 'sum' },
    { key: 'equipment_hours', label: 'Equip hrs', num: true, total: 'sum' },
    ...(costs$ ? [money('labor_cost', 'Labor $'), money('equipment_cost', 'Equip $'), money('material_cost', 'Material $'), money('sub_cost', 'Sub $'), money('total_cost', 'Total $')] : []),
  ];
  const missing = rows.reduce((s, r) => s + (r.missing || 0), 0);
  const tagName = (tags || []).find((t) => t.id === f.tag)?.name || (allTags ? 'all_tags' : 'tag');
  return (
    <div className="stack">
      <div className="filter-row no-print">
        <GroupBy value={g} onChange={setG} options={[['tag', 'Tag, then cost code'], ['code', 'Cost code'], ['job', 'Job'], ['day', 'Date'], ['none', 'Nothing']]} />
      </div>
      {tags && !tags.length && <p className="muted">No tags yet. An admin adds them in Setup → Transaction Tags, then tags cost codes and jobs.</p>}
      {allTags && <p className="small muted">All tags. A cost code or job with more than one tag shows under each of its tags.</p>}
      {(
        <Loading st={st}>
          <Stats items={[['Labor hours', n2(sum(rows, 'labor_hours'))], ['Equipment hours', n2(sum(rows, 'equipment_hours'))], ...(costs$ ? [['Total cost', $(sum(rows, 'total_cost'))]] : []), ['Jobs', new Set(rows.map((r) => r.job_number).filter(Boolean)).size], ['Days', new Set(rows.map((r) => r.work_date).filter(Boolean)).size]]} />
          {costs$ && <p className="small muted">Costs are office only: wages or equipment rates with workers comp and adjustments, and material and sub costs.{missing ? ` ${missing} line${missing === 1 ? ' has' : 's have'} no cost yet (see Cost export).` : ''}</p>}
          <ResultTable rows={rows} columns={columns} groupBy={groups[g]} name={`tag_${tagName}_${f.from}_${f.to}`} />
        </Loading>
      )}
    </div>
  );
}
