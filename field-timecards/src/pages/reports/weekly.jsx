import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { db, must } from '../../lib/supabase.js';
import OwnerExportButton from '../../components/OwnerExportButton.jsx';
import { useSession } from '../../lib/session.jsx';
import { common, fetchAll, useRows, Loading, ResultTable, h2, sum } from './kit.jsx';
import { fkey, useInactive } from './detail.jsx';
import { inBatches, loadForemanCodes } from './data.js';
import { ReportPage, useReportFilter, useForemen, useKit, sec, matchesPeople } from './panel.jsx';
import {
  weeklySheet, weeklySheetTotal, weeklyHoursGrid, personLabel, accountingCode, sortPeople, dateList, round,
  hourCodeCounts,
} from '../../lib/reportCalc.js';

const WEEK_PRESETS = [['thisPayWeek', 'This Pay Week'], ['lastPayWeek', 'Last Pay Week'], ['custom', 'Custom']];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dow = (iso) => DOW[new Date(`${iso}T12:00:00Z`).getUTCDay()];
const md = (iso, pad = false) => {
  const [, m, d] = String(iso).split('-');
  return pad ? `${m}/${d}` : `${Number(m)}/${Number(d)}`;
};
const mdy = (iso) => { const [y, m, d] = String(iso || '').split('-'); return y && m ? `${Number(m)}/${Number(d)}/${y}` : ''; };
const short = (v) => h2(v).replace(/\.00$/, '');
// "10" / "10 E0" / "8 2 E0": job hours, then any hour-code hours with their code (E4).
export function weekCell(day = {}) {
  const parts = [];
  if (day.hours) parts.push(short(day.hours));
  for (const [c, h] of Object.entries(day.codes || {})) if (h) parts.push(`${short(h)} ${c}`);
  return parts.join(' ');
}

// Hour codes that are paid (hour_code.paid), as a Set of codes.
function usePaidCodes() {
  // G3: the hour code's Total Hours flag when stored, else paid.
  const st = useRows(async () => new Set(must(await db.from('hour_code').select('*')).filter((h) => hourCodeCounts(h, 'total_hours')).map((h) => h.code)), []);
  return st.rows || EMPTY;
}
const EMPTY = new Set();

// Which operator each piece of equipment was linked to on each card.
async function loadLinks(cardIds) {
  const out = new Map();
  for (let i = 0; i < cardIds.length; i += 150) {
    const part = cardIds.slice(i, i + 150);
    for (const r of must(await db.from('card_equipment').select('card_id,equipment_id,operator_employee_id').in('card_id', part))) {
      if (r.operator_employee_id) out.set(`${r.card_id}|${r.equipment_id}`, r.operator_employee_id);
    }
  }
  return out;
}

const peopleFilter = (mode, text, inactive, emp) => (r) => {
  if (mode === 'none') return false;
  const id = emp ? r.employee_id : r.equipment_id;
  if (mode === 'active' && inactive?.has(id)) return false;
  if (mode === 'custom') return emp ? matchesPeople(text, r.employee_name, r.employee_no) : matchesPeople(text, r.equipment_no, r.equipment_description);
  return true;
};

// Section with radios and a checkbox inside it (Employees + Show linked equipment,
// Equipment + Include equipment without hours).
function peopleSection(key, label, options, check) {
  return {
    key, label, icon: label === 'Equipment' ? 'equipment' : 'users', type: 'custom',
    render: (d, set) => {
      const cur = d[key] || options[0][0];
      return (
        <>
          <div className={`hj-radio-group${options.length > 2 ? ' stack' : ''}`} role="radiogroup" aria-label={label}>
            {options.map(([k, l]) => (
              <label key={k} className="hj-radio"><input type="radio" name={`hj-${key}`} checked={cur === k} onChange={() => set(key, k)} />{l}</label>
            ))}
          </div>
          {cur === 'custom' && (
            <div className="hj-filter-custom">
              <input aria-label={`${label} names`} value={d[`${key}Text`] || ''} onChange={(e) => set(`${key}Text`, e.target.value)} placeholder="Names or numbers, comma separated" />
            </div>
          )}
          {check && (
            <label className="hj-radio"><input type="checkbox" checked={Boolean(d[check[0]])} onChange={(e) => set(check[0], e.target.checked)} />{check[1]}</label>
          )}
        </>
      );
    },
  };
}

