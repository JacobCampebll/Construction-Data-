// Setup → Integrations: every outside system Grant's whiteboard names, what it would feed,
// whether it is connected, and exactly what access it needs. None of these is connected:
// no credentials are in the app, and no data is shown that did not come from a real source.
//
// status
//   not_connected  nothing yet; CSV import is the stop-gap where a target exists
//   csv            data can come in by CSV today (target table exists)
//   in_database    the data already lands in Allen's Supabase project (read-only view possible)
//   needs_answer   blocked on a question for Grant / IT before anything can be built
//
// importTo: an existing Setup page the CSV can be loaded through (slug), or null.
// storeIn: the field table that will hold it (in the database since 2026-12-10; no import screen yet).

export const INTEGRATIONS = [
  {
    key: 'vista_jcjm', name: 'Viewpoint Vista: Job master (JCJM)', group: 'Viewpoint / Vista', status: 'not_connected',
    feeds: 'Job list, job status, PM, contract and job setup (Job Setup Info hub).',
    endpoint: 'Vista table JCJM (job master) and JCJP (job phases), read through the same Viewpoint client as the list sync (sync/connection.js). Viewpoint hosted API or an on-premises endpoint, to be confirmed by IT.',
    credentials: 'Read-only Viewpoint service account limited to JC tables; JC company number(s) (JCCo); server address. Stored as Netlify environment variables, never in the app.',
    csv: { required: ['JCCo', 'Job', 'Description'], optional: ['Contract', 'ProjectMgr', 'JobStatus', 'Address', 'City', 'State'] },
    importTo: null, storeIn: null,
  },
  {
    key: 'vista_jc_contract', name: 'Viewpoint Vista: JC contract (JCCM / JCCI)', group: 'Viewpoint / Vista', status: 'not_connected',
    feeds: 'Contract and contract items per job: owner, contract amount, bid items.',
    endpoint: 'Vista tables JCCM (contract master) and JCCI (contract items).',
    credentials: 'Same read-only Viewpoint service account, plus read on JCCM and JCCI.',
    csv: { required: ['JCCo', 'Contract', 'Description'], optional: ['Customer', 'OrigContractAmt', 'Item', 'ItemDescription', 'UM', 'Units', 'UnitPrice'] },
    importTo: null, storeIn: null,
  },
  {
    key: 'vista_jc_phases', name: 'Viewpoint Vista: Job cost phases and estimates (JCJP / JCCH)', group: 'Viewpoint / Vista', status: 'csv',
    feeds: 'Cost codes with budget quantity and hours per job (Quantities, budget vs actual).',
    endpoint: 'Vista tables JCJP (job phases) and JCCH (cost header: estimated units, hours, UM).',
    credentials: 'Same read-only Viewpoint service account, plus read on JCJP and JCCH.',
    csv: { required: ['job_number', 'code', 'description'], optional: ['unit', 'budget_qty', 'budget_hours', 'accounting_code'] },
    importTo: 'cost-codes', storeIn: null,
  },
  {
    key: 'vista_pr_craft', name: 'Viewpoint Vista: PR craft class (PRCC) and rates', group: 'Viewpoint / Vista', status: 'csv',
    feeds: 'Pay classes and pay class rates (Payclasses / Rates).',
    endpoint: 'Vista PRCC (craft classes; already mapped in sync/viewpoint.js) and the craft class pay rate table (PRCP; confirm with the Vista admin).',
    credentials: 'The list sync service account (see docs/viewpoint-sync.md), plus read on the craft rate table. PR company number(s).',
    csv: { required: ['code', 'description'], optional: ['accounting_code', 'external_id'] },
    importTo: 'pay-classes', storeIn: 'rate_set / rate_set_rate (per-job scales)',
  },
  {
    key: 'vista_hr_skills', name: 'Viewpoint Vista: HR skills and certs', group: 'Viewpoint / Vista', status: 'not_connected',
    feeds: 'Employee certs and skills (Safety → Certs/skills).',
    endpoint: 'Vista HR resource master (HRRM) and the HR skills / certification tables (table names to confirm with the Vista admin).',
    credentials: 'Read-only Viewpoint service account with HR read access; HR company number (HRCo). HR data is sensitive: limit to cert / skill columns.',
    csv: { required: ['employee_no', 'name'], optional: ['kind', 'number', 'level', 'issuer', 'issued_on', 'expires_on'] },
    importTo: null, storeIn: 'employee_cert',
  },
  {
    key: 'vista_push', name: 'Viewpoint Vista: payroll / cost push', group: 'Viewpoint / Vista', status: 'not_connected',
    feeds: 'Approved and accounting-reviewed cards go to Vista as a PR timecard batch instead of a downloaded file.',
    endpoint: 'Vista PR timecard batch (PRTB) through the Vista API, or the Vista timecard import if no API write is allowed. Today Payroll and Cost Export download files.',
    credentials: 'A separate Viewpoint service account with write on PR timecard batches only; PRCo, PR group and pay period rules. The PM / Super and accounting approval columns are in the database; their screens come first.',
    csv: null, importTo: null, storeIn: 'time_card approval columns',
  },
  {
    key: 'dynamics', name: 'Microsoft Dynamics 365: Opportunities', group: 'Microsoft', status: 'not_connected',
    feeds: 'Owner info and bid opportunity details for job setup.',
    endpoint: 'Dataverse Web API: GET https://<org>.crm.dynamics.com/api/data/v9.2/opportunities (and accounts / contacts for owner info).',
    credentials: 'Entra app registration (tenant id, client id, client secret or certificate) added as a Dataverse application user with a read-only role on opportunities, accounts and contacts. The Dynamics org URL.',
    csv: { required: ['opportunity', 'job_number'], optional: ['owner', 'owner_contact', 'owner_phone', 'estimator', 'bid_date'] },
    importTo: null, storeIn: null,
  },
  {
    key: 'buildwitt', name: 'BuildWitt', group: 'Vendors', status: 'needs_answer',
    feeds: 'Training records, or a link into BuildWitt (Grant to say which).',
    endpoint: 'BuildWitt partner / API access if offered (ask the BuildWitt account rep). Until then, a link under Tools → Field Links.',
    credentials: 'API key or SSO details from BuildWitt, if an API exists.',
    csv: { required: ['employee_no', 'course'], optional: ['completed_on', 'expires_on'] },
    importTo: null, storeIn: 'employee_cert (kind = training)',
  },
  {
    key: 'minds', name: 'Minds plant data', group: 'Vendors', status: 'needs_answer',
    feeds: 'Plant data (unconfirmed whether it overlaps ILS or the QC plant feeds).',
    endpoint: 'Unknown. Ask Grant what Minds is and where its data lives before anything is built.',
    credentials: 'Unknown.',
    csv: null, importTo: null, storeIn: null,
  },
  {
    key: 'telematics', name: 'Equipment telematics (vendors)', group: 'Vendors', status: 'not_connected',
    feeds: 'Machine hours, location and fault codes per unit.',
    endpoint: 'Each maker\'s fleet API, most following ISO 15143-3 (AEMP 2.0): for example Cat VisionLink, John Deere JDLink, Komatsu Komtrax. One connection per maker.',
    credentials: 'Per maker: an API client id and secret (OAuth client credentials) issued to Allen\'s fleet account, plus the serial-number-to-unit mapping.',
    csv: { required: ['equipment_no', 'reading_date', 'hours'], optional: ['latitude', 'longitude', 'fault_code'] },
    importTo: null, storeIn: null,
  },
  {
    key: 'motive', name: 'Motive (live feed)', group: 'Vendors', status: 'in_database',
    feeds: 'Truck and vehicle location, hours and inspections.',
    endpoint: 'Allen\'s database already has a fleet list with Motive vehicle ids (public.tw_vehicles, readable). A live feed needs the Motive API: GET https://api.gomotive.com/v1/vehicle_locations and /v1/vehicles (confirm against Motive\'s developer docs), called from a server function.',
    credentials: 'A Motive API key (X-Api-Key header) or Motive OAuth app, from a Motive fleet admin. Stored as a Netlify environment variable.',
    csv: null, importTo: null, storeIn: null,
  },
];

