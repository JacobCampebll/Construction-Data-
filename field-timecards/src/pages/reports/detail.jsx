import { useEffect, useMemo, useState } from 'react';
import { db } from '../../lib/supabase.js';
import { useSession } from '../../lib/session.jsx';
import {
  common, fetchAll, useRows, Loading, ResultTable,
  sum, rate, h2, q3, cardLink, codeLink,
} from './kit.jsx';
import { matchesPeople } from './panel.jsx';
import { loadJobToDate, loadForemanCodes, loadSetupTags, costLines, inBatches } from './data.js';
import { loadTxnTags } from '../../lib/txnTags.js';
import {
  costByCode, costExpectations, round, COST_NOTE, signaturesByEmployeeDay, hoursAsOf, splitMatSubs, isMaterialType,
} from '../../lib/reportCalc.js';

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
// Employee Detail (G1) / Equipment Detail (G4): every hours entry with HeavyJob's columns.
// Employee hours split into Regular / OT / 2nd OT from card_hours.ot_hours and ot2_hours
// (Regular = hours - OT - 2nd OT). Equipment Rate 2 / Rate 3 and Start/Stop stay blank
// (FB-G4). reviewed: 'yes' | 'no' keeps cards by accounting_reviewed_at (G2).
// ---------------------------------------------------------------------------
export const NOT_RECORDED = 'Not recorded in TACCon';
const otNum = (v) => Number(v || 0);
export const regularHours = (r) => Math.round((otNum(r.hours) - otNum(r.ot_hours) - otNum(r.ot2_hours)) * 100) / 100;
// v_hours_detail rows with ot_hours / ot2_hours from card_hours (matched on the entry id).
export function withOvertime(rows = [], split = []) {
  const by = new Map(split.map((h) => [h.id, h]));
  return rows.map((r) => {
    const h = by.get(r.id);
    return h ? { ...r, ot_hours: otNum(h.ot_hours), ot2_hours: otNum(h.ot2_hours) } : { ot_hours: 0, ot2_hours: 0, ...r };
  });
}
export function hoursDetailColumns(kind, f = {}) {
  const emp = kind === 'employee';
  const blank = (key, label, band) => ({ key, label, band, num: true, total: 'sum', title: NOT_RECORDED, get: () => 0, show: () => '', csv: () => '' });
  const date = { key: 'work_date', label: 'Date', show: (r) => cardLink(r), csv: (r) => r.work_date };
  const code = { key: 'cost_code', label: emp ? 'Cost Code' : 'Code', band: emp ? undefined : 'Cost Code', show: (r) => codeLink(r.job_number, r.cost_code, r.cost_code, f) };
  return emp ? [
    { key: 'employee_no', label: 'Employee Code' },
    { key: 'employee_name', label: 'Employee Name' },
    date,
    { key: 'job_number', label: 'Job Code' },
    { key: 'foreman_name', label: 'Foreman Name' },
    { key: 'pay_class', label: 'Pay Class Code' },
    code,
    { key: 'regular', label: 'Regular', band: 'Hours', num: true, total: 'sum', get: regularHours },
    { key: 'ot_hours', label: 'OT', band: 'Hours', num: true, total: 'sum', get: (r) => otNum(r.ot_hours) },
    { key: 'ot2_hours', label: '2nd OT', band: 'Hours', num: true, total: 'sum', get: (r) => otNum(r.ot2_hours) },
    { key: 'start_stop', label: 'Start/Stop Times', title: NOT_RECORDED, get: () => '', show: () => <span className="muted" title={NOT_RECORDED} /> },
  ] : [
    { key: 'equipment_no', label: 'Code', band: 'Equipment' },
    { key: 'equipment_description', label: 'Description', band: 'Equipment' },
    date,
    { key: 'job_number', label: 'Code', band: 'Job' },
    { key: 'foreman_name', label: 'Name', band: 'Foreman' },
    code,
    { key: 'hours', label: 'Total (Rate 1)', band: 'Hours by Rate', num: true, total: 'sum' },
    blank('rate2', 'Ownership (Rate 2)', 'Hours by Rate'),
    blank('rate3', 'Operating (Rate 3)', 'Hours by Rate'),
  ];
}

