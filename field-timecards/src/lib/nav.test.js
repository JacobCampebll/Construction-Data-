import { describe, it, expect } from 'vitest';
import { buildNav, buildSafetyNav, locate, locateSafety, matchScore, mobileLinks, safetyMobileLinks } from './nav.js';
import { REPORT_TREE, reportsFor, findReport, legacyReportPath } from './reportList.js';
import { SETUP_TREE, setupPages, legacySetupPath, setupTitle, findSetup } from './setupList.js';

const labels = (tree) => tree.map((n) => n.label);
const node = (tree, label) => tree.find((n) => n.label === label);

describe('buildNav', () => {
  it('lists the HeavyJob order for admins', () => {
    expect(labels(buildNav({ isOffice: true, isAdmin: true }))).toEqual([
      'Dashboard', 'Project Controls', 'Daily Digest', 'Time Cards', 'Quantities', 'Tools', 'Safety', 'Reports', 'Setup',
    ]);
  });

  it('gives foremen only their pages', () => {
    const tree = buildNav({});
    expect(labels(tree)).toEqual(['Time Cards', 'Tools', 'Safety', 'Reports']);
    // B9: one Time Cards entry with no children, as in HeavyJob.
    expect(tree[0].children).toBeUndefined();
    expect(tree[0].to).toBe('/mine');
    // Desktop Manager only: no Field App entry (the iPad gets the Field App by device).
    expect(labels(tree[1].children)).toEqual(['Photos & Docs', 'Allen Tools']);
    expect(JSON.stringify(tree)).not.toMatch(/"to":"\/field(\/|")/);
    const allen = node(tree[1].children, 'Allen Tools');
    expect(labels(allen.children)).toEqual(['Diary Notes', 'Live Allen Data', 'Repair Requests', 'Truck Orders', 'Field Links']);
    expect(labels(node(allen.children, 'Live Allen Data').children)).toEqual(['Live ILS', 'Live QC Data', 'Crew Schedule', 'Purchase Orders', 'Plant Weather', 'Fleet / Motive']);
    const keys = JSON.stringify(tree[3]);
    expect(keys).not.toContain('r-schedule-vs-cards');
    expect(keys).not.toContain('r-costs-by-tag');
    expect(keys).not.toContain('r-job-cost');
    expect(keys).not.toContain('r-tm-report');
    expect(labels(tree[3].children)).not.toContain('Allen Reports');
  });

  it('hides Setup from office users', () => {
    expect(labels(buildNav({ isOffice: true }))).not.toContain('Setup');
  });
});

