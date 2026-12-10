// Left navigation tree, in HeavyJob order, plus the matching used for the
// active item and the breadcrumb trail. Pure functions so they can be tested.
import { REPORT_TREE, reportPath } from './reportList.js';
import { SETUP_TREE, ALLEN_ADMIN, setupPath } from './setupList.js';

const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

// role: 'all' | 'office' | 'admin'
function reportNodes() {
  const leaf = ([slug, label, office]) => ({ key: `r-${slug}`, label, to: reportPath(slug), role: office ? 'office' : 'all' });
  return REPORT_TREE.map((n) => (n.leaf
    ? leaf(n.leaf)
    : { key: `rg-${slugify(n.group)}`, label: n.group, role: 'all', children: n.items.map(leaf) }));
}

function setupNodes() {
  const leaf = ([slug, label]) => ({ key: `s-${slug}`, label, to: setupPath(slug), role: 'admin' });
  return SETUP_TREE.map((n) => (n.leaf
    ? leaf(n.leaf)
    : { key: `sg-${slugify(n.group)}`, label: n.group, role: 'admin', crumb: n.group !== ALLEN_ADMIN, children: n.items.map(leaf) }));
}

export function buildNav({ isOffice = false, isAdmin = false } = {}) {
  const allow = (role) => role === 'all' || (role === 'office' && isOffice) || (role === 'admin' && isAdmin);
  const tree = [
    { key: 'dashboard', label: 'Dashboard', icon: 'dashboard', to: '/', role: 'office' },
    {
      key: 'controls', label: 'Project Controls', icon: 'briefcase', role: 'office', children: [
        { key: 'change-orders', label: 'Change Orders', to: '/change-orders', prefix: true, role: 'office' },
        { key: 'tm-tickets', label: 'T&M Tickets', to: '/tm-tickets', prefix: true, role: 'office' },
        { key: 'tm-rates', label: 'T&M Rates', to: '/tm-rates', role: 'office' },
        { key: 'job-setup', label: 'Job Setup', to: '/job-setup', role: 'office' },
        { key: 'alerts', label: 'Alerts', to: '/alerts', role: 'office' },
      ],
    },
    { key: 'digest', label: 'Daily Digest', icon: 'newspaper', to: '/digest', role: 'office' },
    {
      key: 'timecards', label: 'Time Cards', icon: 'timecard', role: 'all', children: [
        { key: 'all-cards', label: 'All Cards', to: '/cards', role: 'office' },
        { key: 'my-cards', label: 'My Cards', to: isOffice ? '/mine' : '/', role: 'all' },
        { key: 'new-card', label: 'New Card', to: '/new', role: 'all' },
      ],
    },
    { key: 'quantities', label: 'Quantities', icon: 'calculator', to: '/quantities', role: 'office' },
    {
      key: 'safety', label: 'Safety', icon: 'cone', role: 'all', children: [
        { key: 'safety-observations', label: 'Observations', to: '/safety/observations', role: 'all' },
        { key: 'safety-meetings', label: 'Toolbox Talks', to: '/safety/meetings', role: 'all' },
        { key: 'safety-incidents', label: 'Incidents', to: '/safety/incidents', role: 'all' },
        { key: 'safety-forms', label: 'Forms', to: '/safety/forms', role: 'all' },
        { key: 'safety-certs', label: 'Certifications', to: '/safety/certs', role: 'all' },
        { key: 'safety-sds', label: 'SDS Library', to: '/safety/sds', role: 'all' },
        { key: 'safety-bonus', label: 'Safety Bonus', to: '/safety/bonus', role: 'office' },
      ],
    },
    {
      key: 'tools', label: 'Tools', icon: 'wrench', role: 'all', children: [
        { key: 'files', label: 'Photos & Docs', to: '/files', role: 'all' },
        {
          // Allen-only tools, kept together under HeavyJob's Photos & Docs.
          key: 'allen-tools', label: 'Allen Tools', role: 'all', flat: true, children: [
            { key: 'diary-notes', label: 'Diary Notes', to: '/diary-notes', role: 'all' },
            {
              key: 'live', label: 'Live Allen Data', role: 'all', children: [
                { key: 'live-ils', label: 'Live ILS', to: '/live/ils', role: 'all' },
                { key: 'live-qc', label: 'Live QC Data', to: '/live/qc', role: 'all' },
                { key: 'live-po', label: 'Purchase Orders', to: '/live/po', role: 'all' },
                { key: 'live-weather', label: 'Plant Weather', to: '/live/weather', role: 'all' },
              ],
            },
            { key: 'repairs', label: 'Repair Requests', to: '/requests/repairs', role: 'all' },
            { key: 'trucks', label: 'Truck Orders', to: '/requests/trucks', role: 'all' },
            { key: 'field-links', label: 'Field Links', to: '/field-links', role: 'all' },
            { key: 'payroll', label: 'Payroll', to: '/payroll', role: 'office' },
            { key: 'cost-export', label: 'Cost Export', to: '/cost-export', role: 'office' },
            { key: 'activity', label: 'Activity', to: '/activity', role: 'office' },
          ],
        },
      ],
    },
    { key: 'reports', label: 'Reports', icon: 'reports', role: 'all', children: reportNodes() },
    { key: 'setup', label: 'Setup', icon: 'setup', role: 'admin', children: setupNodes() },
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
// A card page highlights the list it was opened from (All Cards or My Cards).
const EXTRA = [
  { test: (p) => p.startsWith('/card/'), trail: ['Time Cards', 'Time Card'], active: ({ cardScope }) => (cardScope === 'all' ? 'all-cards' : 'my-cards') },
  { test: (p) => p === '/schedule-jobs', trail: ['Setup', 'Schedule Jobs'], active: () => 's-schedule-jobs' },
  { test: (p) => p === '/reports' || p === '/reports/', trail: ['Reports'], active: () => null },
  { test: (p) => p === '/setup' || p === '/setup/', trail: ['Setup'], active: () => null },
  { test: (p) => p === '/safety' || p === '/safety/', trail: ['Safety', 'Observations'], active: () => 'safety-observations' },
];

const hasKey = (nodes, key) => nodes.some((n) => n.key === key || (n.children && hasKey(n.children, key)));

// Keys of the groups that hold `key`, outermost first.
function groupsAbove(nodes, key, above = []) {
  for (const n of nodes) {
    if (n.key === key) return above;
    if (n.children) {
      const got = groupsAbove(n.children, key, [...above, n.key]);
      if (got) return got;
    }
  }
  return null;
}

// Returns { trail: [labels], activeKey, openKeys: [ancestor keys], icon }.
// opts.cardScope: 'all' | 'mine', the Time Cards list a card was opened from.
export function locate(tree, pathname, search = '', opts = {}) {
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
    // Report groups and the Allen groups are only a level in the menu; the breadcrumb skips them.
    const inCrumb = (a) => !a.key.startsWith('rg-') && a.crumb !== false && !a.flat;
    const crumbs = [...best.ancestors.filter(inCrumb), best.node].map((n) => n.label);
    return { trail: crumbs, activeKey: best.node.key, openKeys: best.ancestors.map((a) => a.key), icon: top.icon };
  }
  const extra = EXTRA.find((e) => e.test(pathname));
  if (extra) {
    const top = tree.find((n) => n.label === extra.trail[0]);
    let active = extra.active(opts);
    if (active === 'all-cards' && !hasKey(tree, active)) active = 'my-cards';
    const open = (active && groupsAbove(tree, active)) || (top ? [top.key] : []);
    return { trail: extra.trail, activeKey: active, openKeys: open, icon: top?.icon };
  }
  return { trail: [], activeKey: null, openKeys: [], icon: null };
}

// Flat links for the phone tab strip: plain items and first-level children,
// with deep trees (Reports, Setup) collapsed to one link each.
const GROUP_LINK = { reports: '/reports', setup: '/setup', safety: '/safety' };
export function mobileLinks(tree) {
  return tree.flatMap((n) => {
    if (!n.children) return [n];
    if (GROUP_LINK[n.key]) return [{ key: n.key, label: n.label, to: GROUP_LINK[n.key], prefix: true }];
    // A group inside a section (Tools → Live Allen Data) is one link to its first page;
    // a flat group (Allen Tools) lists its own pages.
    const link = (c) => (c.children ? { key: c.key, label: c.label, to: c.children[0].to } : c);
    return n.children.flatMap((c) => (c.flat ? c.children.map(link) : [link(c)]));
  });
}
