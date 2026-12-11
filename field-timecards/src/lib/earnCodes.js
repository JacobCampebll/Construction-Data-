// Hour code → earn code map (Setup › Export to Accounting › Hours, H4). FB-EARN: kept in setting
// earn_code_map; the payroll file built by the database does not read it yet [DB-DEFERRED].
export const EARN_KEY = 'earn_code_map';
export const blankPay = () => ({ reg: '', ot: '', ot2: '' });
export function normalizeEarnMap(v) {
  const m = v && typeof v === 'object' ? v : {};
  const pay = (x) => ({ ...blankPay(), ...(x && typeof x === 'object' ? x : {}) });
  const codes = Object.fromEntries(Object.entries(m.codes || {}).map(([k, c]) => [k, { export: Boolean(c?.export), hourly: pay(c?.hourly), salaried: pay(c?.salaried) }]));
  return { worked: { hourly: pay(m.worked?.hourly), salaried: pay(m.worked?.salaried) }, codes };
}
// The earn code a payroll line maps to (hourly Regular), for the Payroll preview.
export function earnCodeFor(map, hourCode) {
  const m = normalizeEarnMap(map);
  if (!hourCode) return m.worked.hourly.reg || '';
  const c = m.codes[hourCode];
  return c?.export ? c.hourly.reg || '' : '';
}

