// Left navigation tree, in HeavyJob order, plus the matching used for the
// active item and the breadcrumb trail. Pure functions so they can be tested.
import { REPORT_TREE, reportPath, navLabelOf } from './reportList.js';
import { SETUP_TREE, ALLEN_ADMIN, setupPath, setupDetail } from './setupList.js';

const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

// role: 'all' | 'office' | 'admin'
// The menu shows HeavyJob's short labels (Cost Code Reports › Summary); the breadcrumb shows
// the page title (crumbLabel). Only groups flagged crumb: true stay in the breadcrumb.
function reportNodes() {
  const leaf = (t) => {
    const [slug, label, office] = t;
    return { key: `r-${slug}`, label: navLabelOf(t), crumbLabel: label, to: reportPath(slug), role: office ? 'office' : 'all' };
  };
  return REPORT_TREE.map((n) => (n.leaf
    ? leaf(n.leaf)
    : { key: `rg-${slugify(n.group)}`, label: n.group, role: n.office ? 'office' : 'all', crumb: Boolean(n.crumb), children: n.items.map(leaf) }));
}

function setupNodes() {
  const leaf = ([slug, label]) => ({ key: `s-${slug}`, label, to: setupPath(slug), role: 'admin' });
  // Pages inside HeavyJob's groups carry a small icon (A3); Allen Admin pages stay plain.
  const child = (allen) => (t) => ({ ...leaf(t), ...(!allen && t[2] ? { leafIcon: t[2] } : {}) });
  return SETUP_TREE.map((n) => (n.leaf
    ? leaf(n.leaf)
    : { key: `sg-${slugify(n.group)}`, label: n.group, role: 'admin', crumb: n.group !== ALLEN_ADMIN, children: n.items.map(child(n.group === ALLEN_ADMIN)) }));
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
    // One Time Cards entry, as in HeavyJob. The workspace covers the list, My cards
    // (list footer / Foremen filter) and New Time Card (landing and list link).
    {
      key: 'timecards', label: 'Time Cards', icon: 'timecard', role: 'all',
      to: isOffice ? '/cards' : '/mine', also: isOffice ? ['/mine', '/new'] : ['/', '/new'],
    },
    { key: 'quantities', label: 'Quantities', icon: 'calculator', to: '/quantities', role: 'office' },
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
                { key: 'live-schedule', label: 'Crew Schedule', to: '/live/schedule', role: 'all' },
                { key: 'live-po', label: 'Purchase Orders', to: '/live/po', role: 'all' },
                { key: 'live-weather', label: 'Plant Weather', to: '/live/weather', role: 'all' },
                { key: 'live-motive', label: 'Fleet / Motive', to: '/live/motive', role: 'all' },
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
    // Safety opens its own module (its own left menu); this is the way in from Manager.
    { key: 'safety', label: 'Safety', icon: 'cone', to: '/safety/dashboard', prefix: true, role: 'all' },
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
  if (!pathOk) return leaf.also?.includes(pathname) ? 1 : 0;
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
// A card page highlights Time Cards.
const EXTRA = [
  { test: (p) => p.startsWith('/card/'), trail: ['Time Cards', 'Time Card'], active: () => 'timecards' },
  { test: (p) => p === '/schedule-jobs', trail: ['Setup', 'Schedule Jobs'], active: () => 's-schedule-jobs' },
  { test: (p) => p === '/reports' || p === '/reports/', trail: ['Reports'], active: () => null },
  { test: (p) => p === '/setup' || p === '/setup/', trail: ['Setup'], active: () => null },
  // Safety module (its own tree, see buildSafetyNav).
  { test: (p) => p === '/safety' || p === '/safety/', trail: ['Dashboard'], active: () => 'sf-dashboard' },
  { test: (p) => /^\/safety\/inspections\/[^/]+$/.test(p), trail: ['Inspections', 'Inspection'], active: () => 'sf-inspections' },
  { test: (p) => /^\/safety\/meetings\/[^/]+$/.test(p), trail: ['Meetings', 'Meeting'], active: () => 'sf-meetings' },
  { test: (p) => p === '/safety/forms', trail: ['Inspections'], active: () => 'sf-inspections' },
  { test: (p) => p === '/safety/observe', trail: ['Observations', 'Quick Observation'], active: () => 'sf-observations' },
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

// Returns { trail: [labels], links: [path or null per crumb], activeKey, openKeys: [ancestor keys], icon }.
// opts.cardScope: 'all' | 'mine', the Time Cards list a card was opened from.
// opts.tail: the last crumb a detail page names (a Setup record: Job List › 100100). Setup detail
// routes (/setup/<slug>/…) get the parent page's trail, the parent as a link, then the tail.
export function locate(tree, pathname, search = '', opts = {}) {
  const detail = setupDetail(pathname);
  if (detail) {
    const parent = locate(tree, setupPath(detail.slug), '', {});
    if (parent.trail.length) {
      const links = parent.trail.map((_, i) => (i === parent.trail.length - 1 ? setupPath(detail.slug) : null));
      return { ...parent, trail: [...parent.trail, opts.tail || detail.tail], links: [...links, null] };
    }
  }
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
    // Report groups and the Allen groups are only a level in the menu; the breadcrumb skips them,
    // except the report groups HeavyJob names in its trail (crumb: true).
    const inCrumb = (a) => (a.key.startsWith('rg-') ? a.crumb === true : a.crumb !== false && !a.flat);
    const crumbs = [...best.ancestors.filter(inCrumb), best.node].map((n) => n.crumbLabel || n.label);
    return { trail: crumbs, activeKey: best.node.key, openKeys: best.ancestors.map((a) => a.key), icon: top.icon };
  }
  const extra = EXTRA.find((e) => e.test(pathname));
  if (extra) {
    const top = tree.find((n) => n.label === extra.trail[0]);
    let active = extra.active(opts);
    if (active && !hasKey(tree, active)) active = null;
    const open = (active && groupsAbove(tree, active)) || (top ? [top.key] : []);
    return { trail: extra.trail, activeKey: active, openKeys: open, icon: top?.icon };
  }
  return { trail: [], activeKey: null, openKeys: [], icon: null };
}

// Flat links for the phone tab strip: plain items and first-level children,
// with deep trees (Reports, Setup) collapsed to one link each.
const GROUP_LINK = { reports: '/reports', setup: '/setup', safety: '/safety/dashboard' };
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

// ---------------------------------------------------------------------------
// Safety module: its own left menu, in HCSS Safety order, plus the Allen-only pages.
// ---------------------------------------------------------------------------
export const SAFETY_ROOT = 'Safety';

export function buildSafetyNav({ isOffice = false, isAdmin = false, isSafety = false } = {}) {
  const allow = (role) => role === 'all' || (role === 'office' && isOffice) || (role === 'admin' && isAdmin)
    || (role === 'forms' && (isOffice || isSafety));
  const tree = [
    { key: 'sf-dashboard', label: 'Dashboard', icon: 'gauge', to: '/safety/dashboard', role: 'all' },
    { key: 'sf-outstanding', label: 'Outstanding Items', icon: 'bell', to: '/safety/outstanding', role: 'all' },
    { key: 'sf-meetings', label: 'Meetings', icon: 'users', to: '/safety/meetings', role: 'all' },
    { key: 'sf-inspections', label: 'Inspections', icon: 'clipboard', to: '/safety/inspections', role: 'all' },
    { key: 'sf-incidents', label: 'Incidents', icon: 'cone', to: '/safety/incidents', role: 'all' },
    { key: 'sf-observations', label: 'Observations', icon: 'eye', to: '/safety/observations', role: 'all' },
    { key: 'sf-observations-link', label: 'Observations Web Link', icon: 'scan', to: '/safety/observations-link', role: 'all' },
    { key: 'sf-schedule', label: 'Schedule', icon: 'calendar', to: '/safety/schedule', role: 'all' },
    {
      key: 'sf-reports', label: 'Reports', icon: 'chart', role: 'all', children: [
        { key: 'sf-r-employee-metrics', label: 'Employee Metrics', to: '/safety/reports/employee-metrics', role: 'all' },
        { key: 'sf-r-analytics', label: 'Analytics', to: '/safety/reports/analytics', role: 'all' },
        { key: 'sf-r-meeting-details', label: 'Meeting Details', to: '/safety/reports/meeting-details', role: 'all' },
      ],
    },
    {
      key: 'sf-setup', label: 'Setup', icon: 'setup', role: 'all', children: [
        { key: 'sf-s-alerts', label: 'Alerts', to: '/safety/setup/alerts', role: 'admin' },
        { key: 'sf-s-forms', label: 'Inspection Forms', to: '/safety/setup/forms', role: 'forms' },
      ],
    },
    {
      key: 'sf-allen', label: 'Allen Tools', icon: 'wrench', role: 'all', flat: true, children: [
        { key: 'sf-certs', label: 'Certifications', to: '/safety/certs', role: 'all' },
        { key: 'sf-sds', label: 'SDS Library', to: '/safety/sds', role: 'all' },
        { key: 'sf-references', label: 'Field References', to: '/safety/references', role: 'all' },
        { key: 'sf-bonus', label: 'Safety Bonus', to: '/safety/bonus', role: 'office' },
      ],
    },
  ];
  const prune = (items) => items
    .filter((n) => allow(n.role))
    .map((n) => (n.children ? { ...n, children: prune(n.children) } : n))
    .filter((n) => !n.children || n.children.length);
  return prune(tree);
}

// Breadcrumb for the Safety module: "Safety › Meetings", "Safety › Reports › Analytics".
// tail: an extra last crumb a detail page names (the form's name).
export function locateSafety(tree, pathname, search = '', tail) {
  const w = locate(tree, pathname, search);
  if (!w.trail.length) return w;
  let trail = [SAFETY_ROOT, ...w.trail];
  if (tail && /^\/safety\/(inspections|meetings)\/[^/]+$/.test(pathname)) trail = [...trail.slice(0, -1), tail];
  return { ...w, trail, icon: w.icon || 'cone' };
}

// Phone strip for the Safety module: first-level pages; Reports and Setup are one link each,
// Allen Tools lists its own pages.
export function safetyMobileLinks(tree) {
  return tree.flatMap((n) => {
    if (!n.children) return [n];
    if (n.key === 'sf-allen') return n.children;
    return [{ key: n.key, label: n.label, to: n.children[0].to, prefix: true, also: n.children.map((c) => c.to) }];
  });
}
