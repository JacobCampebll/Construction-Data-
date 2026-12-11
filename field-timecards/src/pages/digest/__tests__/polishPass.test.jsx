import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('../../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../../test/fakeDb.js');
  return { db: makeFakeDb({ v_jobs: [], employee: [], job_location: [] }), must: ({ data: d }) => d, friendly: String };
});
vi.mock('../../../lib/session.jsx', () => ({ useSession: () => ({ isOffice: true, profile: {} }) }));
vi.mock('../../../lib/files.js', () => ({ callFn: vi.fn(async () => ({ photos: [] })) }));

const { default: DigestEntry } = await import('../DigestEntry.jsx');
const { emptyExtras } = await import('../data.js');
const { CC_DEFAULTS } = await import('../../../lib/digest.js');
const { WeatherStrip, WEATHER_HINT } = await import('../../Digest.jsx');

const group = (card) => ({ key: 'Derrick Vaught', foreman_name: 'Derrick Vaught', foreman_email: 'dv@theallen.com', job_number: '126425', job_name: 'TRIPLE CROWN', cards: [card] });
const card = { id: 'c1', shift: 1, status: 'submitted', foreman_name: 'Derrick Vaught', submitted_by: 'postgres', submitted_at: '2026-12-09T22:18:52Z', job_number: '126425', work_date: '2026-12-09' };
const extras = (actor) => ({
  ...emptyExtras(),
  full: { c1: { diary: 'Working conditions: 6:37 AM, Partially cloudy\n\nSee daily notes for details', updated_at: '2026-12-10T11:38:00Z' } },
  audit: [{ row_id: 'c1', actor, at: '2026-12-10T11:38:00Z', b: null, a: 'x' }],
});
const entry = (actor, c = card) => render(
  <MemoryRouter>
    <DigestEntry group={group(c)} date="2026-12-09" day={{ prod: [], mats: [], subs: [] }} extras={extras(actor)} ccOptions={CC_DEFAULTS} isOffice />
  </MemoryRouter>,
);

describe('Daily Digest never shows a raw database role', () => {
  it.each(['postgres', 'service_role', 'authenticator'])('"Last changed by %s" reads "System"', (role) => {
    const { container } = entry(role, { ...card, submitted_by: role });
    expect(screen.getByText('Last changed by System on 12/10/2026 6:38 AM')).toBeTruthy();
    expect(screen.getByText(/^Submitted by System on /)).toBeTruthy();
    expect(container.textContent).not.toMatch(/postgres|service_role|authenticator/);
  });
});

describe('weather empty state', () => {
  it('a job with no saved coordinates shows the hint instead of gray "?" slots', () => {
    const { container } = render(<WeatherStrip date="2026-12-08" days={{}} noLocation />);
    expect(WEATHER_HINT).toBe('Set job location for weather');
    expect(screen.getByText('Set job location for weather')).toBeTruthy();
    expect(container.querySelector('.dg-weather')).toBeNull();
    expect(container.querySelectorAll('.wx-cloudq')).toHaveLength(0);
  });

  it('a located job (or the all-jobs view) keeps the hourly strip slots', () => {
    const { container } = render(<WeatherStrip date="2026-12-08" days={{}} />);
    expect([...container.querySelectorAll('.dg-w-hour')].map((h) => h.textContent))
      .toEqual(['6 PM', '10 PM', '2 AM', '6 AM', '10 AM', '2 PM', '6 PM', '10 PM', '2 AM', '6 AM']);
    expect(screen.queryByText('Set job location for weather')).toBeNull();
  });
});
