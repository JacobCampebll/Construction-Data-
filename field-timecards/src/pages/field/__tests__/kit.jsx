// Shared fixtures for the Field App tests. Each test file mocks supabase.js and session.jsx
// with the hoisted `state` it gets from makeState(), then renders through renderField().
import { render } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { today, addDays } from '../../../lib/dates.js';

export const JOB = { job_number: '100800', job_name: 'Allenco Trucking' };
export const ME = { email: 'jason@allen.test', display_name: 'Jason Ward', role: 'foreman', employee_id: null };
export const OFFICE = { email: 'office@allen.test', display_name: 'Pat Office', role: 'office', employee_id: null };

export function session(profile = ME, extra = {}) {
  const isOffice = profile.role === 'office' || profile.role === 'admin';
  return { profile, isOffice, isAdmin: profile.role === 'admin', settings: {}, weekStart: 1, reload() {}, ...extra };
}

// A card for the picked job and today, owned by Jason.
export function card(extra = {}) {
  return { id: 'c1', job_number: JOB.job_number, job_name: JOB.job_name, work_date: today(), shift: 1, status: 'draft', diary: null, foreman_email: ME.email, foreman_name: ME.display_name, ...extra };
}

// time_card as a small store: inserts add a card, everything else reads the list.
export function cardTable(store) {
  return (ops) => {
    const ins = ops.find((o) => o[0] === 'insert');
    if (ins) {
      const row = { id: `new${store.length + 1}`, status: 'draft', diary: null, ...ins[1] };
      store.push(row);
      return [row];
    }
    if (store.fail && ops.some((o) => o[0] === 'update')) throw store.fail;
    const id = ops.find((o) => o[0] === 'eq' && o[1] === 'id');
    return id ? store.filter((c) => c.id === id[2]) : store;
  };
}

export function baseTables(store) {
  return {
    time_card: cardTable(store),
    card_cost_code: [], card_employee: [], card_equipment: [], card_hours: [], card_material: [], card_signoff: [], card_sub: [],
    employee: [], pay_class: [], equipment: [], cost_code: [], hour_code: [], material: [], vendor: [], signoff_question: [], change_order: [],
    audit_log: [], v_hours_detail: [], v_crew_schedule_jobs: [], job_note: [], app_user_capability: [], job_location: [],
    v_material_detail: [], v_sub_detail: [], v_jobs: [JOB, { job_number: '226436', job_name: 'US 60 Resurfacing' }], app_user: [], setting: [],
  };
}

export function resetTables(state, store = []) {
  for (const k of Object.keys(state.tables)) delete state.tables[k];
  Object.assign(state.tables, baseTables(store));
  state.store = store;
  return store;
}

export function Where() {
  const loc = useLocation();
  return <output data-testid="where">{loc.pathname}</output>;
}

export async function renderField(path, FieldApp) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/field/*" element={<FieldApp />} />
        <Route path="*" element={<p>desktop page</p>} />
      </Routes>
      <Where />
    </MemoryRouter>,
  );
}

export const pickJob = (j = JOB) => localStorage.setItem('taccon.field.job', JSON.stringify(j));
export { today, addDays };
