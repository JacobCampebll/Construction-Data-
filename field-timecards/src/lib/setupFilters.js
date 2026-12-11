// Setup → Jobs → Setup Filters (C1–C4). A filter group is a category (County, PM, Work Type);
// each filter_group_item gives one job (or job/cost code) its value in that category:
//   value = job number (Jobs tab) or "job/code" (Cost Code tab), label = the filter value.
// The Safety readers (Schedule, Employee Metrics) keep reading `value` as a job number.
// Pay Item groups have no applies_to value in the table, so they live in setting
// pay_item_filter_groups: [{ name, description?, values: [{ value, label }] }] (FB-PAYITEM).
export const FILTER_TABS = [
  ['job', 'Jobs', 'user'],
  ['cost_code', 'Cost Code', 'dollar'],
  ['pay_item', 'Pay Item', 'file'],
];
export const NO_VALUE = '(no value)';
export const PAY_ITEM_KEY = 'pay_item_filter_groups';
export const SEED_GROUPS = [['PM', 'pm'], ['Superintendent', 'superintendent']];

// items -> [{ label, values: [value…] }], labels sorted, "(no value)" last.
export function filterGroupValues(items = []) {
  const m = new Map();
  for (const it of items) {
    const label = String(it?.label ?? '').trim() || NO_VALUE;
    if (!m.has(label)) m.set(label, []);
    if (it?.value != null && !m.get(label).includes(String(it.value))) m.get(label).push(String(it.value));
  }
  const cmp = (a, b) => a.localeCompare(b, undefined, { numeric: true });
  return [...m.entries()]
    .sort(([a], [b]) => (a === NO_VALUE ? 1 : b === NO_VALUE ? -1 : cmp(a, b)))
    .map(([label, values]) => ({ label, values: values.sort(cmp) }));
}

export const sortGroups = (gs = []) => [...gs].sort((a, b) => (Number(a.sort) || 0) - (Number(b.sort) || 0) || String(a.name).localeCompare(String(b.name)));

/*
 * Filter groups with their items for one applies_to. Resolves null when the table is
 * missing or refused (the caller hides the feature), never throws.
 */
export async function loadFilterGroups(db, applies) {
  try {
    const g = await db.from('filter_group').select('*').eq('applies_to', applies).order('sort').order('name');
    if (g.error || !Array.isArray(g.data)) return null;
    const groups = sortGroups(g.data.filter((x) => x.applies_to == null || x.applies_to === applies));
    let items = [];
    if (groups.length) {
      const it = await db.from('filter_group_item').select('*').in('group_id', groups.map((x) => x.id));
      items = it.error ? [] : it.data || [];
    }
    return groups.map((x) => ({ ...x, items: items.filter((i) => i.group_id === x.id) }));
  } catch { return null; }
}

// Job numbers in one group with one value (label). Cost-code values ("job/code") give their job.
export function jobsForFilter(group, label) {
  if (!group) return null;
  const want = label || '';
  return [...new Set((group.items || [])
    .filter((i) => !want || (String(i.label ?? '').trim() || NO_VALUE) === want)
    .map((i) => String(i.value).split('/')[0]))];
}

// Rows for the C3 seed: one item per MMR job that has a PM / superintendent.
export function seedItems(jobs = [], field) {
  return jobs.filter((j) => j?.job_number && String(j[field] ?? '').trim())
    .map((j, i) => ({ value: j.job_number, label: String(j[field]).trim(), sort: i }));
}
