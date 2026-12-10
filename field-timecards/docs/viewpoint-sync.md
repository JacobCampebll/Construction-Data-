# Viewpoint list sync

Status: **built and tested with made-up records. Not connected.** No outside system is called. The connection is added later, once IT sets up access (see [Access the connection needs](#access-the-connection-needs)).

Viewpoint is the source for employees, pay classes, departments, equipment and vendors. Until the connection exists, admins keep these lists current with **Import CSV** in Setup, as before.

## Open questions

Neither of these blocks anything. Both are settings in **Setup → List sync → Sync settings** (stored as `viewpoint_sync` in `field.setting`), so they can be answered and changed later without a code change.

1. **Pay class code format.** It is not settled whether codes should be craft and class (`OPR-1`), class only, or craft only.
   - The setting offers all three, plus the character between craft and class.
   - The default is craft and class with a dash.
   - The payroll file's Class column uses this code, so pick the format the Viewpoint timecard import expects.
   - Changing it later renames the synced pay classes in place at the next sync. They are matched by Viewpoint id, so employees and time cards keep their pay class.
   - With "class only" or "craft only", codes must still be unique. Duplicates are skipped and listed in the run.
2. **How many payroll and equipment companies.** It is not settled how many PR companies (`PRCo`), EM companies (`EMCo`) and AP vendor groups there are.
   - The setting takes a list of each, and the sync reads every one in the order given.
   - Ids include the company (`1:1042`), so rows from different companies never collide on their source id.
   - If two companies use the same employee #, unit # or code, the first company's row is kept and the other is listed as a problem in the run. If that happens often, decide whether the app should prefix those numbers with the company.
   - A sync will not run until at least one of each is set.

## How it fits together

```
Viewpoint ──(client, not built yet)──► adapter (sync/viewpoint.js) ──► engine (sync/engine.js) ──► field.* tables
                                         maps records to columns        compares, then adds,        through RLS
                                                                        updates or deactivates
```

| Piece | File | What it does |
|---|---|---|
| List definitions | `sync/lists.js` | For each list: natural key, the columns the source owns, and lookups (pay class and department by code). |
| Engine | `sync/engine.js` | `planSync()` works out the changes without touching the database. `runSync()` applies them and writes a `field.sync_run` row. |
| Store | `sync/store.js` | Reads and writes the `field` tables through a Supabase client, so row level security applies. |
| Viewpoint adapter | `sync/viewpoint.js` | Maps Viewpoint records to `field` columns. Makes no network calls. |
| Connection | `sync/connection.js` | The one place the Viewpoint client will be created. Returns nothing today, so every sync reports "not set up". |
| Server function | `netlify/functions/list-sync.mjs` | `GET` reports whether the connection is set up. `POST` runs a sync or a preview. Admins only. |
| Screen | Setup → **List sync** | Connection status, sync settings (pay class code format, companies), rows per list by source, last-synced time, run history, **Preview changes** and **Sync now** (disabled until connected and the companies are set). |
| Tests | `sync/test/` | `npm test`. Uses a stand-in client with made-up records. |

### The client interface

A Viewpoint client is any object with one method:

```js
fetchRecords(resource, params) -> Promise<object[]>
// resource: 'PRDP' | 'PRCC' | 'PREH' | 'EMEM' | 'APVM'
// params:   { company } for PR and EM, { vendorGroup } for AP
// returns:  every record (all pages), keyed by Viewpoint column name
```

To connect, write the client in its own file, read its address and credentials from the server environment, and return it from `loadViewpointClient()` in `sync/connection.js`. Nothing else changes. If the API uses different field names than the Vista column names below, map them in the client so the adapter keeps receiving Vista names.

### Sync rules

- **Matching.** A row is matched on `source` + `external_id` first, then on its natural key (employee #, equipment #, vendor #, code). A natural-key match takes over a row that was entered by hand or by CSV. Its `source` becomes `viewpoint`, so CSV loads made now are picked up later without duplicates.
- **Only source-owned columns are written.** For example, `is_foreman` and equipment `default_operator_id` are set in the app and never overwritten.
- **Nothing is deleted.** A Viewpoint row that disappears from a full list makes the matching `viewpoint` row inactive. Time cards keep their history.
- **Other sources are left alone.** Manual, CSV and test rows are never made inactive by a sync.
- **Bad rows are skipped and reported**, and the rest still apply. Examples: a missing key, a duplicate, or an employee # that Viewpoint gives two ids. An unknown pay class or department code is reported and the current value is kept.
- **Preview** runs the same comparison and writes only the run log.
- **`synced_at`** is set on every row a sync confirms. Confirming an unchanged row does not add an audit entry. The audit trigger now ignores `synced_at`, as it already ignored `updated_at`.
- **Viewpoint-owned rows show a note** when edited in Setup: change those fields in Viewpoint, because the next sync replaces them.

## Field map

`external_id` holds the Viewpoint key with its company, so two companies never collide. Values are trimmed, because Vista pads some keys with spaces.

### Departments: `PRDP` → `field.department` (new)

| Viewpoint | field column | Notes |
|---|---|---|
| `PRCo` + `PRDept` | `external_id` | `1:10` |
| `PRDept` | `code` | |
| `Description` | `description` | Falls back to the code. |
| — | `active` | Always true. A department dropped from Viewpoint is made inactive. |

### Pay classes: `PRCC` (craft classes) → `field.pay_class`

| Viewpoint | field column | Notes |
|---|---|---|
| `PRCo` + `Craft` + `Class` | `external_id` | `1:OPR:1` |
| `Craft` + `Class` | `code` | Format set in Sync settings: `OPR-1` (default), class only, or craft only. See [Open questions](#open-questions). |
| `Description` | `description` | |
| — | `active` | Always true. A class dropped from Viewpoint is made inactive. |
| — | `accounting_code`, `workers_comp_id` | Not synced. Set in the app. |

Craft-class pay rates (for example `PRCP`) are **not** synced. Rates stay office-only in Setup → Rates.

### Employees: `PREH` → `field.employee`

| Viewpoint | field column | Notes |
|---|---|---|
| `PRCo` + `Employee` | `external_id` | `1:1042` |
| `Employee` | `employee_no` | Must match Viewpoint for the payroll file. |
| `FirstName` | `first_name` | |
| `LastName` | `last_name` | |
| `Craft` + `Class` | `pay_class_id` | Looked up by pay class code, built the same way as the pay class list. |
| `PRDept` | `department_id` (new) | Looked up by department code. |
| `Email` | `email` | Optional. |
| `CellPhone`, else `Phone` | `phone` | Optional. |
| `ActiveYN` | `active` | `Y` = active. |
| — | `is_foreman` | Not synced. Set in the app. |

Not read: SSN, birth date, address, bank, tax and pay-rate fields.

### Equipment: `EMEM` → `field.equipment`

| Viewpoint | field column | Notes |
|---|---|---|
| `EMCo` + `Equipment` | `external_id` | `1:T-100` |
| `Equipment` | `equipment_no` | |
| `Description` | `description` | |
| `Category` | `category` | |
| `Status` | `active` | `I` (inactive) = inactive. `A` and `D` (down) stay active so they can still be put on a card. |
| `Type` | — | Components (`C`) are skipped. Only units (`E`) are kept. |
| — | `default_operator_id` | Not synced. Set in the app. |

Not read: cost, ownership, meter and revenue-rate fields. Equipment rates stay office-only in Setup → Rates.

### Vendors: `APVM` → `field.vendor`

| Viewpoint | field column | Notes |
|---|---|---|
| `VendorGroup` + `Vendor` | `external_id` | `1:50001` |
| `Vendor` | `vendor_no` | |
| `Name` (else `SortName`) | `name` | |
| `ActiveYN` | `active` | `Y` = active. |

Not read: tax id, address, bank and terms fields.

## Access the connection needs

Ask IT and the Viewpoint administrator for:

1. **Product and version.** The names above are standard Viewpoint Vista tables. Confirm the product is Vista and which API is available: Viewpoint's hosted API, or an on-premises endpoint. If the API names fields differently, the client maps them, as described above.
2. **A read-only service account**, not a person's login, limited to:
   - PR employees (`PREH`), PR craft classes (`PRCC`) and PR departments (`PRDP`)
   - EM equipment (`EMEM`)
   - AP vendors (`APVM`)

   It needs no write access and no access to pay rates or other personal fields. If the API can restrict columns or expose a view, limit it to the fields in the map above.
3. **Company numbers:** every PR company (`PRCo`), EM company (`EMCo`) and AP vendor group to read. These go in Sync settings, not environment variables.
4. **The sign-in method**, for example OAuth client credentials or an API key, and the API base address.
5. **Network path.** The sync runs in a Netlify function, which has no fixed outbound IP address.
   - If the API is cloud-hosted and allows any address with valid credentials, nothing more is needed.
   - If it only accepts allow-listed addresses or is reachable only inside the company network, the sync job has to run from a machine with a fixed address. That job would use the same `sync/` code with `SUPABASE_SERVICE_ROLE_KEY`.
6. **Paging and limits.** Whether results are paged, and any rate limits. The client fetches every page before returning.

### Where the settings go

All of these go in Netlify environment variables on the `taccon` site (https://taccon.netlify.app), never in the repository or the browser bundle:

| Variable | Secret | Purpose |
|---|---|---|
| `VIEWPOINT_API_URL` | no | API base address, with no credentials in it. |
| `VIEWPOINT_CLIENT_ID` | yes | Service account id or key id. |
| `VIEWPOINT_CLIENT_SECRET` | yes | Service account secret. |

The names are a suggestion. The client reads whatever the chosen sign-in method needs. Today the code reads none of them. Company numbers and the pay class code format are app settings (Setup → List sync), not environment variables, because they are not secret and may change.

### Running it on a schedule (later)

The **Sync now** button runs with the signed-in admin's session. A nightly run has no user, so it would use a Netlify scheduled function with `SUPABASE_SERVICE_ROLE_KEY`, which is already set for photos and documents. It would call the same `runSync()`. Not built yet. Turn it on once manual syncs look right.

## Database objects

Migration `supabase/migrations/20261212120000_field_list_sync.sql`. It is additive and touches `field.*` only.

| Object | Change |
|---|---|
| `field.department` | New. Any app user reads; admins write. RLS forced. Touch and audit triggers. |
| `field.employee.department_id` | New column, references `field.department`, with an index. |
| `synced_at` | New column on `employee`, `pay_class`, `equipment` and `vendor` (and on `department`). |
| `field.sync_run` | New run log: lists, preview flag, status, per-list counts, issues, who ran it. Office and admin read; admins insert and update; nobody deletes. RLS forced. |
| `field.setting` row `viewpoint_sync` | No migration. Saved from Setup → List sync. A missing row means the defaults: craft and class codes, no companies. |
| `field.audit()` | Replaced. Now ignores an update that changes only `synced_at`. Otherwise the same as before. |

`source` and `external_id` already existed on every list, with `unique (source, external_id)`.

## Other open items

- Decide whether the scheduled nightly run is wanted, and when.