describe('Reports tree (H1–H3)', () => {
  const reports = node(buildNav({ isOffice: true, isAdmin: true }), 'Reports');

  // A1/A2: HeavyJob's exact menu labels, then one office-only "Allen Reports" group at the bottom.
  it('follows HeavyJob menu labels and order, with Allen Reports at the bottom (A1, A2)', () => {
    expect(labels(reports.children)).toEqual([
      'Job Reports', 'Cost Code Reports', 'Daily Report', 'Weekly Reports', 'Time Card Reports',
      'Signatures', 'Employee Detail', 'Equipment Detail', 'Materials and Subs', 'Allen Reports',
    ]);
    expect(labels(node(reports.children, 'Job Reports').children)).toEqual(['Production Analysis', 'Job Summary', 'End-Of-Job Review']);
    expect(labels(node(reports.children, 'Cost Code Reports').children)).toEqual(['Summary', 'Detail', 'Costs By Tag', 'Quantities By Tag']);
    expect(labels(node(reports.children, 'Weekly Reports').children)).toEqual(['Weekly', 'Employee Hours', 'Equipment Hours']);
    expect(labels(node(reports.children, 'Time Card Reports').children)).toEqual(['Status', 'Time Card History']);
    expect(labels(node(reports.children, 'Allen Reports').children)).toEqual(['Schedule vs Cards', 'T&M Report', 'Job Cost Detail', 'Cost Per Unit By Cost Code']);
    // The 17 HeavyJob reports (13 leaves under groups + 4 single reports), in order.
    const hj = reports.children.filter((n) => n.label !== 'Allen Reports').flatMap((n) => (n.children ? n.children : [n])).map((n) => n.label);
    expect(hj).toEqual([
      'Production Analysis', 'Job Summary', 'End-Of-Job Review', 'Summary', 'Detail', 'Costs By Tag', 'Quantities By Tag',
      'Daily Report', 'Weekly', 'Employee Hours', 'Equipment Hours', 'Status', 'Time Card History',
      'Signatures', 'Employee Detail', 'Equipment Detail', 'Materials and Subs',
    ]);
  });

  it('keeps full page titles for the pages (A1)', () => {
    expect(findReport('cost-code-summary', true).label).toBe('Cost Code Summary');
    expect(findReport('quantities-by-tag', true).label).toBe('Quantities By Tag Report');
    expect(findReport('time-card-history', true).label).toBe('Time Card History of Changes');
    expect(findReport('weekly', true).label).toBe('Weekly Report');
    expect(findReport('cost-code-summary', true).navLabel).toBe('Summary');
  });

  it('gives every report its own route', () => {
    const all = reportsFor(true);
    expect(new Set(all.map((r) => r.slug)).size).toBe(all.length);
    expect(node(reports.children, 'Daily Report').to).toBe('/reports/daily-report');
    expect(node(node(reports.children, 'Job Reports').children, 'Production Analysis').to).toBe('/reports/production-analysis');
  });

  it('keeps office-only reports from foremen', () => {
    expect(findReport('costs-by-tag', false)).toBeNull();
    expect(findReport('quantities-by-tag', false).label).toBe('Quantities By Tag Report');
    expect(findReport('schedule-vs-cards', true).group).toBe('Allen Reports');
    expect(findReport('schedule-vs-cards', false)).toBeNull();
    expect(reportsFor(false).some((r) => r.office)).toBe(false);
    expect(REPORT_TREE.at(-1).group).toBe('Allen Reports');
    expect(REPORT_TREE.at(-1).office).toBe(true);
  });

  it('sends old ?r= links to the new routes', () => {
    expect(legacyReportPath('?r=production&job=226436&from=2026-12-05')).toBe('/reports/production-analysis?job=226436&from=2026-12-05');
    expect(legacyReportPath('?r=status')).toBe('/reports/schedule-vs-cards');
    expect(legacyReportPath('?r=tag')).toBe('/reports/quantities-by-tag');
    expect(legacyReportPath('')).toBeNull();
    expect(legacyReportPath('?r=nope')).toBeNull();
  });
});

