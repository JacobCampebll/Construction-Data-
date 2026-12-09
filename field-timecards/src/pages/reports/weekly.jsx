import { useMemo } from 'react';
import { db, must } from '../../lib/supabase.js';
import { dayLabel } from '../../lib/dates.js';
import { common, fetchAll, useRows, Loading, Stats, ResultTable, n2, sum } from './kit.jsx';
import { fkey, useInactive } from './detail.jsx';
import { ReportPage, useReportFilter, useForemen, sec, matchesPeople } from './panel.jsx';
import { toKit, weeklyTable, sortPeople, dateList } from '../../lib/reportCalc.js';

const WEEK_PRESETS = [['thisPayWeek', 'This Pay Week'], ['lastPayWeek', 'Last Pay Week'], ['custom', 'Custom']];

// Columns for a person / unit by day table.
export function weekColumns(kind, days, { linked = false } = {}) {
  const emp = kind === 'employee';
  return [
    { key: 'no', label: 'Code', sortable: !linked, show: (r) => (r.linkedTo ? <span className="hj-linked">↳ {r.no}</span> : <b>{r.no}</b>), csv: (r) => r.no },
    { key: 'name', label: emp ? 'Name' : 'Description', sortable: !linked },
    ...(emp ? [{ key: 'cls', label: 'Class', sortable: !linked }] : []),
    ...days.map((d) => ({ key: `d-${d}`, label: dayLabel(d), num: true, sortable: !linked, get: (r) => r.days[d] || 0, show: (r) => (r.days[d] ? n2(r.days[d]) : ''), total: (rows) => sum(rows.filter((r) => !r.linkedTo), (r) => r.days[d] || 0) })),
    { key: 'total', label: 'Total', num: true, sortable: !linked, total: (rows) => sum(rows.filter((r) => !r.linkedTo), 'total'), show: (r) => <b className={emp && !r.linkedTo && r.total > 40 ? 'over' : ''}>{n2(r.total)}</b>, csv: (r) => r.total },
    { key: 'jobs', label: 'Jobs', sortable: !linked, get: (r) => r.jobs.join(' ') },
  ];
}

// Hours for a period, both employees and equipment.
function useHours(f, kinds) {
  return useRows(() => fetchAll(() => {
    let q = common(db.from('v_hours_detail').select('*'), f);
    if (kinds.length === 1) q = q.eq('row_type', kinds[0]);
    return q.order('work_date');
  }), [fkey(f), kinds.join()]);
}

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

