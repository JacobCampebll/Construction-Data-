// Reports in HeavyJob's sidebar order. Each report has its own route: /reports/<slug>.
// A node is either a group { group, items: [[slug, label, officeOnly]] } or a single report { leaf: [slug, label, officeOnly] }.
export const REPORT_TREE = [
  { group: 'Job Reports', items: [
    ['production-analysis', 'Production Analysis'],
    ['job-summary', 'Job Summary'],
    ['end-of-job-review', 'End-Of-Job Review'],
  ] },
  { group: 'Cost Code Reports', items: [
    ['cost-code-summary', 'Cost Code Summary'],
    ['cost-code-detail', 'Cost Code Detail'],
    ['costs-by-tag', 'Costs By Tag', true],
    ['quantities-by-tag', 'Quantities By Tag'],
  ] },
  { leaf: ['daily-report', 'Daily Report'] },
  { group: 'Weekly Reports', items: [
    ['weekly', 'Weekly'],
    ['employee-hours', 'Employee Hours'],
    ['equipment-hours', 'Equipment Hours'],
  ] },
  { group: 'Time Card Reports', items: [
    ['time-card-status', 'Time Card Status'],
    ['time-card-history', 'Time Card History of Changes'],
    ['schedule-vs-cards', 'Schedule vs Cards', true],
  ] },
  { leaf: ['signatures', 'Signatures'] },
  { leaf: ['employee-detail', 'Employee Detail'] },
  { leaf: ['equipment-detail', 'Equipment Detail'] },
  { leaf: ['materials-and-subs', 'Materials and Subs'] },
  { leaf: ['tm-report', 'T&M Report', true] },
  { group: 'Cost', items: [
    ['job-cost', 'Job Cost Detail', true],
    ['unit-cost', 'Cost Per Unit By Cost Code', true],
  ] },
];

export const reportPath = (slug) => `/reports/${slug}`;

// Every report the user may open: [{ slug, label, group, office }].
export function reportsFor(isOffice) {
  const out = [];
  for (const n of REPORT_TREE) {
    const items = n.leaf ? [n.leaf] : n.items;
    for (const [slug, label, office] of items) if (!office || isOffice) out.push({ slug, label, group: n.group || null, office: Boolean(office) });
  }
  return out;
}

export function findReport(slug, isOffice) {
  return reportsFor(isOffice).find((r) => r.slug === slug) || null;
}

// Old single-page links (/reports?r=key) and where they live now.
export const LEGACY_REPORTS = {
  status: 'schedule-vs-cards', history: 'time-card-history', signatures: 'signatures', daily: 'daily-report',
  job: 'job-summary', end: 'end-of-job-review', cc: 'cost-code-summary', ccdetail: 'cost-code-detail',
  production: 'production-analysis', tag: 'quantities-by-tag', emp: 'employee-hours', eq: 'equipment-hours',
  empdetail: 'employee-detail', eqdetail: 'equipment-detail', matsubs: 'materials-and-subs', cost: 'job-cost', unitcost: 'unit-cost',
};

// '/reports?r=production&job=1' -> '/reports/production-analysis?job=1'; null when there is no old key.
export function legacyReportPath(search = '') {
  const p = new URLSearchParams(search);
  const slug = LEGACY_REPORTS[p.get('r')];
  if (!slug) return null;
  p.delete('r');
  const rest = p.toString();
  return `${reportPath(slug)}${rest ? `?${rest}` : ''}`;
}