describe('Setup tree (I1)', () => {
  const setup = node(buildNav({ isOffice: true, isAdmin: true }), 'Setup');

  it('follows HeavyJob order', () => {
    expect(labels(setup.children)).toEqual([
      'Jobs', 'Employees', 'Equipment', 'Materials', 'Non-Work Hour Codes', 'Export to Accounting', 'Preferences', 'Allen Admin',
    ]);
    expect(labels(node(setup.children, 'Jobs').children)).toEqual(['Job List', 'Setup Filters', 'Transaction Tags']);
    expect(labels(node(setup.children, 'Employees').children)).toEqual(['Employee List', 'Rates', 'T&M Rates', 'Pay Classes', 'Cost Adjustments', "Workers' Comp"]);
    expect(labels(node(setup.children, 'Allen Admin').children)).toEqual([
      'Phase Groups', 'Rate Sets', 'Material Costs', 'Departments', 'List Sync', 'Integrations', 'Users', 'User Capabilities', 'Schedule Jobs', 'Cost Codes',
    ]);
    expect(labels(node(setup.children, 'Equipment').children)).toEqual(['Equipment List', 'Rates', 'T&M Rates']);
    expect(labels(node(setup.children, 'Materials').children)).toEqual(['Vendor List', 'Library Materials']);
    expect(findSetup('setup-filters').label).toBe('Setup Filters');
    expect(findSetup('material-costs').group).toBe('Allen Admin');
  });

  it('gives every page its own route and a title', () => {
    const pages = setupPages();
    expect(new Set(pages.map((p) => p.slug)).size).toBe(pages.length);
    expect(node(node(setup.children, 'Allen Admin').children, 'List Sync').to).toBe('/setup/list-sync');
    expect(setupTitle(findSetup('employee-rates'))).toBe('Employee Rates');
    expect(setupTitle(findSetup('equipment-tm-rates'))).toBe('Equipment T&M Rates');
    expect(setupTitle(findSetup('workers-comp'))).toBe("Workers' Comp");
    expect(SETUP_TREE.length).toBe(8);
  });

  it('sends old /admin?tab= links to the new routes', () => {
    expect(legacySetupPath('?tab=employee')).toBe('/setup/employees');
    expect(legacySetupPath('')).toBe('/setup/users');
    expect(legacySetupPath('?tab=settings&section=export')).toBe('/setup/export');
    expect(legacySetupPath('?tab=settings&section=prefs')).toBe('/setup/preferences');
    expect(legacySetupPath('?tab=signoff')).toBe('/setup/preferences?tab=signatures');
    expect(legacySetupPath('?tab=schedjobs&q=Smith')).toBe('/setup/schedule-jobs?q=Smith');
  });
});

describe('locate', () => {
  const tree = buildNav({ isOffice: true, isAdmin: true });
  it.each([
    ['/', '', ['Dashboard']],
    ['/files', '', ['Tools', 'Photos & Docs']],
    ['/setup/employees', '', ['Setup', 'Employees', 'Employee List']],
    ['/setup/preferences', '?tab=signatures', ['Setup', 'Preferences']],
    ['/setup', '', ['Setup']],
    ['/reports/time-card-history', '', ['Reports', 'Time Card History of Changes']],
    ['/reports/daily-report', '', ['Reports', 'Daily Report']],
    ['/reports/production-analysis', '?job=1', ['Reports', 'Production Analysis']],
    ['/reports', '', ['Reports']],
    // A3: HeavyJob keeps the group only for Cost Code Reports and Weekly Reports.
    ['/reports/job-summary', '', ['Reports', 'Job Summary']],
    ['/reports/cost-code-summary', '', ['Reports', 'Cost Code Reports', 'Cost Code Summary']],
    ['/reports/employee-hours', '', ['Reports', 'Weekly Reports', 'Employee Hours']],
    ['/reports/time-card-status', '', ['Reports', 'Time Card Status']],
    ['/reports/job-cost', '', ['Reports', 'Job Cost Detail']],
    ['/change-orders/abc', '', ['Project Controls', 'Change Orders']],
    ['/card/123', '', ['Time Cards', 'Time Card']],
    ['/schedule-jobs', '', ['Setup', 'Schedule Jobs']],
    ['/setup/list-sync', '', ['Setup', 'List Sync']],
    ['/payroll', '', ['Tools', 'Payroll']],
    ['/live/qc', '', ['Tools', 'Live Allen Data', 'Live QC Data']],
  ])('%s%s -> %j', (path, search, trail) => {
    expect(locate(tree, path, search).trail).toEqual(trail);
  });

  it('opens the groups that contain the active page', () => {
    const w = locate(tree, '/reports/employee-hours');
    expect(w.activeKey).toBe('r-employee-hours');
    expect(w.openKeys).toEqual(['reports', 'rg-weekly-reports']);
    expect(w.icon).toBe('reports');
  });

  it('highlights the single Time Cards entry on every Time Cards page (B9)', () => {
    const office = buildNav({ isOffice: true });
    expect(node(office, 'Time Cards').to).toBe('/cards');
    expect(node(office, 'Time Cards').children).toBeUndefined();
    for (const p of ['/cards', '/mine', '/new', '/card/1']) expect(locate(office, p).activeKey).toBe('timecards');
    expect(locate(office, '/card/1').trail).toEqual(['Time Cards', 'Time Card']);
    expect(locate(office, '/').activeKey).toBe('dashboard');
    const foreman = buildNav({});
    for (const p of ['/', '/mine', '/new', '/card/1']) expect(locate(foreman, p).activeKey).toBe('timecards');
  });

  it('returns an empty trail for unknown pages', () => {
    expect(locate(tree, '/nope').trail).toEqual([]);
  });
});