// E3: Weekly OPTIONS: Sort by, Display name by and Include hour codes.
export const weeklyOptionsSection = () => ({
  key: 'wkopts', label: 'Options', icon: 'options', type: 'fields',
  fields: [
    { key: 'sort', label: 'Sort by', type: 'radio', options: [['name', 'Name/Description'], ['code', 'Code']] },
    { key: 'nameBy', label: 'Display name by', type: 'radio', stack: true, options: [['first', 'First Name Last Name'], ['last', 'Last Name, First Name']] },
    {
      key: 'hc', label: 'Hour codes', type: 'custom',
      render: (d, set) => (
        <label className="hj-radio"><input type="checkbox" checked={d.hourCodes !== false} onChange={(e) => set('hourCodes', e.target.checked)} />Include hour codes</label>
      ),
    },
  ],
});

// E1, E2: one plain weekly table (employees or equipment) ending with a Total row.
export function WeekSheetTable({ kind, rows, days, label }) {
  const total = weeklySheetTotal(rows, days);
  return (
    <table className="hj-week-sheet" aria-label={kind === 'employee' ? 'Employees' : 'Equipment'}>
      <thead>
        <tr>
          <th>{kind === 'employee' ? 'Employee' : 'Equipment'}</th>
          {days.map((d) => <th key={d} className="num">{dow(d)}<br />({md(d)})</th>)}
          <th className="num">Week&apos;s Sum</th>
          <th className="num">Combined</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id} className={r.linkedTo ? 'hj-linked-row' : ''}>
            <td>{r.linkedTo ? <span className="hj-linked">↳ {label(r)}</span> : label(r)}</td>
            {days.map((d) => <td key={d} className="num">{weekCell(r.days[d])}</td>)}
            <td className="num">{r.weekSum ? h2(r.weekSum) : ''}</td>
            <td className="num">{r.combined ? h2(r.combined) : ''}</td>
          </tr>
        ))}
        {!rows.length && <tr><td colSpan={days.length + 3} className="hj-no-data">No data available</td></tr>}
      </tbody>
      {rows.length > 0 && (
        <tfoot>
          <tr className="hj-total-row">
            <td>Total</td>
            {days.map((d) => <td key={d} className="num">{weekCell(total.days[d])}</td>)}
            <td className="num">{h2(total.weekSum)}</td>
            <td className="num">{h2(total.combined)}</td>
          </tr>
        </tfoot>
      )}
    </table>
  );
}

// ---------------------------------------------------------------------------
// E1–E4: the printable Weekly Time Card Report (employees, then equipment)
// ---------------------------------------------------------------------------
export function WeeklyReport({ title = 'Weekly Report' }) {
  const foremen = useForemen();
  const [v, setV] = useReportFilter({ preset: 'thisPayWeek', value: { emps: 'all', eqs: 'all', linked: false, sort: 'name', nameBy: 'last', hourCodes: true } });
  const f = useKit(v);
  const days = dateList(f.from, f.to, 31);
  const paid = usePaidCodes();
  const st = useRows(() => fetchAll(() => common(db.from('v_hours_detail').select('*'), f).order('work_date')), [fkey(f)]);
  const links = useRows(async () => (v.linked && st.rows?.length ? loadLinks([...new Set(st.rows.filter((r) => r.row_type === 'equipment').map((r) => r.card_id))]) : new Map()), [v.linked, st.rows]);
  const rows = st.rows || [];
  const opt = { paid, includeHourCodes: v.hourCodes !== false };

  const empRows = useMemo(() => {
    const list = sortPeople(weeklySheet(rows.filter(peopleFilter(v.emps, v.empsText, null, true)), 'employee', days, opt), v.sort);
    if (!v.linked || !links.rows) return list;
    // Equipment hours on cards where the unit was linked to this operator.
    const byOp = new Map();
    for (const r of rows) {
      if (r.row_type !== 'equipment') continue;
      const op = links.rows.get(`${r.card_id}|${r.equipment_id}`);
      if (!op) continue;
      if (!byOp.has(op)) byOp.set(op, []);
      byOp.get(op).push(r);
    }
    return list.flatMap((e) => [e, ...weeklySheet(byOp.get(e.id) || [], 'equipment', days, opt).map((q) => ({ ...q, id: `${e.id}-${q.id}`, linkedTo: e.id }))]);
  }, [rows, days.join(), v.emps, v.empsText, v.sort, v.linked, links.rows, paid, v.hourCodes]); // eslint-disable-line react-hooks/exhaustive-deps
  const eqRows = useMemo(() => sortPeople(weeklySheet(rows.filter(peopleFilter(v.eqs, v.eqsText, null, false)), 'equipment', days, opt), v.sort),
    [rows, days.join(), v.eqs, v.eqsText, v.sort, paid, v.hourCodes]); // eslint-disable-line react-hooks/exhaustive-deps
  const empLabel = (r) => (r.linkedTo ? `${r.no} - ${r.name || ''}` : personLabel(r.name, r.no, v.nameBy || 'last'));
  const eqLabel = (r) => `${r.no} - ${r.name || ''}`;

  // The cards themselves: a card can hold quantities and notes before any hours are entered.
  const ownerCards = () => fetchAll(() => common(db.from('v_card_summary').select('id,job_number,job_name,work_date,status'), f)
    .neq('status', 'rejected').order('work_date').order('id'));

  return (
    <ReportPage
      title={title} value={v} onApply={setV} templates={false} printTab summary={false}
      titleRow={<h1 className="hj-page-title no-print">{title}</h1>}
      sections={[
        sec.date({ presets: WEEK_PRESETS, stacked: true }), sec.jobs(), sec.foremen(foremen),
        peopleSection('emps', 'Employees', [['all', 'All'], ['custom', 'Custom'], ['none', 'None']], ['linked', 'Show linked equipment']),
        peopleSection('eqs', 'Equipment', [['all', 'All'], ['custom', 'Custom'], ['none', 'None']]),
        weeklyOptionsSection(),
      ]}
    >
      <div className="hj-week-head">
        <span className="hj-week-range">{mdy(f.from)} - {mdy(f.to)}</span>
        <h2 className="hj-week-title">Weekly Time Card Report</h2>
      </div>
      <OwnerExportButton key={fkey(f)} kind="weekly" from={f.from} to={f.to} getCards={ownerCards} disabled={st.loading} />
      <Loading st={st}>
        {v.emps !== 'none' && <WeekSheetTable kind="employee" rows={empRows} days={days} label={empLabel} />}
        {v.eqs !== 'none' && <WeekSheetTable kind="equipment" rows={eqRows} days={days} label={eqLabel} />}
        <p className="small muted hj-report-foot">Week&apos;s Sum is hours on job cost codes; Combined adds paid hour-code hours. Overtime is not split out.</p>
      </Loading>
    </ReportPage>
  );
}

