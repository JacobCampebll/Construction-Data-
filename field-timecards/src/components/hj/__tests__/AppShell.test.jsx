import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AppShell, { initials } from '../AppShell.jsx';

const profile = { display_name: 'Pat Lee', role: 'admin', email: 'pat@example.com' };
const shell = (path, props = {}) => render(
  <MemoryRouter initialEntries={[path]}>
    <AppShell profile={profile} isOffice isAdmin onSignOut={props.onSignOut || (() => {})}><p>page body</p></AppShell>
  </MemoryRouter>,
);

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

describe('AppShell', () => {
  it('derives initials', () => {
    expect(initials('Pat Lee')).toBe('PL');
    expect(initials('pat@example.com')).toBe('PC');
    expect(initials('')).toBe('?');
  });

  it('shows the breadcrumb and marks the active sidebar item', () => {
    shell('/setup/employees');
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent).toBe('SetupEmployeesEmployee List');
    const sidebar = document.querySelector('.hj-sidebar');
    expect(sidebar.querySelector('.is-active').textContent).toBe('Employee List');
    expect(screen.getByText('page body')).toBeTruthy();
  });

  it('Setup leaves carry HeavyJob icons; the open group is marked » (A3)', () => {
    shell('/setup/employees');
    const link = screen.getByRole('link', { name: 'Employee List' });
    expect(link.querySelector('svg')).toBeTruthy();
    const allen = screen.queryByRole('link', { name: 'Rate Sets' });
    if (allen) expect(allen.querySelector('svg')).toBeNull();
    expect(document.querySelector('.hj-sidebar .depth-1 > li.has-active > button').textContent).toBe('» Employees');
  });

  it('a Setup detail page links its parent crumb (A4)', () => {
    shell('/setup/jobs/100100');
    const nav = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(nav.textContent).toBe('SetupJobsJob List100100');
    expect(nav.querySelector('a').getAttribute('href')).toBe('/setup/jobs');
    expect(document.querySelector('.hj-sidebar .is-active').textContent).toBe('Job List');
  });

  it('keeps the single Time Cards entry highlighted on an open card (B9)', () => {
    sessionStorage.setItem('hj.cards.scope', 'all');
    shell('/card/abc');
    expect(document.querySelector('.hj-sidebar .is-active').textContent).toBe('Time Cards');
    expect(screen.queryByText('All Cards')).toBeNull();
    expect(screen.queryByText('New Card')).toBeNull();
  });

  it('marks a report route in the Reports tree', () => {
    shell('/reports/production-analysis');
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent).toBe('ReportsProduction Analysis');
    expect(document.querySelector('.hj-sidebar .is-active').textContent).toBe('» Production Analysis');
    expect(document.querySelector('.hj-sidebar .is-active .hj-nav-label').textContent).toBe('Production Analysis');
  });

  it('shows HeavyJob menu labels and the full title in the breadcrumb (A1, A3, A4)', () => {
    shell('/reports/cost-code-summary');
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent).toBe('ReportsCost Code ReportsCost Code Summary');
    const active = document.querySelector('.hj-sidebar .is-active');
    expect(active.textContent).toBe('» Summary');
    // The active report's group opens on load.
    expect(screen.getByRole('button', { name: /Cost Code Reports/ }).getAttribute('aria-expanded')).toBe('true');
  });

  it('opens the avatar menu with name, role and Sign out', () => {
    const onSignOut = vi.fn();
    shell('/', { onSignOut });
    fireEvent.click(screen.getByRole('button', { name: /Account menu/ }));
    const menu = screen.getByRole('menu');
    expect(menu.textContent).toContain('Pat Lee');
    expect(menu.textContent).toContain('Admin');
    fireEvent.click(screen.getByRole('menuitem', { name: /Sign out/ }));
    expect(onSignOut).toHaveBeenCalled();
  });

  it('collapses the sidebar with the « handle and remembers it', () => {
    shell('/');
    fireEvent.click(screen.getByRole('button', { name: 'Collapse menu' }));
    expect(document.querySelector('.hj-sidebar').className).toContain('collapsed');
    expect(localStorage.getItem('hj.sidebar.collapsed')).toBe('1');
    fireEvent.click(screen.getByRole('button', { name: 'Expand menu' }));
    expect(document.querySelector('.hj-sidebar').className).not.toContain('collapsed');
  });

  it('expands and collapses groups with chevrons', () => {
    shell('/');
    const sidebar = document.querySelector('.hj-sidebar');
    const tools = [...sidebar.querySelectorAll('button.hj-nav-item')].find((b) => b.textContent === 'Tools');
    expect(tools.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(tools);
    expect(tools.getAttribute('aria-expanded')).toBe('true');
    expect(sidebar.textContent).toContain('Photos & Docs');
  });

  it('shows only the Safety menu in the Safety module, with a Safety breadcrumb (A1, A10)', () => {
    shell('/safety/meetings');
    const sidebar = document.querySelector('.hj-sidebar');
    const top = [...sidebar.querySelectorAll('.depth-0 > li > .hj-nav-item')].map((n) => n.textContent);
    expect(top).toEqual(['Dashboard', 'Outstanding Items', 'Meetings', 'Inspections', 'Incidents', 'Observations', 'Observations Web Link', 'Schedule', 'Reports', 'Setup', 'Allen Tools']);
    expect(sidebar.textContent).not.toContain('Time Cards');
    expect(sidebar.querySelector('.is-active').textContent).toBe('Meetings');
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent).toBe('SafetyMeetings');
    expect(document.querySelector('.hj-modules a.on').textContent).toBe('Safety');
  });

  it('lists Safety in the Manager menu and phone strip, and switches modules on phones', () => {
    shell('/cards');
    const link = [...document.querySelectorAll('.hj-sidebar .depth-0 > li > a.hj-nav-item')].find((a) => a.textContent === 'Safety');
    expect(link.getAttribute('href')).toBe('/safety/dashboard');
    const strip = screen.getAllByRole('navigation', { name: 'Main' }).find((n) => n.classList.contains('hj-mobilenav'));
    expect([...strip.querySelectorAll('a')].find((a) => a.textContent === 'Safety').getAttribute('href')).toBe('/safety/dashboard');
    const phone = screen.getByRole('navigation', { name: 'Switch module' });
    expect([...phone.querySelectorAll('a')].map((a) => a.textContent)).toEqual(['Manager', 'Safety']);
    expect(phone.querySelector('a.on').textContent).toBe('Manager');
  });

  it('keeps a way back to Manager from Safety on phones and desktop', () => {
    shell('/safety/meetings');
    const phone = screen.getByRole('navigation', { name: 'Switch module' });
    expect(phone.querySelector('a.on').textContent).toBe('Safety');
    expect([...phone.querySelectorAll('a')].find((a) => a.textContent === 'Manager').getAttribute('href')).toBe('/');
    expect([...screen.getByRole('navigation', { name: 'Modules' }).querySelectorAll('a')].map((a) => a.textContent)).toEqual(['Manager', 'Safety']);
  });

  it('hides the side menu on the phone-first quick observation page', () => {
    shell('/safety/observe');
    expect(document.querySelector('.hj-sidebar')).toBeNull();
    expect(document.querySelector('.hj-modules-phone')).toBeNull();
  });
});