describe('matchScore and mobileLinks', () => {
  it('rejects a mismatched path or query', () => {
    expect(matchScore({ to: '/setup/jobs' }, '/setup/employees', '')).toBe(0);
    expect(matchScore({ to: '/x?tab=a' }, '/x', '?tab=b')).toBe(0);
    expect(matchScore({ to: '/files' }, '/files', '')).toBeGreaterThan(0);
  });

  it('collapses Reports and Setup to one phone link each', () => {
    const links = mobileLinks(buildNav({ isOffice: true, isAdmin: true }));
    expect(links.find((l) => l.key === 'reports').to).toBe('/reports');
    expect(links.find((l) => l.key === 'setup').to).toBe('/setup');
    expect(links.map((l) => l.label)).toContain('Photos & Docs');
    // Allen Tools has no phone link of its own; its pages are listed directly.
    expect(links.map((l) => l.label)).not.toContain('Allen Tools');
    expect(links.map((l) => l.label)).toEqual(expect.arrayContaining(['Diary Notes', 'Live Allen Data', 'Payroll', 'Activity']));
    expect(links.find((l) => l.key === 'live').to).toBe('/live/ils');
  });

  it('opens Allen Admin for pages that live there', () => {
    const tree = buildNav({ isOffice: true, isAdmin: true });
    expect(locate(tree, '/schedule-jobs').openKeys).toEqual(['setup', 'sg-allen-admin']);
    expect(locate(tree, '/payroll').openKeys).toEqual(['tools', 'allen-tools']);
  });
});