export function HoursDetail({ kind, f, who: whoMode = 'all', whoText = '', reviewed = null }) {
  const emp = kind === 'employee';
  const inactive = useInactive(emp ? 'employee' : 'equipment', whoMode === 'active');
  const st = useRows(async () => {
    let rows = await fetchAll(() => common(db.from('v_hours_detail').select('*').eq('row_type', kind), f, { codeCol: 'cost_code' })
      .order('work_date').order('job_number'));
    // OT / 2nd OT live on card_hours (the view predates them); a refused read leaves them 0.
    if (emp && rows.length) {
      const split = await inBatches(rows.map((r) => r.id), (part) => db.from('card_hours').select('id,ot_hours,ot2_hours').in('id', part)).catch(() => []);
      rows = withOvertime(rows, split);
    }
    if (!reviewed) return rows;
    // G2: Reviewed lives on the card (accounting_reviewed_at).
    const cards = await inBatches(rows.map((r) => r.card_id), (part) => db.from('time_card').select('id,accounting_reviewed_at').in('id', part));
    const ok = new Set(cards.filter((c) => (reviewed === 'yes' ? c.accounting_reviewed_at : !c.accounting_reviewed_at)).map((c) => c.id));
    return rows.filter((r) => ok.has(r.card_id));
  }, [fkey(f), kind, reviewed]);
  const rows = (st.rows || []).filter((r) => {
    const id = emp ? r.employee_id : r.equipment_id;
    if (whoMode === 'none') return false;
    if (whoMode === 'active' && inactive?.has(id)) return false;
    if (whoMode === 'custom') return emp ? matchesPeople(whoText, r.employee_name, r.employee_no) : matchesPeople(whoText, r.equipment_no, r.equipment_description);
    return true;
  });
  const sort = emp
    ? [{ key: 'employee_no', dir: 'asc' }, { key: 'work_date', dir: 'desc' }, { key: 'job_number', dir: 'asc' }]
    : [{ key: 'equipment_no', dir: 'asc' }, { key: 'work_date', dir: 'desc' }, { key: 'job_number', dir: 'asc' }];
  return (
    <div className="stack">
      <Loading st={st}>
        <ResultTable rows={rows} columns={hoursDetailColumns(kind, f)} initialSort={sort} name={`${kind}_detail_${f.from}_${f.to}`} title={emp ? 'Employee Detail' : 'Equipment Detail'} />
        <p className="small muted hj-report-foot">{emp ? 'Regular is the entry\'s hours less OT and 2nd OT; start/stop times are not recorded.' : 'TACCon records one hours figure per entry, shown as Total (Rate 1); ownership and operating rates are not split.'}</p>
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
// Signatures (G6–G10): one row per employee per day. Signature hours are the employee's hours as
// they stood when they signed (FB-G7: the card's audit log undone back to the sign-off time);
// Time Card hours are today's. The Signature column marks who signed (no image is stored,
// FB-G10); Schedule is the crew-schedule job for the foreman that day.
// ---------------------------------------------------------------------------
async function loadSignatureHours(rows) {
  const cardIds = [...new Set(rows.map((r) => r.card_id))];
  const [hours, ces, signs, log] = await Promise.all([
    inBatches(cardIds, (part) => db.from('v_hours_detail').select('id,card_id,employee_id,work_date,hours,row_type').eq('row_type', 'employee').in('card_id', part)),
    inBatches(cardIds, (part) => db.from('card_employee').select('id,card_id,employee_id').in('card_id', part)),
    inBatches(cardIds, (part) => db.from('card_signoff').select('card_id,card_employee_id,created_at').in('card_id', part)),
    inBatches(cardIds, (part) => db.from('audit_log').select('card_id,at,table_name,row_id,action,before,after').eq('table_name', 'card_hours').in('card_id', part).order('at')).catch(() => []),
  ]);
  const ceOf = new Map(ces.map((c) => [c.id, c]));
  const firstSign = new Map();
  for (const s of signs) {
    const t = firstSign.get(s.card_employee_id);
    if (!t || s.created_at < t) firstSign.set(s.card_employee_id, s.created_at);
  }
  const byCardEmp = new Map();
  for (const h of hours) {
    const k = `${h.card_id}|${h.employee_id}`;
    if (!byCardEmp.has(k)) byCardEmp.set(k, new Map());
    byCardEmp.get(k).set(h.id, Number(h.hours) || 0);
  }
  const dateOf = new Map(rows.map((r) => [r.card_id, r.work_date]));
  const out = new Map();
  for (const ce of ces) {
    const date = dateOf.get(ce.card_id);
    const k = `${ce.employee_id}|${date}`;
    const cur = byCardEmp.get(`${ce.card_id}|${ce.employee_id}`) || new Map();
    const x = out.get(k) || { sign: null, card: 0 };
    x.card += hoursAsOf(cur, [], null);
    const at = firstSign.get(ce.id);
    if (at) {
      const mine = log.filter((r) => r.card_id === ce.card_id && ((r.after || r.before || {}).card_employee_id === ce.id));
      x.sign = (x.sign || 0) + hoursAsOf(cur, mine, at);
    }
    out.set(k, x);
  }
  return out;
}

export function Signatures({ f, include = 'signed', who = 'all', whoText = '' }) {
  const inactive = useInactive('employee', who === 'active');
  const st = useRows(async () => {
    const rows = await fetchAll(() => common(db.from('v_signoff_detail').select('*'), f)
      .order('work_date', { ascending: false }).order('job_number').order('employee_name').order('sort'));
    const cardIds = rows.map((r) => r.card_id);
    const dates = rows.map((r) => r.work_date).sort();
    const [hours, foremen, schedule] = await Promise.all([
      loadSignatureHours(rows).catch(() => new Map()),
      loadForemanCodes(cardIds).catch(() => new Map()),
      dates.length ? db.from('v_crew_schedule_jobs').select('work_date,foreman_key,crew_job_text,line_no').gte('work_date', dates[0]).lte('work_date', dates[dates.length - 1]).order('line_no')
        .then(({ data }) => data || [], () => []) : [],
    ]);
    return { rows, hours, foremen, schedule };
  }, [fkey(f)]);
  // G8: the question legend comes from the question list itself, so it shows on an empty report too.
  const qs = useRows(async () => {
    const { data, error } = await db.from('signoff_question').select('id,prompt,sort').eq('active', true).order('sort');
    if (error) throw error;
    return data || [];
  }, []);
  const d = st.rows;
  const all = (d?.rows || []).filter((r) => (who === 'active' ? !inactive?.has(r.employee_id) : who === 'custom' ? matchesPeople(whoText, r.employee_name, r.employee_no) : true));
  const { questions, rows } = useMemo(() => {
    const p = signaturesByEmployeeDay(all, include, d?.hours);
    const sched = new Map();
    for (const s of d?.schedule || []) {
      const k = `${s.foreman_key}|${s.work_date}`;
      sched.set(k, [...(sched.get(k) || []), s.crew_job_text]);
    }
    return {
      questions: p.questions,
      rows: p.rows.map((r) => ({
        ...r, foreman_code: d?.foremen?.get(r.card_id) || '',
        schedule: (sched.get(`${String(r.foreman_name || '').trim().toUpperCase()}|${r.work_date}`) || []).join(' / '),
      })),
    };
  }, [all, include, d]);
  const legend = (qs.rows && qs.rows.length ? qs.rows : questions).slice(0, 3);
  const qCols = (questions.length ? questions : legend).slice(0, 3);
  const columns = [
    { key: 'work_date', label: 'Start Date', show: (r) => cardLink(r), csv: (r) => r.work_date },
    { key: 'employee_no', label: 'Code', band: 'Employee' },
    { key: 'employee_name', label: 'Name', band: 'Employee' },
    { key: 'foreman_code', label: 'Code', band: 'Foreman' },
    { key: 'foreman_name', label: 'Name', band: 'Foreman' },
    {
      key: 'jobs', label: 'Jobs', get: (r) => r.jobs.map((j) => `${j.job_number}: ${String(j.job_name || '').toUpperCase()}`).join('\n'),
      show: (r) => <span className="hj-multiline">{r.jobs.map((j) => <span key={j.job_number}>{j.job_number}: {String(j.job_name || '').toUpperCase()}</span>)}</span>,
    },
    { key: 'sign_hours', label: 'Signature', band: 'Hours', num: true, title: 'Hours as they stood when the employee signed', show: (r) => (r.sign_hours == null ? '' : h2(r.sign_hours)) },
    { key: 'card_hours', label: 'Time Card', band: 'Hours', num: true, show: (r) => (r.card_hours == null ? '' : h2(r.card_hours)) },
    {
      key: 'match', label: 'Match', band: 'Hours', get: (r) => (r.match ? 'Yes' : 'No'),
      show: (r) => <span className={`hj-match ${r.match ? 'on' : ''}`} role="img" aria-label={r.match ? 'Hours match' : 'Hours do not match'}>{r.match ? '✔' : ''}</span>,
    },
    ...qCols.map((q, i) => ({ key: `q${i}`, label: `Question ${i + 1}`, title: q.prompt, get: (r) => String(r.answers[q.id] || '').toUpperCase() })),
    { key: 'signature', label: 'Signature', get: (r) => (r.answered ? 'Signed' : ''), show: (r) => (r.answered ? <span className="hj-signed" title="Signed (no signature image is stored)">✔ Signed</span> : '') },
    { key: 'schedule', label: 'Schedule' },
  ];
  return (
    <>
      <Loading st={st}>
        <ResultTable rows={rows} columns={columns} initialSort={[{ key: 'work_date', dir: 'desc' }]} name={`signatures_${f.from}_${f.to}`} title="Signatures" empty={include === 'unsigned' ? 'Every employee has signed.' : undefined} />
      </Loading>
      <div className="hj-question-legend" aria-label="Questions">
        {[0, 1, 2].map((i) => (
          <div key={i} className="hj-question-box">
            <div className="hj-question-head">QUESTION {i + 1} Versions</div>
            <div className="small">{legend[i] ? <>Current: {legend[i].prompt}</> : <span className="muted">No question</span>}</div>
          </div>
        ))}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Materials and Subs (G11–G13). One row per material or sub line with HeavyJob's columns;
// quantities split into Received and Installed (blank counts as Received). The TACCon extras are
// in the column chooser. Filters: Materials, Subs and Custom Cost Type Items (card_material
// cost types other than Material / Subcontract).
// ---------------------------------------------------------------------------
export function MaterialsSubs({ f, mats = 'all', matText = '', subs = 'all', subText = '', items = 'all', itemText = '' }) {
  const st = useRows(async () => {
    const [m, s] = await Promise.all([
      mats === 'none' && items === 'none' ? [] : fetchAll(() => common(db.from('v_material_detail').select('*'), f, { codeCol: 'cost_code' }).order('work_date')),
      subs === 'none' ? [] : fetchAll(() => common(db.from('v_sub_detail').select('*'), f, { codeCol: 'cost_code' }).order('work_date')),
    ]);
    const keepMat = (r) => {
      if (isMaterialType(r.cost_type)) return mats !== 'none' && (mats !== 'custom' || matchesPeople(matText, r.item, r.material_code, r.vendor));
      if (items === 'none') return false;
      return items !== 'custom' || matchesPeople(itemText, r.cost_type);
    };
    const list = splitMatSubs(m.filter(keepMat), s.filter((r) => subs !== 'custom' || matchesPeople(subText, r.subcontractor, r.description)));
    const foremen = await loadForemanCodes(list.map((r) => r.card_id)).catch(() => new Map());
    return list.map((r) => ({ ...r, foreman_code: foremen.get(r.card_id) || '' }));
  }, [fkey(f), mats, matText, subs, subText, items, itemText]);
  const rows = st.rows || [];
  const qty = (key, label) => ({ key, label, band: 'Quantity', num: true, total: 'sum', fmt: q3, show: (r) => (r[key] == null ? '' : q3(r[key])), csv: (r) => (r[key] == null ? '' : r[key]) });
  const columns = [
    { key: 'job_number', label: 'Code', band: 'Job' },
    { key: 'work_date', label: 'Date', show: (r) => cardLink(r), csv: (r) => r.work_date },
    { key: 'foreman', label: 'Code & Name', band: 'Foreman', get: (r) => (r.foreman_code ? `${r.foreman_code}: ${r.foreman_name || ''}` : r.foreman_name || '') },
    { key: 'cost_code', label: 'Code', band: 'Cost Code', show: (r) => codeLink(r.job_number, r.cost_code, r.cost_code, f) },
    { key: 'cost_code_description', label: 'Description', band: 'Cost Code' },
    { key: 'resource_code', label: 'Code', band: 'Matl-Sub-Expense Resource' },
    { key: 'resource_description', label: 'Description', band: 'Matl-Sub-Expense Resource' },
    { key: 'cost_type', label: 'Cost Type' },
    qty('received', 'Received'),
    qty('installed', 'Installed'),
    { key: 'unit', label: 'Unit', hidden: true },
    { key: 'loads', label: 'Loads', num: true, total: 'sum', hidden: true },
    { key: 'workers', label: 'Workers', num: true, hidden: true },
    { key: 'hours', label: 'Sub hours', num: true, total: 'sum', hidden: true },
    { key: 'vendor', label: 'Vendor', hidden: true },
    { key: 'ticket_number', label: 'Ticket', hidden: true },
    { key: 'po_number', label: 'PO', hidden: true },
  ];
  return (
    <div className="stack">
      <Loading st={st}>
        <ResultTable rows={rows} columns={columns}
          initialSort={[{ key: 'job_number', dir: 'asc' }, { key: 'foreman', dir: 'asc' }, { key: 'cost_code', dir: 'asc' }, { key: 'work_date', dir: 'desc' }]}
          name={`materials_subs_${f.from}_${f.to}`} title="Materials and Subs" />
      </Loading>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Costs By Tag (C7, office) / Quantities By Tag (C8): every card × cost code row, with the tags
// it carries. Setup Tags = the cost code's tags and the job's tags. Transaction Tags = the tags
// put on that card's cost code line (card_cost_code_tag). ?tag= starts the Setup Tags column filter.
// ---------------------------------------------------------------------------
export function ByTag({ f, mode = 'qty', tagParam = '' }) {
  const { isOffice } = useSession();
  const costs$ = mode === 'cost' && isOffice;
  const st = useRows(async () => {
    const [prod, rangeCost] = await Promise.all([
      fetchAll(() => common(db.from('v_production').select('*'), f, { codeCol: 'code' }).order('work_date')),
      costs$ ? fetchAll(() => common(costLines(db.from('v_cost_detail')), f, { codeCol: 'cost_code' }).neq('line_type', 'quantity')) : [],
    ]);
    const [tags, foremen, txn] = await Promise.all([
      loadSetupTags(prod.map((r) => r.cost_code_id), prod.map((r) => r.job_number)),
      loadForemanCodes(prod.map((r) => r.card_id)).catch(() => new Map()),
      loadTxnTags(prod.map((r) => r.id)),
    ]);
    const cost = costByCode(rangeCost, (r) => r.card_cost_code_id);
    const rows = prod.map((r) => {
      const c = cost.get(r.id) || {};
      const setup = [...new Set([...(tags.byCode.get(r.cost_code_id) || []), ...(tags.byJob.get(r.job_number) || [])])].sort();
      return {
        ...r, foreman_code: foremen.get(r.card_id) || '', setup_tags: setup.join(', '), txn_tags: (txn.get(r.id) || []).join(', '),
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
    { key: 'txn_tags', label: 'Transaction Tags' },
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
