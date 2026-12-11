// Render the whole App at a path for a given user (session and database mocked by the caller).
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Where } from './kit.jsx';

export function appSession(profile) {
  const isOffice = profile.role === 'office' || profile.role === 'admin';
  return { session: { user: { email: profile.email } }, profile, error: '', isOffice, isAdmin: profile.role === 'admin', settings: {}, weekStart: 1, reload() {}, signOut() {} };
}

export function renderApp(App, path) {
  return render(<MemoryRouter initialEntries={[path]}><App /><Where /></MemoryRouter>);
}
