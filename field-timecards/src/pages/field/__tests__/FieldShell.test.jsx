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
    renderApp(App, '/field?view=field');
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

// iPadOS Safari: a Mac user agent with touch points.
const IPAD_OS_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15';
function asIpad() {
  const ua = vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(IPAD_OS_UA);
  Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 5, configurable: true });
  return () => { ua.mockRestore(); delete window.navigator.maxTouchPoints; };
}

describe('Strict device routing (A2)', () => {
  it('iPadOS Safari: a foreman at / lands on the Work Plan', async () => {
    const undo = asIpad();
    try {
      state.session = appSession(kit.ME);
      renderApp(App, '/');
      expect(await screen.findByText('Work Plan')).toBeTruthy();
      expect(screen.getByTestId('where').textContent).toBe('/field');
    } finally { undo(); }
  });

  it('field device: / and every Manager or Safety route redirect to /field, office included', async () => {
    sessionStorage.setItem('taccon.view', 'field');
    state.session = appSession({ ...kit.OFFICE, role: 'admin' });
    for (const path of ['/', '/cards', '/digest', '/reports', '/setup', '/safety/dashboard', '/safety/incidents', '/requests/trucks', '/field-links']) {
      const { unmount } = renderApp(App, path);
      expect(await screen.findByText('Work Plan'), path).toBeTruthy();
      expect(screen.getByTestId('where').textContent, path).toBe('/field');
      expect(document.querySelector('.hj-topbar'), path).toBeNull();
      expect(document.querySelector('.hj-sidebar'), path).toBeNull();
      unmount();
    }
  });

  it('field device: the QR observation link opens the Field App Observations for that job', async () => {
    sessionStorage.setItem('taccon.view', 'field');
    state.session = appSession(kit.ME);
    renderApp(App, '/safety/observe?job=100800');
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/field/observations'));
  });

  it('desktop: /field and /field/* redirect to the Desktop Manager', async () => {
    state.session = appSession(kit.OFFICE);
    for (const path of ['/field', '/field/diary', '/field/time-card', '/field/safety-anything']) {
      const { unmount } = renderApp(App, path);
      await waitFor(() => expect(document.querySelector('.hj-sidebar'), path).toBeTruthy());
      expect(screen.getByTestId('where').textContent, path).toBe('/');
      expect(document.querySelector('.fa-app'), path).toBeNull();
      unmount();
    }
  });

  it('?view=desktop on an iPad keeps the Desktop Manager for the tab; ?view=auto goes back to the device', async () => {
    const undo = asIpad();
    try {
      state.session = appSession(kit.OFFICE);
      let r = renderApp(App, '/field?view=desktop');
      await waitFor(() => expect(document.querySelector('.hj-sidebar')).toBeTruthy());
      expect(screen.getByTestId('where').textContent).toBe('/');
      expect(sessionStorage.getItem('taccon.view')).toBe('desktop');
      r.unmount();
      r = renderApp(App, '/cards');
      await waitFor(() => expect(document.querySelector('.hj-sidebar')).toBeTruthy());
      expect(screen.getByTestId('where').textContent).toBe('/cards');
      r.unmount();
      renderApp(App, '/cards?view=auto');
      expect(await screen.findByText('Work Plan')).toBeTruthy();
      expect(sessionStorage.getItem('taccon.view')).toBeNull();
    } finally { undo(); }
  });

  it('the Desktop Manager header, account menu and side menu have no Field App switcher', async () => {
    sessionStorage.setItem('taccon.field.from', '1');
    state.session = appSession({ ...kit.OFFICE, role: 'admin' });
    renderApp(App, '/');
    await waitFor(() => expect(document.querySelector('.hj-topbar')).toBeTruthy());
    const top = document.querySelector('.hj-topbar');
    expect(within(top).queryByRole('link', { name: /Field App/ })).toBeNull();
    expect(top.querySelector('.hj-field-link, .hj-field-chip')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Account menu/ }));
    expect(within(screen.getByRole('menu')).queryByRole('menuitem', { name: /Field App|iPad/ })).toBeNull();
    for (const a of document.querySelectorAll('a[href]')) expect(a.getAttribute('href')).not.toMatch(/^\/field(\/|$)/);
  });

  it('a foreman on the desktop gets My Time Cards at / with no Field App offer', async () => {
    state.session = appSession(kit.ME);
    renderApp(App, '/');
    await waitFor(() => expect(document.querySelector('.hj-sidebar')).toBeTruthy());
    expect(screen.getByTestId('where').textContent).toBe('/');
    expect(screen.queryByText('Work Plan')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Field App' })).toBeNull();
  });
});
