import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';

const state = vi.hoisted(() => ({ tables: {}, session: null, photos: [], photoCall: null }));
vi.mock('../../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../../test/fakeDb.js');
  return { db: makeFakeDb(state.tables), must: ({ data, error }) => { if (error) throw error; return data; }, friendly: (e) => String(e?.message || e), rpc: async () => null, configured: true };
});
vi.mock('../../../lib/session.jsx', () => ({ useSession: () => state.session, SessionProvider: ({ children }) => children }));
vi.mock('../../card/DiaryTab.jsx', () => ({
  photoCall: (...a) => state.photoCall(...a),
  shrinkImage: async () => 'AAAA',
  default: () => null,
}));

const kit = await import('./kit.jsx');
const { default: FieldApp } = await import('../FieldApp.jsx');
const queue = await import('../../../lib/fieldQueue.js');

const open = async () => { await kit.renderField('/field/photos', FieldApp); await screen.findByRole('heading', { name: 'Photos' }); };

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); queue.clear();
  kit.resetTables(state, [kit.card()]);
  state.session = kit.session(kit.ME);
  state.photos = [];
  state.photoCall = vi.fn(async (method) => (method === 'GET' ? { photos: state.photos } : { photo: { id: 'p9' } }));
  kit.pickJob();
});

describe('Field Photos (B9, B12)', () => {
  it('empty state, header actions and the + button with the camera', async () => {
    await open();
    expect(await screen.findByText('No Photos')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Photo options' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Filter photos' })).toBeTruthy();
    const input = screen.getByTestId('photo-input');
    expect(input.getAttribute('capture')).toBe('environment');
    expect(input.getAttribute('accept')).toBe('image/*');
    expect(input.multiple).toBe(true);
    expect(state.photoCall).toHaveBeenCalledWith('GET', `?job_number=100800&from=${kit.today()}&to=${kit.today()}`);
  });

  it('uploads to the day\'s card through the photo service', async () => {
    await open();
    await screen.findByText('No Photos');
    const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    fireEvent.change(screen.getByTestId('photo-input'), { target: { files: [file] } });
    await waitFor(() => expect(state.photoCall).toHaveBeenCalledWith('POST', '', { card_id: 'c1', data: 'AAAA', content_type: 'image/jpeg', caption: null }));
  });

  it('the date filter is a segmented control', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Filter photos' }));
    const tabs = within(screen.getByRole('tablist', { name: 'Date' })).getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['Today', 'This Week', 'Last 30 Days']);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    fireEvent.click(tabs[2]);
    await waitFor(() => expect(state.photoCall).toHaveBeenCalledWith('GET', `?job_number=100800&from=${kit.addDays(kit.today(), -29)}&to=${kit.today()}`));
    expect(screen.queryByRole('tablist', { name: 'Foreman' })).toBeNull();
  });

  it('only my photos for a foreman; the viewer opens on tap and closes on Escape or ✕', async () => {
    state.photos = [
      { id: 'p1', url: 'https://x/1.jpg', caption: 'Mat', uploaded_by: kit.ME.email, created_at: '2026-12-10T15:00:00Z' },
      { id: 'p2', url: 'https://x/2.jpg', caption: 'Someone else', uploaded_by: 'other@allen.test', foreman_name: 'Other', created_at: '2026-12-10T15:00:00Z' },
    ];
    await open();
    const thumb = await screen.findByRole('button', { name: 'Mat' });
    expect(screen.queryByRole('button', { name: 'Someone else' })).toBeNull();
    fireEvent.click(thumb);
    const viewer = screen.getByRole('dialog', { name: 'Photo' });
    expect(within(viewer).getByRole('button', { name: /Delete/ })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Photo' })).toBeNull();
    fireEvent.click(thumb);
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Photo' })).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog', { name: 'Photo' })).toBeNull();
  });

  it('office can show every foreman\'s photos', async () => {
    state.session = kit.session(kit.OFFICE);
    state.photos = [{ id: 'p2', url: 'https://x/2.jpg', caption: 'Crew photo', uploaded_by: 'other@allen.test', created_at: '2026-12-10T15:00:00Z' }];
    await open();
    await screen.findByText('No Photos');
    fireEvent.click(screen.getByRole('button', { name: 'Filter photos' }));
    fireEvent.click(within(screen.getByRole('tablist', { name: 'Foreman' })).getByRole('tab', { name: 'All on job' }));
    expect(await screen.findByRole('button', { name: 'Crew photo' })).toBeTruthy();
  });
});
