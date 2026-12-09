// Viewpoint source adapter.
//
// This file holds only the mapping from Viewpoint records to field rows. It makes no network
// calls. The connection itself is a *client* passed in later:
//
//   client.fetchRecords(resource, params) -> Promise<object[]>
//
//   resource  one of the Viewpoint tables below (PRDP, PRCC, PREH, EMEM, APVM)
//   params    { company } for PR and EM tables, { vendorGroup } for APVM
//   returns   every record for that company (the full list, not a page), each an object
//             with Viewpoint column names as keys, for example { PRCo: 1, Employee: 1042, ... }
//
// How records are mapped is set in the `viewpoint_sync` setting (Setup → List sync), not here:
// the pay class code format and which PR companies, EM companies and AP vendor groups to read.
// See docs/viewpoint-sync.md.

export class NotConfigured extends Error {
  constructor(msg = 'The Viewpoint connection is not set up yet.') { super(msg); this.name = 'NotConfigured'; }
}

const s = (v) => (v === null || v === undefined ? '' : String(v).trim());
const orNull = (v) => s(v) || null;
const yes = (v) => s(v).toUpperCase() === 'Y';

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
export const PAY_CLASS_FORMATS = {
  'craft-class': 'Craft and class, for example OPR-1',
  class: 'Class only, for example 1',
  craft: 'Craft only, for example OPR',
};

export const DEFAULT_SETTINGS = {
  pay_class_code: 'craft-class',
  pay_class_separator: '-',
  pr_companies: [],
  em_companies: [],
  vendor_groups: [],
};

const idList = (v) => (Array.isArray(v) ? v : s(v).split(/[\s,;]+/)).map(s).filter(Boolean)
  .filter((x, i, a) => a.indexOf(x) === i);

/** Clean up a stored `viewpoint_sync` setting value. Unknown keys are dropped. */
export function normalizeSettings(value = {}) {
  const v = { ...DEFAULT_SETTINGS, ...(value || {}) };
  return {
    pay_class_code: PAY_CLASS_FORMATS[v.pay_class_code] ? v.pay_class_code : DEFAULT_SETTINGS.pay_class_code,
    pay_class_separator: typeof v.pay_class_separator === 'string' ? v.pay_class_separator.slice(0, 3) : '-',
    pr_companies: idList(v.pr_companies),
    em_companies: idList(v.em_companies),
    vendor_groups: idList(v.vendor_groups),
  };
}

/** What is still missing before a sync can run, as plain sentences. Empty when ready. */
export function settingsProblems(settings) {
  const st = normalizeSettings(settings);
  const out = [];
  if (!st.pr_companies.length) out.push('Set at least one PR company.');
  if (!st.em_companies.length) out.push('Set at least one EM company.');
  if (!st.vendor_groups.length) out.push('Set at least one AP vendor group.');
  return out;
}

// Pay classes in Viewpoint are a craft and a class together.
export function payClassCode(craft, cls, settings = DEFAULT_SETTINGS) {
  const st = normalizeSettings(settings);
  if (st.pay_class_code === 'class') return s(cls);
  if (st.pay_class_code === 'craft') return s(craft);
  return [s(craft), s(cls)].filter(Boolean).join(st.pay_class_separator);
}

// Viewpoint table and which company list each field list reads.
export const RESOURCES = {
  department: { resource: 'PRDP', companies: 'pr_companies', param: 'company' },
  pay_class: { resource: 'PRCC', companies: 'pr_companies', param: 'company' },
  employee: { resource: 'PREH', companies: 'pr_companies', param: 'company' },
  equipment: { resource: 'EMEM', companies: 'em_companies', param: 'company' },
  vendor: { resource: 'APVM', companies: 'vendor_groups', param: 'vendorGroup' },
};

// ---------------------------------------------------------------------------
// Mapping
// ---------------------------------------------------------------------------
export function makeMappers(settings = DEFAULT_SETTINGS) {
  const pc = (r) => payClassCode(r.Craft, r.Class, settings);
  return {
    // PRDP: PR departments
    department: (r) => ({
      external_id: `${s(r.PRCo)}:${s(r.PRDept)}`,
      code: s(r.PRDept),
      description: s(r.Description) || s(r.PRDept),
      active: true,
    }),

    // PRCC: PR craft classes
    pay_class: (r) => ({
      external_id: `${s(r.PRCo)}:${s(r.Craft)}:${s(r.Class)}`,
      code: pc(r),
      description: s(r.Description) || pc(r),
      active: true,
    }),

    // PREH: PR employee header
    employee: (r) => ({
      external_id: `${s(r.PRCo)}:${s(r.Employee)}`,
      employee_no: s(r.Employee),
      first_name: s(r.FirstName),
      last_name: s(r.LastName),
      email: orNull(r.Email),
      phone: orNull(r.CellPhone) || orNull(r.Phone),
      active: yes(r.ActiveYN),
      pay_class_code: pc(r) || null,
      department_code: orNull(r.PRDept),
    }),

    // EMEM: EM equipment master. Status A = active, D = down (still active), I = inactive.
    equipment: (r) => ({
      external_id: `${s(r.EMCo)}:${s(r.Equipment)}`,
      equipment_no: s(r.Equipment),
      description: s(r.Description) || s(r.Equipment),
      category: orNull(r.Category),
      active: s(r.Status).toUpperCase() !== 'I',
    }),

    // APVM: AP vendor master
    vendor: (r) => ({
      external_id: `${s(r.VendorGroup)}:${s(r.Vendor)}`,
      vendor_no: s(r.Vendor),
      name: s(r.Name) || s(r.SortName),
      active: yes(r.ActiveYN),
    }),
  };
}

// Mapping with the default settings.
export const mapViewpoint = makeMappers();

// Records the field app does not keep: EM components (Type C) are parts of another unit.
const keep = {
  equipment: (r) => s(r.Type).toUpperCase() !== 'C',
};

/**
 * @param {object} cfg
 * @param {{ fetchRecords: Function }} [cfg.client]  the Viewpoint connection; none yet
 * @param {object} [cfg.settings]  the `viewpoint_sync` setting value
 */
export function createViewpointAdapter({ client, settings } = {}) {
  const st = normalizeSettings(settings);
  const map = makeMappers(st);
  return {
    source: 'viewpoint',
    fullList: true,
    configured: Boolean(client),
    settings: st,
    async fetchList(list) {
      if (!client) throw new NotConfigured();
      const res = RESOURCES[list];
      if (!res) throw new Error(`Unknown list: ${list}`);
      const ids = st[res.companies];
      if (!ids.length) throw new NotConfigured(`No Viewpoint ${res.companies === 'vendor_groups' ? 'vendor group' : 'company'} is set for ${list}. Set it in Setup → List sync.`);
      const out = [];
      // Companies are read in the order given; when two share a key, the first one wins.
      for (const id of ids) {
        const records = await client.fetchRecords(res.resource, { [res.param]: id });
        out.push(...records.filter(keep[list] || (() => true)).map(map[list]));
      }
      return out;
    },
  };
}
