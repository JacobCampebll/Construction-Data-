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

beforeEach(() => localStorage.clear());

describe('AppShell', () => {
  it('derives initials', () => {
    expect(initials('Pat Lee')).toBe('PL');
    expect(initials('pat@example.com')).toBe('PC');
    expect(initials('')).toBe('?');
  });

  it('shows the breadcrumb and marks the active sidebar item', () => {
    shell('/admin?tab=employee');
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent).toBe('SetupEmployees');
    const sidebar = document.querySelector('.hj-sidebar');
    expect(sidebar.querySelector('.is-active').textContent).toBe('Employees');
    expect(screen.getByText('page body')).toBeTruthy();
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
});
