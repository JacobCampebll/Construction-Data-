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
// Until a client is set up, createViewpointAdapter() without one returns an adapter whose
// fetchList throws NotConfigured. See docs/viewpoint-sync.md for the field map and the access
// the connection needs.

export class NotConfigured extends Error {
  constructor(msg = 'The Viewpoint connection is not set up yet.') { super(msg); this.name = 'NotConfigured'; }
}

const s = (v) => (v === null || v === undefined ? '' : String(v).trim());
const orNull = (v) => s(v) || null;
const yes = (v) => s(v).toUpperCase() === 'Y';

// Pay classes in Viewpoint are a craft and a class together.
export const payClassCode = (craft, cls) => [s(craft), s(cls)].filter(Boolean).join('-');

// Viewpoint table and lookup params for each field list.
export const RESOURCES = {
  department: { resource: 'PRDP', params: 'pr' },
  pay_class: { resource: 'PRCC', params: 'pr' },
  employee: { resource: 'PREH', params: 'pr' },
  equipment: { resource: 'EMEM', params: 'em' },
  vendor: { resource: 'APVM', params: 'ap' },
};

export const mapViewpoint = {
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
    code: payClassCode(r.Craft, r.Class),
    description: s(r.Description) || payClassCode(r.Craft, r.Class),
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
    pay_class_code: payClassCode(r.Craft, r.Class) || null,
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

// Records the field app does not keep: EM components (Type C) are parts of another unit.
const keep = {
  equipment: (r) => s(r.Type).toUpperCase() !== 'C',
};

/**
 * @param {object} cfg
 * @param {{ fetchRecords: Function }} [cfg.client]  the Viewpoint connection; none yet
 * @param {string|number} cfg.prCompany    PR company number (PRCo)
 * @param {string|number} cfg.emCompany    EM company number (EMCo)
 * @param {string|number} cfg.vendorGroup  AP vendor group
 */
export function createViewpointAdapter({ client, prCompany, emCompany, vendorGroup } = {}) {
  const params = { pr: { company: prCompany }, em: { company: emCompany }, ap: { vendorGroup } };
  return {
    source: 'viewpoint',
    fullList: true,
    configured: Boolean(client),
    async fetchList(list) {
      if (!client) throw new NotConfigured();
      const res = RESOURCES[list];
      if (!res) throw new Error(`Unknown list: ${list}`);
      const p = params[res.params];
      if (Object.values(p).some((v) => v === undefined || v === null || v === '')) {
        throw new NotConfigured(`Viewpoint ${res.params === 'ap' ? 'vendor group' : 'company number'} for ${list} is not set.`);
      }
      const records = await client.fetchRecords(res.resource, p);
      return records.filter(keep[list] || (() => true)).map(mapViewpoint[list]);
    },
  };
}

// Reads the non-secret settings from the environment. Secrets for the connection belong
// to the client and are read there, from the server environment only.
export function viewpointSettingsFromEnv(env = process.env) {
  return {
    prCompany: env.VIEWPOINT_PR_COMPANY,
    emCompany: env.VIEWPOINT_EM_COMPANY || env.VIEWPOINT_PR_COMPANY,
    vendorGroup: env.VIEWPOINT_VENDOR_GROUP,
  };
}
