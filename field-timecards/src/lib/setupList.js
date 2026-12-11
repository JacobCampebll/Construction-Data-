// Setup pages in HeavyJob's sidebar order. Each page has its own route: /setup/<slug>.
export const ALLEN_ADMIN = 'Allen Admin';

// A node is either a group { group, icon, items: [[slug, label, leafIcon?]] } or a single page { leaf: [slug, label, icon] }.
// leafIcon: HeavyJob's small icon before a page in an open group (Jobs, Employees, Equipment, Materials).
export const SETUP_TREE = [
  { group: 'Jobs', icon: 'jobs', items: [
    ['jobs', 'Job List', 'user'],
    ['setup-filters', 'Setup Filters', 'tag'],
    ['tags', 'Transaction Tags', 'tag'],
  ] },
  { group: 'Employees', icon: 'users', items: [
    ['employees', 'Employee List', 'user'],
    ['employee-rates', 'Rates', 'dollar'],
    ['employee-tm-rates', 'T&M Rates', 'dollar'],
    ['pay-classes', 'Pay Classes', 'sitemap'],
    ['cost-adjustments', 'Cost Adjustments', 'plus'],
    ['workers-comp', "Workers' Comp", 'medkit'],
  ] },
  { group: 'Equipment', icon: 'equipment', items: [
    ['equipment', 'Equipment List', 'equipment'],
    ['equipment-rates', 'Rates', 'dollar'],
    ['equipment-tm-rates', 'T&M Rates', 'dollar'],
  ] },
  { group: 'Materials', icon: 'file', items: [
    ['vendors', 'Vendor List', 'handshake'],
    ['materials', 'Library Materials', 'tag'],
  ] },
  { leaf: ['hour-codes', 'Non-Work Hour Codes', 'timecard'] },
  { leaf: ['export', 'Export to Accounting', 'download'] },
  { leaf: ['preferences', 'Preferences', 'options'] },
  // Allen-only pages, kept together after HeavyJob's own Setup entries.
  { group: ALLEN_ADMIN, icon: 'setup', items: [
    ['phase-groups', 'Phase Groups'],
    ['rate-sets', 'Rate Sets'],
    ['material-costs', 'Material Costs'],
    ['departments', 'Departments'],
    ['list-sync', 'List Sync'],
    ['integrations', 'Integrations'],
    ['users', 'Users'],
    ['capabilities', 'User Capabilities'],
    ['schedule-jobs', 'Schedule Jobs'],
    ['cost-codes', 'Cost Codes'],
  ] },
];

export const setupPath = (slug) => `/setup/${slug}`;

export function setupPages() {
  return SETUP_TREE.flatMap((n) => (n.leaf
    ? [{ slug: n.leaf[0], label: n.leaf[1], group: null }]
    : n.items.map(([slug, label, icon]) => ({ slug, label, group: n.group, icon: icon || null }))));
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

// Detail routes under a Setup page (/setup/jobs/100100, /setup/employee-rates/set/PRIVATE):
// the page's slug and the record named in the last crumb.
export function setupDetail(pathname = '') {
  const m = /^\/setup\/([^/]+)\/(.+?)\/?$/.exec(pathname);
  if (!m || !findSetup(m[1])) return null;
  const rest = m[2].split('/').filter(Boolean);
  return { slug: m[1], tail: decodeURIComponent(rest[rest.length - 1] || '') };
}