// ---------------------------------------------------------------------------
// E5–E9: Weekly Employee Hours / Equipment Hours grids
// ---------------------------------------------------------------------------
export const ACCT_NOTE = 'Accounting code: the payroll / accounting system id when there is one, else the employee or equipment number';

export function hoursGridColumns(kind, days, { office = true } = {}) {
  const emp = kind === 'employee';
  const dayCols = days.map((d) => ({
    key: `d-${d}`, label: `${dow(d)} (${md(d, true)})`, band: 'Days Of Week', num: true, total: 'sum', fmt: h2,
    get: (r) => r.days[d] || 0,
    show: (r) => (r.days[d] ? (r.dayCard?.[d] ? <Link className="hj-code-link" to={`/card/${r.dayCard[d]}`}>{h2(r.days[d])}</Link> : h2(r.days[d])) : ''),
  }));
  const hrs = (key, label, extra = {}) => ({ key, label, band: 'Weekly Hours', num: true, total: 'sum', fmt: h2, show: (r) => h2(r[key]), ...extra });
  return [
    emp
      ? { key: 'who', label: 'Employee Code & Name', band: 'Employee', get: (r) => `${r.no}: ${String(r.name || '').replace(',', '').toUpperCase()}` }
      : { key: 'who', label: 'Equipment Code & Description', band: 'Equipment', get: (r) => `${r.no}: ${r.name || ''}` },
    { key: 'foreman_code', label: 'Foreman Code', band: 'Foreman', get: (r) => r.foreman_code || r.foreman_name },
    { key: 'job_number', label: 'Job Code', band: 'Job' },
    { key: 'cost_code', label: 'Cost Code', band: 'Cost Code' },
    ...(emp ? [{ key: 'pay_class', label: 'Pay Class Code', band: 'Pay Class' }] : []),
    { key: 'acct', label: 'Accounting Code', band: 'Accounting', title: ACCT_NOTE },
    ...dayCols,
    ...(emp
      ? [hrs('entered', 'Entered'), hrs('nonWork', 'Non-Work'), hrs('paid', 'Paid'), hrs('all', 'All')]
      : [hrs('entered', 'Entered'), hrs('costed', 'Total Costed', { hidden: !office, title: 'Hours that have an equipment rate' })]),
  ];
}

