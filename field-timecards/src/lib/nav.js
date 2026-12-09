// Left navigation tree, in HeavyJob order, plus the matching used for the
// active item and the breadcrumb trail. Pure functions so they can be tested.
import { REPORTS } from './reportList.js';

// role: 'all' | 'office' | 'admin'
const SETUP = [
  ['jobs', 'Jobs', 'jobs'],
  ['employee', 'Employees', 'users'],
  ['pay_class', 'Pay Classes', 'code'],
  ['department', 'Departments', 'code'],
  ['equipment', 'Equipment', 'equipment'],
  ['rates', 'Rates', 'code'],
  ['hour_code', 'Hour Codes', 'timecard'],
  ['cost_code', 'Cost Codes', 'code'],
  ['material', 'Materials', 'file'],
  ['vendor', 'Vendors', 'users'],
  ['tags', 'Job Tags', 'code'],
  ['schedjobs', 'Schedule Jobs', 'calendar'],
  ['export', 'Export to Accounting', 'download', '/admin?tab=settings&section=export'],
  ['listsync', 'List Sync', 'refresh'],
  ['signoff', 'Sign-off Questions', 'status'],
  ['users', 'Users', 'user'],
  ['prefs', 'Preferences', 'options', '/admin?tab=settings&section=prefs'],
];

export function buildNav({ isOffice = false, isAdmin = false } = {}) {
  const allow = (role) => role === 'all' || (role === 'office' && isOffice) || (role === 'admin' && isAdmin);
  const defaultReport = isOffice ? 'status' : 'job';
  const tree = [
    { key: 'dashboard', label: 'Dashboard', icon: 'dashboard', to: '/', role: 'office' },
    {
      key: 'controls', label: 'Project Controls', icon: 'controls', role: 'office', children: [
        { key: 'change-orders', label: 'Change Orders', to: '/change-orders', prefix: true, role: 'office' },
        { key: 'tm-tickets', label: 'T&M Tickets', to: '/tm-tickets', prefix: true, role: 'office' },
        { key: 'tm-rates', label: 'T&M Rates', to: '/tm-rates', role: 'office' },
      ],
    },
    { key: 'digest', label: 'Daily Digest', icon: 'digest', to: '/digest', role: 'office' },
    {
      key: 'timecards', label: 'Time Cards', icon: 'timecard', role: 'all', children: [
        { key: 'all-cards', label: 'All Cards', to: '/cards', role: 'office' },
        { key: 'my-cards', label: 'My Cards', to: isOffice ? '/mine' : '/', role: 'all' },
        { key: 'new-card', label: 'New Card', to: '/new', role: 'all' },
      ],
    },
    { key: 'quantities', label: 'Quantities', icon: 'quantities', to: '/quantities', role: 'office' },
    {
      key: 'tools', label: 'Tools', icon: 'tools', role: 'all', children: [
        { key: 'files', label: 'Photos & Docs', to: '/files', role: 'all' },
        { key: 'payroll', label: 'Payroll', to: '/payroll', role: 'office' },
        { key: 'cost-export', label: 'Cost Export', to: '/cost-export', role: 'office' },
        { key: 'activity', label: 'Activity', to: '/activity', role: 'office' },
      ],
    },
    {
      key: 'reports', label: 'Reports', icon: 'reports', role: 'all', children: REPORTS.map(([group, items]) => ({
        key: `rg-${group}`, label: group, role: 'all', children: items.map(([k, label, office]) => ({
          key: `r-${k}`, label, to: `/reports?r=${k}`, role: office ? 'office' : 'all', isDefault: k === defaultReport,
        })),
      })),
    },
    {
      key: 'setup', label: 'Setup', icon: 'setup', role: 'admin', children: SETUP.map(([k, label, , to]) => ({
        key: `s-${k}`, label, to: to || `/admin?tab=${k}`, role: 'admin', isDefault: k === 'users', soft: k === 'prefs' ? ['section'] : undefined,
      })),
    },
  ];
  const prune = (items) => items
    .filter((n) => allow(n.role))
    .map((n) => (n.children ? { ...n, children: prune(n.children) } : n))
    .filter((n) => !n.children || n.children.length);
  return prune(tree);
}

function split(to) {
  const [path, query = ''] = to.split('?');
  return { path, query: new URLSearchParams(query) };
}

// Score how well a leaf matches the location: 0 = no match, higher = better.
export function matchScore(leaf, pathname, search = '') {
  if (!leaf.to) return 0;
  const { path, query } = split(leaf.to);
  const here = new URLSearchParams(search);
  const pathOk = pathname === path || (leaf.prefix && pathname.startsWith(`${path}/`));
  if (!pathOk) return 0;
  let score = 1;
  for (const [k, v] of query) {
    const got = here.get(k);
    if (got === v) score += 2;
    else if (got == null && leaf.isDefault) score += 1;
    else if (got == null && leaf.soft?.includes(k)) score += 0.5;
    else return 0;
  }
  return score;
}

// Routes that are not in the menu but still get a breadcrumb.
const EXTRA = [
  { test: (p) => p.startsWith('/card/'), trail: ['Time Cards', 'Time Card'], active: 'my-cards' },
  { test: (p) => p === '/schedule-jobs', trail: ['Setup', 'Schedule Jobs'], active: 's-schedjobs' },
];

// Returns { trail: [labels], activeKey, openKeys: [ancestor keys], icon }.
export function locate(tree, pathname, search = '') {
  let best = null;
  const walk = (nodes, ancestors) => {
    for (const n of nodes) {
      if (n.children) walk(n.children, [...ancestors, n]);
      else {
        const score = matchScore(n, pathname, search);
        if (score && (!best || score > best.score)) best = { score, node: n, ancestors };
      }
    }
  };
  walk(tree, []);
  if (best) {
    const top = best.ancestors[0] || best.node;
    // Report groups are only a level in the menu; the breadcrumb skips them.
    const crumbs = [...best.ancestors.filter((a) => !a.key.startsWith('rg-')), best.node].map((n) => n.label);
    return { trail: crumbs, activeKey: best.node.key, openKeys: best.ancestors.map((a) => a.key), icon: top.icon };
  }
  const extra = EXTRA.find((e) => e.test(pathname));
  if (extra) {
    const top = tree.find((n) => n.label === extra.trail[0]);
    return { trail: extra.trail, activeKey: extra.active, openKeys: top ? [top.key] : [], icon: top?.icon };
  }
  return { trail: [], activeKey: null, openKeys: [], icon: null };
}

// Flat links for the phone tab strip: plain items and first-level children,
// with deep trees (Reports, Setup) collapsed to one link each.
const GROUP_LINK = { reports: '/reports', setup: '/admin' };
export function mobileLinks(tree) {
  return tree.flatMap((n) => {
    if (!n.children) return [n];
    if (GROUP_LINK[n.key]) return [{ key: n.key, label: n.label, to: GROUP_LINK[n.key], prefix: true }];
    return n.children.filter((c) => !c.children);
  });
}
