// Reports in HeavyJob's sidebar order. Each report has its own route: /reports/<slug>.
// A node is either a group { group, items: [[slug, label, officeOnly, navLabel]] } or a single
// report { leaf: [slug, label, officeOnly, navLabel] }. label is the page title; navLabel is the
// shorter menu text HeavyJob shows (Cost Code Reports › Summary). crumb: true keeps the group in the
// breadcrumb (HeavyJob does this for Cost Code Reports and Weekly Reports only).
// The HeavyJob tree ends at Materials and Subs; the TACCon-only reports sit in "Allen Reports".
export const REPORT_TREE = [
  { group: 'Job Reports', items: [
    ['production-analysis', 'Production Analysis'],
    ['job-summary', 'Job Summary'],
    ['end-of-job-review', 'End-Of-Job Review'],
  ] },
  { group: 'Cost Code Reports', crumb: true, items: [
    ['cost-code-summary', 'Cost Code Summary', false, 'Summary'],
    ['cost-code-detail', 'Cost Code Detail', false, 'Detail'],
    ['costs-by-tag', 'Costs By Tag Report', true, 'Costs By Tag'],
    ['quantities-by-tag', 'Quantities By Tag Report', false, 'Quantities By Tag'],
  ] },
  { leaf: ['daily-report', 'Daily Report'] },
  { group: 'Weekly Reports', crumb: true, items: [
    ['weekly', 'Weekly Report', false, 'Weekly'],
    ['employee-hours', 'Employee Hours'],
    ['equipment-hours', 'Equipment Hours'],
  ] },
  { group: 'Time Card Reports', items: [
    ['time-card-status', 'Time Card Status', false, 'Status'],
    ['time-card-history', 'Time Card History of Changes', false, 'Time Card History'],
  ] },
  { leaf: ['signatures', 'Signatures'] },
  { leaf: ['employee-detail', 'Employee Detail'] },
  { leaf: ['equipment-detail', 'Equipment Detail'] },
  { leaf: ['materials-and-subs', 'Materials and Subs'] },
  { group: 'Allen Reports', office: true, items: [
    ['schedule-vs-cards', 'Schedule vs Cards', true],
    ['tm-report', 'T&M Report', true],
    ['job-cost', 'Job Cost Detail', true],
    ['unit-cost', 'Cost Per Unit By Cost Code', true],
  ] },
];

// Menu text for a report tuple: the short HeavyJob label, else the page title.
export const navLabelOf = ([, label, , nav]) => nav || label;

export const reportPath = (slug) => `/reports/${slug}`;

// Every report the user may open: [{ slug, label, navLabel, group, office }].
export function reportsFor(isOffice) {
  const out = [];
  for (const n of REPORT_TREE) {
    const items = n.leaf ? [n.leaf] : n.items;
    for (const t of items) {
      const [slug, label, office] = t;
      if (!office || isOffice) out.push({ slug, label, navLabel: navLabelOf(t), group: n.group || null, office: Boolean(office) });
    }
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