export function HoursReport({ kind, title }) {
  const emp = kind === 'employee';
  const { isOffice } = useSession();
  const foremen = useForemen();
  const [v, setV] = useReportFilter({ preset: 'thisPayWeek', value: { who: 'all', idle: false } });
  const f = useKit(v);
  const days = dateList(f.from, f.to, 31);
  const paid = usePaidCodes();
  const st = useRows(async () => {
    const rows = await fetchAll(() => common(db.from('v_hours_detail').select('*').eq('row_type', kind), f).order('work_date'));
    const ids = [...new Set(rows.map((r) => (emp ? r.employee_id : r.equipment_id)).filter(Boolean))];
    const [foremanCode, recs, costedRows] = await Promise.all([
      loadForemanCodes(rows.map((r) => r.card_id)).catch(() => new Map()),
      inBatches(ids, (part) => db.from(emp ? 'employee' : 'equipment').select(emp ? 'id,employee_no,external_id' : 'id,equipment_no,external_id').in('id', part)).catch(() => []),
      // E8: Total Costed = hours that have a rate (office only; the view is empty for others).
      !emp && isOffice ? fetchAll(() => common(db.from('v_hours_cost').select('id,rate').eq('row_type', 'equipment'), f)).catch(() => []) : [],
    ]);
    return {
      rows, foremanCode, recs: new Map(recs.map((r) => [r.id, r])),
      costed: !emp && isOffice ? new Set(costedRows.filter((r) => r.rate != null).map((r) => r.id)) : null,
    };
  }, [fkey(f), kind, isOffice]);
  const inactive = useInactive(emp ? 'employee' : 'equipment', v.who === 'active');
  // Older saved filters kept "idle" as a checks list.
  const idleOn = !emp && (v.idle === true || (Array.isArray(v.idle) && v.idle.includes('idle')));
  const fleet = useRows(async () => (idleOn ? must(await db.from('equipment').select('id,equipment_no,description,external_id').eq('active', true).order('equipment_no').limit(5000)) : []), [idleOn]);
  const rows = useMemo(() => {
    const d = st.rows;
    if (!d) return [];
    const kept = d.rows.filter(peopleFilter(v.who, v.whoText, inactive, emp));
    let list = weeklyHoursGrid(kept, kind, days, { paid, foremanCode: d.foremanCode, costed: d.costed })
      .map((r) => ({ ...r, acct: accountingCode(kind, d.recs.get(r.who) || (emp ? { employee_no: r.no } : { equipment_no: r.no })) }));
    if (idleOn) {
      // E9: units with no hours: one row with blank days and 0.00.
      const have = new Set(list.map((r) => r.who));
      const add = (fleet.rows || []).filter((q) => !have.has(q.id) && (v.who !== 'custom' || matchesPeople(v.whoText, q.equipment_no, q.description)) && !(v.who === 'active' && inactive?.has(q.id)))
        .map((q) => ({
          id: `idle-${q.id}`, who: q.id, no: q.equipment_no, name: q.description, foreman_code: '', foreman_name: '', job_number: '', cost_code: '',
          days: Object.fromEntries(days.map((x) => [x, 0])), dayCard: {}, entered: 0, costed: 0, acct: accountingCode('equipment', q),
        }));
      list = [...list, ...add];
    }
    return list;
  }, [st.rows, v.who, v.whoText, inactive, idleOn, fleet.rows, days.join(), paid]); // eslint-disable-line react-hooks/exhaustive-deps

  const sections = [
    sec.date({ presets: WEEK_PRESETS, stacked: true }), sec.jobs(), sec.foremen(foremen),
    emp
      ? sec.people('who', 'Employees', [['all', 'All'], ['active', 'Active'], ['custom', 'Custom']])
      : peopleSection('who', 'Equipment', [['all', 'All'], ['active', 'Active'], ['custom', 'Custom']], ['idle', 'Include equipment without hours']),
  ];
  const grand = round(sum(rows, emp ? 'all' : 'entered'), 2);
  return (
    <ReportPage title={title} value={v} onApply={setV} sections={sections}>
      {days.length >= 31 && <p className="small warn-text">Showing the first 31 days. Narrow the date range to see the rest.</p>}
      <Loading st={st}>
        <ResultTable rows={rows} columns={hoursGridColumns(kind, days, { office: isOffice })} initialSort={{ key: 'who', dir: 'asc' }}
          title={title} name={`${kind}_hours_${f.from}_${f.to}`} empty={emp ? 'No employee hours for these filters.' : 'No equipment hours for these filters.'} />
        <p className="small muted hj-report-foot">
          {emp
            ? 'Entered = hours on job cost codes; Non-Work = unpaid hour codes; Paid = Entered plus paid hour codes; All = every hour.'
            : `Total Costed = hours that have an equipment rate${isOffice ? '' : ' (office only)'}.`}
          {' '}{h2(grand)} hours in all.
        </p>
      </Loading>
    </ReportPage>
  );
}
