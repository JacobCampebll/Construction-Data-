// E2: Field App Project Controls items are safety_form rows; the desktop Inspections list leaves them out.
import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const fields = [{ key: 'exits', label: 'Exits marked', type: 'yesno', required: true }];
const data = {
  app_user_capability: [], app_user: [], employee: [], equipment: [], v_jobs: [], pre_trip_inspection: [],
  safety_form_template: [
    { id: 't1', kind: 'safety', name: 'Shop Inspection', version: 1, active: true, fields },
    { id: 'tpc', kind: 'other', name: 'Project Controls · Issue', version: 1, active: true, fields: [{ key: 'title', label: 'Title', type: 'text' }] },
  ],
  safety_form: [
    { id: 'sf1', template_id: 't1', kind: 'safety', job_number: '226436', work_date: '2026-12-08', status: 'submitted', submitted_by: 'sam@x.com', submitted_at: '2026-12-08T15:00:00Z', created_at: '2026-12-08T15:00:00Z', answers: { exits: 'yes' } },
    { id: 'pc1', template_id: 'tpc', kind: 'other', job_number: '226436', work_date: '2026-12-08', status: 'submitted', submitted_by: 'sam@x.com', submitted_at: '2026-12-08T16:00:00Z', created_at: '2026-12-08T16:00:00Z', answers: { _pc: 'issue', title: 'Culvert washed out' } },
  ],
};
vi.mock('../../lib/supabase.js', async () => {
  const { makeFakeDb } = await import('../../test/fakeDb.js');
  return { db: makeFakeDb(data), must: ({ data: d, error }) => { if (error) throw error; return d; }, friendly: (e) => String(e?.message || e), configured: true };
});
vi.mock('../../lib/session.jsx', () => ({ useSession: () => ({ isOffice: true, isAdmin: false, profile: { email: 'me@x.com', display_name: 'Me' } }) }));
vi.mock('../../lib/dates.js', async (orig) => ({ ...(await orig()), today: () => '2026-12-10' }));

const { default: Safety } = await import('../Safety.jsx');

describe('desktop Inspections and Project Controls items (E2)', () => {
  it('lists the inspection but not the Project Controls issue', async () => {
    render(<MemoryRouter initialEntries={['/safety/inspections']}><Routes><Route path="/safety/*" element={<Safety />} /></Routes></MemoryRouter>);
    await waitFor(() => expect(screen.getAllByText('Shop Inspection').length).toBeGreaterThan(0));
    expect(screen.queryByText(/Project Controls/)).toBeNull();
    expect(screen.queryByText(/Culvert washed out/)).toBeNull();
  });
});
