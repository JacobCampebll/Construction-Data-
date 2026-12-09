// The lists a sync can fill, in the order they must run (lookups first).
//
// key      natural key, unique in the table (also used by the CSV import)
// owned    columns the source system owns. A sync overwrites these and nothing else, so
//          app-only columns (for example employee.is_foreman) are never touched.
// refs     lookups resolved by code after the earlier lists are synced:
//          the mapped row carries `<from>` (a code); the sync writes `<column>` (an id).

export const LISTS = {
  department: {
    table: 'department',
    key: 'code',
    owned: ['code', 'description', 'active'],
    refs: [],
  },
  pay_class: {
    table: 'pay_class',
    key: 'code',
    owned: ['code', 'description', 'active'],
    refs: [],
  },
  employee: {
    table: 'employee',
    key: 'employee_no',
    owned: ['employee_no', 'first_name', 'last_name', 'email', 'phone', 'active', 'pay_class_id', 'department_id'],
    refs: [
      { column: 'pay_class_id', from: 'pay_class_code', list: 'pay_class' },
      { column: 'department_id', from: 'department_code', list: 'department' },
    ],
  },
  equipment: {
    table: 'equipment',
    key: 'equipment_no',
    owned: ['equipment_no', 'description', 'category', 'active'],
    refs: [],
  },
  vendor: {
    table: 'vendor',
    key: 'vendor_no',
    owned: ['vendor_no', 'name', 'active'],
    refs: [],
  },
};

export const LIST_ORDER = ['department', 'pay_class', 'employee', 'equipment', 'vendor'];
