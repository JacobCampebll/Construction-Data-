// Setup pages in HeavyJob's sidebar order. Each page has its own route: /setup/<slug>.
// A node is either a group { group, icon, items: [[slug, label]] } or a single page { leaf: [slug, label, icon] }.
export const SETUP_TREE = [
  { group: 'Jobs', icon: 'jobs', items: [
    ['jobs', 'Job List'],
    ['tags', 'Transaction Tags'],
    ['phase-groups', 'Phase Groups'],
  ] },
  { group: 'Employees', icon: 'users', items: [
    ['employees', 'Employee List'],
    ['employee-rates', 'Rates'],
    ['employee-tm-rates', 'T&M Rates'],
    ['pay-classes', 'Pay Classes'],
    ['cost-adjustments', 'Cost Adjustments'],
    ['workers-comp', "Workers' Comp"],
    ['rate-sets', 'Rate Sets'],
    ['departments', 'Departments'],
  ] },
  { group: 'Equipment', icon: 'equipment', items: [
    ['equipment', 'Equipment List'],
    ['equipment-rates', 'Rates'],
    ['equipment-tm-rates', 'T&M Rates'],
  ] },
  { group: 'Materials', icon: 'file', items: [
    ['vendors', 'Vendor List'],
    ['materials', 'Library Materials'],
    ['material-costs', 'Material Costs'],
  ] },
  { leaf: ['hour-codes', 'Non-Work Hour Codes', 'timecard'] },
  { leaf: ['export', 'Export to Accounting', 'download'] },
  { leaf: ['preferences', 'Preferences', 'options'] },
  { leaf: ['list-sync', 'List Sync', 'refresh'] },
  { leaf: ['integrations', 'Integrations', 'globe'] },
  { leaf: ['users', 'Users', 'user'] },
  { leaf: ['capabilities', 'User Capabilities', 'users'] },
  { leaf: ['schedule-jobs', 'Schedule Jobs', 'calendar'] },
  { leaf: ['cost-codes', 'Cost Codes', 'code'] },
];

export const setupPath = (slug) => `/setup/${slug}`;

export function setupPages() {
  return SETUP_TREE.flatMap((n) => (n.leaf
    ? [{ slug: n.leaf[0], label: n.leaf[1], group: null }]
    : n.items.map(([slug, label]) => ({ slug, label, group: n.group }))));
}

export const findSetup = (slug) => setupPages().find((p) => p.slug === slug) || null;

// Page title: rates pages carry their group ("Employee Rates").
export function setupTitle(page) {
  if (!page) return 'Setup';
  if (page.group === 'Employees' && /Rates$/.test(page.label)) return `Employee ${page.label}`;
  if (page.group === 'Equipment' && /Rates$/.test(page.label)) return `Equipment ${page.label}`;
  return page.label;
}

// Old /admin?tab=… links and where they live now.
const LEGACY_TABS = {
  users: 'users', jobs: 'jobs', schedjobs: 'schedule-jobs', tags: 'tags', employee: 'employees', pay_class: 'pay-classes',
  department: 'departments', equipment: 'equipment', vendor: 'vendors', material: 'materials', cost_code: 'cost-codes',
  hour_code: 'hour-codes', rates: 'employee-rates', listsync: 'list-sync', signoff: 'preferences', settings: 'preferences',
};

export function legacySetupPath(search = '') {
  const p = new URLSearchParams(search);
  const tab = p.get('tab') || 'users';
  if (tab === 'settings' && p.get('section') === 'export') return setupPath('export');
  if (tab === 'signoff') return `${setupPath('preferences')}?tab=signatures`;
  const slug = LEGACY_TABS[tab] || 'users';
  const q = p.get('q');
  return `${setupPath(slug)}${q ? `?q=${encodeURIComponent(q)}` : ''}`;
}
