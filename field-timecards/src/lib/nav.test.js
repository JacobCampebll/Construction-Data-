import { describe, it, expect } from 'vitest';
import { buildNav, locate, matchScore, mobileLinks } from './nav.js';

const labels = (tree) => tree.map((n) => n.label);

describe('buildNav', () => {
  it('lists the HeavyJob order for admins', () => {
    expect(labels(buildNav({ isOffice: true, isAdmin: true }))).toEqual([
      'Dashboard', 'Project Controls', 'Daily Digest', 'Time Cards', 'Quantities', 'Tools', 'Reports', 'Setup',
    ]);
  });

  it('gives foremen only their pages', () => {
    const tree = buildNav({});
    expect(labels(tree)).toEqual(['Time Cards', 'Tools', 'Reports']);
    expect(labels(tree[0].children)).toEqual(['My Cards', 'New Card']);
    expect(tree[0].children[0].to).toBe('/');
    expect(labels(tree[1].children)).toEqual(['Photos & Docs']);
    const reportKeys = tree[2].children.flatMap((g) => g.children.map((c) => c.key));
    expect(reportKeys).not.toContain('r-status');
    expect(reportKeys).not.toContain('r-cost');
  });

  it('hides Setup from office users', () => {
    expect(labels(buildNav({ isOffice: true }))).not.toContain('Setup');
  });
});

describe('locate', () => {
  const tree = buildNav({ isOffice: true, isAdmin: true });
  it.each([
    ['/', '', ['Dashboard']],
    ['/files', '', ['Tools', 'Photos & Docs']],
    ['/admin', '?tab=employee', ['Setup', 'Employees']],
    ['/admin', '', ['Setup', 'Users']],
    ['/admin', '?tab=settings&section=export', ['Setup', 'Export to Accounting']],
    ['/admin', '?tab=settings', ['Setup', 'Preferences']],
    ['/reports', '?r=history', ['Reports', 'Time card history']],
    ['/reports', '', ['Reports', 'Time card status (schedule vs cards)']],
    ['/change-orders/abc', '', ['Project Controls', 'Change Orders']],
    ['/card/123', '', ['Time Cards', 'Time Card']],
    ['/schedule-jobs', '', ['Setup', 'Schedule Jobs']],
  ])('%s%s -> %j', (path, search, trail) => {
    expect(locate(tree, path, search).trail).toEqual(trail);
  });

  it('opens the groups that contain the active page', () => {
    const w = locate(tree, '/reports', '?r=emp');
    expect(w.activeKey).toBe('r-emp');
    expect(w.openKeys).toEqual(['reports', 'rg-Hours']);
    expect(w.icon).toBe('reports');
  });

  it('returns an empty trail for unknown pages', () => {
    expect(locate(tree, '/nope').trail).toEqual([]);
  });

  it('foreman default report is the job summary', () => {
    expect(locate(buildNav({}), '/reports', '').trail).toEqual(['Reports', 'Job summary']);
  });
});

describe('matchScore and mobileLinks', () => {
  it('rejects a mismatched query', () => {
    expect(matchScore({ to: '/admin?tab=jobs' }, '/admin', '?tab=employee')).toBe(0);
    expect(matchScore({ to: '/files' }, '/files', '')).toBeGreaterThan(0);
  });

  it('collapses Reports and Setup to one phone link each', () => {
    const links = mobileLinks(buildNav({ isOffice: true, isAdmin: true }));
    expect(links.find((l) => l.key === 'reports').to).toBe('/reports');
    expect(links.find((l) => l.key === 'setup').to).toBe('/admin');
    expect(links.map((l) => l.label)).toContain('Photos & Docs');
  });
});
