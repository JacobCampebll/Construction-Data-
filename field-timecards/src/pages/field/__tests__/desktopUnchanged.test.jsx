// F1: the desktop Manager and Safety pages keep their frame (side menu, top bar, breadcrumb)
// for office and foreman users, with no Field App frame anywhere.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';

const state = vi.hoisted(() => ({ tables: {}, session: null }));
vi.mock('../../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../../test/fakeDb.js');
  return { db: makeFakeDb(state.tables), must: ({ data, error }) => { if (error) throw error; return data; }, friendly: (e) => String(e?.message || e), rpc: async () => null, configured: true };
});
vi.mock('../../../lib/session.jsx', () => ({ useSession: () => state.session, SessionProvider: ({ children }) => children }));

const kit = await import('./kit.jsx');
const { appSession, renderApp } = await import('./appKit.jsx');
const { default: App } = await import('../../../App.jsx');

const ROUTES = ['/', '/cards', '/digest', '/reports', '/setup', '/safety/dashboard', '/safety/incidents'];
// Office-only pages send a foreman home, as before.
const FOREMAN_LANDS = { '/': '/', '/cards': '/', '/digest': '/', '/reports': '/reports', '/setup': '/', '/safety/dashboard': '/safety/dashboard', '/safety/incidents': '/safety/incidents' };

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  kit.resetTables(state, [kit.card()]);
});

describe('desktop views unchanged (F1)', () => {
  for (const who of ['admin', 'foreman']) {
    for (const path of ROUTES) {
      it(`${who} at ${path}`, async () => {
        state.session = appSession(who === 'admin' ? { ...kit.OFFICE, role: 'admin' } : kit.ME);
        renderApp(App, path);
        await waitFor(() => expect(document.querySelector('.hj-sidebar')).toBeTruthy());
        expect(document.querySelector('.hj-topbar')).toBeTruthy();
        expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toBeTruthy();
        expect(document.querySelector('.fa-app')).toBeNull();
        expect(screen.getByTestId('where').textContent).toBe(who === 'admin' ? path : FOREMAN_LANDS[path]);
        // Manager / Safety module tabs are still the desktop ones.
        expect(screen.getAllByRole('link', { name: 'Manager' }).length).toBeGreaterThan(0);
      });
    }
  }

  it('a foreman without Field App mode still gets My Time Cards at /', async () => {
    state.session = appSession(kit.ME);
    renderApp(App, '/');
    await waitFor(() => expect(document.querySelector('.hj-sidebar')).toBeTruthy());
    expect(screen.queryByText('Work Plan')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Field App' })).toBeNull();
  });
});