// Section with radios and an extra checkbox (Employees + Show linked equipment).
function peopleSection(key, label, options, check) {
  return {
    key, label, icon: key === 'eqs' ? 'equipment' : 'users', type: 'custom',
    render: (d, set) => {
      const cur = d[key] || options[0][0];
      return (
        <>
          <div className="hj-radio-group" role="radiogroup" aria-label={label}>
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

// ---------------------------------------------------------------------------
// Weekly: employees (with their linked equipment) and equipment for a pay week
// ---------------------------------------------------------------------------
export function WeeklyReport({ title = 'Weekly' }) {
  const foremen = useForemen();
  const [v, setV] = useReportFilter({ preset: 'thisPayWeek', value: { emps: 'all', eqs: 'all', linked: false, sort: 'name' } });
  const f = toKit(v);
  const days = dateList(f.from, f.to, 31);
  const st = useHours(f, ['employee', 'equipment']);
  const links = useRows(async () => (v.linked && st.rows?.length ? loadLinks([...new Set(st.rows.filter((r) => r.row_type === 'equipment').map((r) => r.card_id))]) : new Map()), [v.linked, st.rows]);
  const rows = st.rows || [];

  const empRows = useMemo(() => {
    const list = sortPeople(weeklyTable(rows.filter(peopleFilter(v.emps, v.empsText, null, true)), 'employee', days), v.sort);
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
    return list.flatMap((e) => [e, ...weeklyTable(byOp.get(e.id) || [], 'equipment', days).map((q) => ({ ...q, id: `${e.id}-${q.id}`, linkedTo: e.id }))]);
  }, [rows, days.join(), v.emps, v.empsText, v.sort, v.linked, links.rows]);
  const eqRows = useMemo(() => sortPeople(weeklyTable(rows.filter(peopleFilter(v.eqs, v.eqsText, null, false)), 'equipment', days), v.sort), [rows, days.join(), v.eqs, v.eqsText, v.sort]);

  return (
    <ReportPage
      title={title} value={v} onApply={setV}
      sections={[
        sec.date({ presets: WEEK_PRESETS }), sec.jobs(), sec.foremen(foremen),
        peopleSection('emps', 'Employees', [['all', 'All'], ['custom', 'Custom'], ['none', 'None']], ['linked', 'Show linked equipment']),
        peopleSection('eqs', 'Equipment', [['all', 'All'], ['custom', 'Custom'], ['none', 'None']]),
        sec.radio('sort', 'Sort by', [['name', 'Name / Description'], ['code', 'Code']]),
      ]}
    >
      <Loading st={st}>
        <Stats items={[['Employees', empRows.filter((r) => !r.linkedTo).length], ['Labor hours', n2(sum(empRows.filter((r) => !r.linkedTo), 'total'))], ['Equipment', eqRows.length], ['Equipment hours', n2(sum(eqRows, 'total'))]]} />
        {v.emps !== 'none' && <>
          <h3>Employees</h3>
          <ResultTable rows={empRows} columns={weekColumns('employee', days, { linked: v.linked })} name={`weekly_employees_${f.from}`} empty="No employee hours for these filters." />
        </>}
        {v.eqs !== 'none' && <>
          <h3>Equipment</h3>
          <ResultTable rows={eqRows} columns={weekColumns('equipment', days)} name={`weekly_equipment_${f.from}`} empty="No equipment hours for these filters." />
        </>}
      </Loading>
    </ReportPage>
  );
}

// ---------------------------------------------------------------------------
// Employee Hours / Equipment Hours
// ---------------------------------------------------------------------------
export function HoursReport({ kind, title }) {
  const emp = kind === 'employee';
  const foremen = useForemen();
  const [v, setV] = useReportFilter({ preset: 'thisPayWeek', value: { who: 'all', idle: [] } });
  const f = toKit(v);
  const days = dateList(f.from, f.to, 31);
  const st = useHours(f, [kind]);
  const inactive = useInactive(emp ? 'employee' : 'equipment', v.who === 'active');
  const idleOn = !emp && (v.idle || []).includes('idle');
  const fleet = useRows(async () => (idleOn ? must(await db.from('equipment').select('id,equipment_no,description').eq('active', true).order('equipment_no').limit(5000)) : []), [idleOn]);
  const rows = useMemo(() => {
    let list = weeklyTable((st.rows || []).filter(peopleFilter(v.who, v.whoText, inactive, emp)), kind, days);
    if (idleOn) {
      const have = new Set(list.map((r) => r.id));
      const add = (fleet.rows || []).filter((q) => !have.has(q.id) && (v.who !== 'custom' || matchesPeople(v.whoText, q.equipment_no, q.description)))
        .map((q) => ({ id: q.id, no: q.equipment_no, name: q.description, cls: '', days: Object.fromEntries(days.map((d) => [d, 0])), total: 0, jobs: [] }));
      list = [...list, ...add];
    }
    return sortPeople(list, 'name');
  }, [st.rows, v.who, v.whoText, inactive, idleOn, fleet.rows, days.join()]);

  const sections = [
    sec.date({ presets: WEEK_PRESETS }), sec.jobs(), sec.foremen(foremen),
    sec.people('who', emp ? 'Employees' : 'Equipment', emp ? [['all', 'All'], ['active', 'Active'], ['custom', 'Custom']] : [['all', 'All'], ['active', 'Active'], ['custom', 'Custom']], { icon: emp ? 'users' : 'equipment' }),
    !emp && sec.checks('idle', 'Options', [['idle', 'Include equipment without hours']]),
    sec.scope(),
  ];
  return (
    <ReportPage title={title} value={v} onApply={setV} sections={sections}>
      {days.length >= 31 && <p className="small warn-text">Showing the first 31 days. Narrow the date range to see the rest.</p>}
      <Loading st={st}>
        <Stats items={[[emp ? 'Employees' : 'Units', rows.length], ['Hours', n2(sum(rows, 'total'))], emp && ['Over 40 hours', rows.filter((r) => r.total > 40).length]]} />
        <ResultTable rows={rows} columns={weekColumns(kind, days)} name={`${kind}_hours_${f.from}_${f.to}`} empty={emp ? 'No employee hours for these filters.' : 'No equipment hours for these filters.'} />
      </Loading>
    </ReportPage>
  );
}
