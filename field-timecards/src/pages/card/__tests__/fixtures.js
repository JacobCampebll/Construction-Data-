// Shared card fixture and a fake query builder for component tests.
export const employees = [
  { id: 'E1', employee_no: '1001', first_name: 'Tom', last_name: 'Reed', pay_class_id: 'pc1' },
  { id: 'E2', employee_no: '1002', first_name: 'Ana', last_name: 'Lopez', pay_class_id: 'pc2' },
];
export const card = {
  id: 'C1', job_number: '226436', job_name: 'US 60 Resurfacing', work_date: '2026-12-05', shift: 1,
  foreman_email: 'reed@x.com', foreman_name: 'Tom Reed', status: 'approved',
  submitted_at: '2026-12-05T22:10:00Z', submitted_by: 'reed@x.com', approved_at: '2026-12-06T14:00:00Z', approved_by: 'office@x.com',
  created_at: '2026-12-05T11:00:00Z', updated_at: '2026-12-06T14:00:00Z',
};
export function makeFull(over = {}) {
  return {
    card: { ...card, ...(over.card || {}) },
    cols: [
      { id: 'K1', code: '572100.01.10', description: 'Asphalt surface', unit: 'ton', quantity: 372.13, internal_note: 'joints' },
      { id: 'K2', code: '572200.02.00', description: 'Tack coat', unit: 'gal', quantity: null },
      { id: 'K3', code: 'WX', description: 'Weather', hour_code_id: 'h1' },
    ],
    emps: [
      { id: 'CE1', employee_id: 'E1', pay_class_id: 'pc1', employee: employees[0] },
      { id: 'CE2', employee_id: 'E2', pay_class_id: 'pc2', employee: employees[1] },
    ],
    eqs: [
      { id: 'CQ1', equipment_id: 'Q1', operator_employee_id: 'E2', equipment: { id: 'Q1', equipment_no: 'EX-210', description: 'Excavator' }, operator: employees[1] },
      { id: 'CQ2', equipment_id: 'Q2', operator_employee_id: null, equipment: { id: 'Q2', equipment_no: 'RL-3', description: 'Roller' }, operator: null },
    ],
    hours: [
      { id: 'H1', card_cost_code_id: 'K1', card_employee_id: 'CE1', hours: 8 },
      { id: 'H2', card_cost_code_id: 'K2', card_employee_id: 'CE1', hours: 2 },
      { id: 'H3', card_cost_code_id: 'K1', card_equipment_id: 'CQ1', hours: 7 },
    ],
    mats: [{ id: 'M1', card_cost_code_id: 'K2', item: 'Tack' }],
    subs: [],
    signs: [],
    ...over.rest,
  };
}
export const refs = {
  employees, payClasses: [{ id: 'pc1', code: 'OP1', description: 'Operator' }, { id: 'pc2', code: 'LAB', description: 'Laborer' }],
  equipment: [], costCodes: [], hourCodes: [], materials: [], vendors: [], questions: [], changeOrders: [],
};

export function fakeDb(tables = {}) {
  class Q {
    constructor(t) { this.rows = tables[t] || []; this.one = false; }
    select() { return this; } order() { return this; } limit() { return this; } gte() { return this; } lte() { return this; }
    neq() { return this; } or() { return this; } in() { return this; } eq() { return this; } ilike() { return this; } not() { return this; } lt() { return this; }
    update() { return this; } insert() { return this; } delete() { return this; }
    maybeSingle() { this.one = true; return this; } single() { this.one = true; return this; }
    then(res, rej) { return Promise.resolve({ data: this.one ? this.rows[0] || null : this.rows, error: null }).then(res, rej); }
  }
  return { from: (t) => new Q(t), rpc: async () => ({ data: null, error: null }), auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } };
}
