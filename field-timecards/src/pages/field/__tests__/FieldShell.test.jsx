import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor, fireEvent, within } from '@testing-library/react';

const state = vi.hoisted(() => ({ tables: {}, session: null }));
vi.mock('../../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../../test/fakeDb.js');
  return { db: makeFakeDb(state.tables), must: ({ data, error }) => { if (error) throw error; return data; }, friendly: (e) => String(e?.message || e), rpc: async () => null, configured: true };
});
vi.mock('../../../lib/session.jsx', () => ({ useSession: () => state.session, SessionProvider: ({ children }) => children }));

const kit = await import('./kit.jsx');
const { appSession, renderApp } = await import('./appKit.jsx');
const { default: App } = await import('../../../App.jsx');

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  kit.resetTables(state, [kit.card()]);
  kit.pickJob();
});

describe('Field App shell (A1)', () => {
  it('/field renders the Work Plan with no side menu, breadcrumb or desktop top bar', async () => {
    state.session = appSession(kit.OFFICE);
    renderApp(App, '/field');
    expect(await screen.findByText('Work Plan')).toBeTruthy();
    expect(document.querySelector('nav[aria-label="Main"]')).toBeNull();
    expect(document.querySelector('.hj-sidebar')).toBeNull();
    expect(document.querySelector('.hj-topbar')).toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Breadcrumb' })).toBeNull();
    expect(document.querySelector('.hj-app.hj-field .fa-app')).toBeTruthy();
  });

  it('desktop routes keep the side menu', async () => {
    state.session = appSession({ ...kit.OFFICE, role: 'admin' });
    for (const path of ['/cards', '/safety/dashboard', '/reports', '/setup']) {
      const { unmount } = renderApp(App, path);
      await waitFor(() => expect(document.querySelector('.hj-sidebar')).toBeTruthy());
      expect(document.querySelector('.fa-app')).toBeNull();
      unmount();
    }
  });
});

describe('Entry points and Field App mode (A2)', () => {
  it('a foreman with Field App mode on lands on the Work Plan', async () => {
    localStorage.setItem('taccon.field.mode', 'field');
    state.session = appSession(kit.ME);
    renderApp(App, '/');
    expect(await screen.findByText('Work Plan')).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toBe('/field');
  });

  it('office with the same key still lands on the Dashboard', async () => {
    localStorage.setItem('taccon.field.mode', 'field');
    state.session = appSession(kit.OFFICE);
    renderApp(App, '/');
    await waitFor(() => expect(document.querySelector('.hj-sidebar')).toBeTruthy());
    expect(screen.getByTestId('where').textContent).toBe('/');
    expect(screen.queryByText('Work Plan')).toBeNull();
  });

  it('the header has a Field App link and the account menu a Field App (iPad view) item', async () => {
    state.session = appSession(kit.OFFICE);
    renderApp(App, '/');
    await waitFor(() => expect(document.querySelector('.hj-topbar')).toBeTruthy());
    const link = within(document.querySelector('.hj-topbar')).getByRole('link', { name: 'Field App' });
    expect(link.getAttribute('href')).toBe('/field');
    fireEvent.click(screen.getByRole('button', { name: /Account menu/ }));
    expect(within(screen.getByRole('menu')).getByRole('menuitem', { name: /Field App \(iPad view\)/ }).getAttribute('href')).toBe('/field');
  });

  it('after a Field tile opened a desktop page, the header says Back to Field App', async () => {
    sessionStorage.setItem('taccon.field.from', '1');
    state.session = appSession(kit.ME);
    renderApp(App, '/requests/trucks');
    const back = await screen.findByRole('link', { name: 'Back to Field App' });
    fireEvent.click(back);
    expect(await screen.findByText('Work Plan')).toBeTruthy();
    expect(sessionStorage.getItem('taccon.field.from')).toBeNull();
  });

  it('a foreman on a touch tablet who has not chosen gets the one-time offer', async () => {
    const orig = window.matchMedia;
    window.matchMedia = (q) => ({ matches: q === '(pointer: coarse)', addListener() {}, removeListener() {} });
    try {
      state.session = appSession(kit.ME);
      renderApp(App, '/');
      const offer = await screen.findByRole('region', { name: 'Field App' });
      expect(offer.textContent).toContain('Use the Field App on this iPad?');
      fireEvent.click(within(offer).getByRole('button', { name: 'Keep this view' }));
      expect(localStorage.getItem('taccon.field.mode')).toBe('desktop');
      expect(screen.queryByRole('region', { name: 'Field App' })).toBeNull();
    } finally { window.matchMedia = orig; }
  });
});