export const STATUS_TEXT = {
  not_connected: 'Not connected',
  csv: 'CSV import available',
  in_database: 'Partly in Allen\'s database',
  needs_answer: 'Needs an answer first',
};

const normHead = (h) => String(h || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

/*
 * Check a parsed CSV (Papa.parse with header: true) against an integration's template.
 * Returns { ok, rows, missing, extra, blankRequired } without storing anything.
 */
export function checkCsv(spec, headers = [], rows = []) {
  if (!spec) return { ok: false, rows: 0, missing: [], extra: [], blankRequired: 0, error: 'This system has no CSV template.' };
  const have = new Map(headers.map((h) => [normHead(h), h]));
  const missing = spec.required.filter((r) => !have.has(normHead(r)));
  const known = new Set([...spec.required, ...spec.optional].map(normHead));
  const extra = headers.filter((h) => h && !known.has(normHead(h)));
  let blankRequired = 0;
  if (!missing.length) {
    for (const r of rows) {
      if (spec.required.some((k) => !String(r[have.get(normHead(k))] ?? '').trim())) blankRequired += 1;
    }
  }
  return { ok: missing.length === 0 && rows.length > 0, rows: rows.length, missing, extra, blankRequired };
}

// Header line for a downloadable blank template.
export const templateCsv = (spec) => `${[...spec.required, ...spec.optional].join(',')}\r\n`;

// Field Links: outside tools a foreman opens from Tools. Addresses are settings
// (field.setting key 'field_links'), so an admin fills them in without a code change.
export const FIELD_LINKS = [
  { key: 'equipment_moves', name: 'Quick Find Equipment Moves', note: 'Grant to send the address. If the app takes a unit number in the link, put {unit} where it goes.', unitTemplate: true },
  { key: 'plans_specs', name: 'Plans & Specs', note: 'Job plans and specs are stored in Photos & Docs today. Add an outside plan room address here if there is one.', internal: '/files?t=docs' },
  { key: 'buildwitt', name: 'BuildWitt', note: 'Training. Grant to confirm whether this is a login page or a deep link.' },
  { key: 'motive', name: 'Motive', note: 'Fleet dashboard (Motive web app address).' },
  { key: 'comdata', name: 'Comdata Fueling', note: "Allen's Comdata fueling portal. Once an address is set it also shows with the field references." },
  { key: 'pre_trip', name: 'Pre-Trip Inspections', note: 'Daily equipment and vehicle pre-trip inspections, on Allen\'s pre-trip QR app.', defaultUrl: 'https://pretripqr.netlify.app/' },
];

// Only http(s) addresses are opened.
export function safeUrl(u) {
  const s = String(u || '').trim();
  return /^https:\/\/[^\s]+$/i.test(s) || /^http:\/\/[^\s]+$/i.test(s) ? s : '';
}

export function unitLink(template, unit) {
  const base = safeUrl(template);
  if (!base) return '';
  return base.includes('{unit}') ? base.replace('{unit}', encodeURIComponent(unit || '')) : base;
}