describe('Safety module menu (A1, A9, A10)', () => {
  const admin = buildSafetyNav({ isOffice: true, isAdmin: true });

  it('lists the HCSS Safety order, then the Allen pages', () => {
    expect(labels(admin)).toEqual([
      'Dashboard', 'Outstanding Items', 'Meetings', 'Inspections', 'Incidents', 'Observations', 'Observations Web Link',
      'Schedule', 'Reports', 'Setup', 'Allen Tools',
    ]);
    expect(labels(node(admin, 'Reports').children)).toEqual(['Employee Metrics', 'Analytics', 'Meeting Details']);
    expect(labels(node(admin, 'Setup').children)).toEqual(['Alerts', 'Inspection Forms']);
    expect(labels(node(admin, 'Allen Tools').children)).toEqual(['Certifications', 'SDS Library', 'Field References', 'Safety Bonus']);
    expect(admin.map((n) => n.icon)).toEqual(['gauge', 'bell', 'users', 'clipboard', 'cone', 'eye', 'scan', 'calendar', 'chart', 'setup', 'wrench']);
    expect(node(admin, 'Meetings').to).toBe('/safety/meetings');
  });

  it('trims Setup and the bonus by role', () => {
    const foreman = buildSafetyNav({});
    expect(labels(foreman)).not.toContain('Setup');
    expect(labels(node(foreman, 'Allen Tools').children)).toEqual(['Certifications', 'SDS Library', 'Field References']);
    expect(labels(node(buildSafetyNav({ isSafety: true }), 'Setup').children)).toEqual(['Inspection Forms']);
    expect(labels(node(buildSafetyNav({ isOffice: true }), 'Setup').children)).toEqual(['Inspection Forms']);
  });

  it('puts one Safety entry in the Manager menu for every role', () => {
    for (const roles of [{}, { isOffice: true }, { isOffice: true, isAdmin: true }]) {
      const tree = buildNav(roles);
      const sf = tree.find((n) => n.key === 'safety');
      expect(sf).toMatchObject({ label: 'Safety', to: '/safety/dashboard', icon: 'cone' });
      expect(sf.children).toBeUndefined();
      expect(tree.map((n) => n.label).indexOf('Safety')).toBe(tree.map((n) => n.label).indexOf('Reports') - 1);
      expect(mobileLinks(tree).find((l) => l.key === 'safety').to).toBe('/safety/dashboard');
    }
  });

  it('builds Safety breadcrumbs', () => {
    expect(locateSafety(admin, '/safety/meetings').trail).toEqual(['Safety', 'Meetings']);
    expect(locateSafety(admin, '/safety/reports/analytics').trail).toEqual(['Safety', 'Reports', 'Analytics']);
    expect(locateSafety(admin, '/safety/setup/alerts').trail).toEqual(['Safety', 'Setup', 'Alerts']);
    expect(locateSafety(admin, '/safety/certs').trail).toEqual(['Safety', 'Certifications']);
    const detail = locateSafety(admin, '/safety/inspections/abc', '', 'Daily JSA');
    expect(detail.trail).toEqual(['Safety', 'Inspections', 'Daily JSA']);
    expect(detail.activeKey).toBe('sf-inspections');
    expect(locateSafety(admin, '/safety/meetings/m1').activeKey).toBe('sf-meetings');
    expect(locateSafety(admin, '/safety').trail).toEqual(['Safety', 'Dashboard']);
  });

  it('gives the phone strip every Safety page', () => {
    const links = safetyMobileLinks(admin);
    expect(links.map((l) => l.label)).toEqual([
      'Dashboard', 'Outstanding Items', 'Meetings', 'Inspections', 'Incidents', 'Observations', 'Observations Web Link',
      'Schedule', 'Reports', 'Setup', 'Certifications', 'SDS Library', 'Field References', 'Safety Bonus',
    ]);
    expect(links.find((l) => l.label === 'Reports').to).toBe('/safety/reports/employee-metrics');
    expect(safetyMobileLinks(buildSafetyNav({})).map((l) => l.label)).not.toContain('Setup');
  });
});

describe('Setup Pass A navigation (A3, A4)', () => {
  const tree = buildNav({ isOffice: true, isAdmin: true });
  const setup = node(tree, 'Setup');

  it('gives HeavyJob group pages a small icon; Allen Admin pages stay plain', () => {
    const icons = (g) => node(setup.children, g).children.map((c) => c.leafIcon || null);
    expect(icons('Jobs')).toEqual(['user', 'tag', 'tag']);
    expect(icons('Employees')).toEqual(['user', 'dollar', 'dollar', 'sitemap', 'plus', 'medkit']);
    expect(icons('Equipment')).toEqual(['equipment', 'dollar', 'dollar']);
    expect(icons('Materials')).toEqual(['handshake', 'tag']);
    expect(icons('Allen Admin').every((x) => x === null)).toBe(true);
  });

  it('detail routes end with the record and link their parent page', () => {
    const job = locate(tree, '/setup/jobs/100100');
    expect(job.trail).toEqual(['Setup', 'Jobs', 'Job List', '100100']);
    expect(job.links).toEqual([null, null, '/setup/jobs', null]);
    expect(job.activeKey).toBe('s-jobs');
    expect(locate(tree, '/setup/employee-rates/set/PRIVATE').trail).toEqual(['Setup', 'Employees', 'Rates', 'PRIVATE']);
    expect(locate(tree, '/setup/equipment-rates/set/EQUIP').trail).toEqual(['Setup', 'Equipment', 'Rates', 'EQUIP']);
    expect(locate(tree, '/setup/jobs/100100', '', { tail: 'Boonesboro' }).trail.at(-1)).toBe('Boonesboro');
    expect(locate(tree, '/setup/jobs').trail).toEqual(['Setup', 'Jobs', 'Job List']);
    expect(locate(tree, '/setup/nope/1').trail).toEqual([]);
  });
});

