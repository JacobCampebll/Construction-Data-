# Proposal: loading the real employee, equipment and vendor lists

Status: **decided: Viewpoint is the source.** The lists will come from a Viewpoint API sync, with CSV import as the fallback until that access is set up. The sync design, field map and access needs are in [viewpoint-sync.md](viewpoint-sync.md). No real data has been loaded yet.

The rest of this page is the original proposal, kept for the record. Its option B is the one that was chosen.

## What the app needs

| List | Fields the app uses | Fields it does **not** need |
|---|---|---|
| Departments (new, load first) | code, description, active | — |
| Pay classes | code, description, accounting code | wage rates (kept separately, office only) |
| Employees | employee #, first name, last name, pay class code, department code, foreman yes/no, active yes/no; email and phone are optional | SSN, date of birth, home address, bank details, pay rates |
| Equipment | equipment #, description, category, default operator (employee #), active | purchase cost, ownership details, rates (entered separately, office only) |
| Vendors | vendor #, name, active | tax ids, addresses, bank details, terms |

Rates stay out of these lists. Wage, equipment cost, material cost and T&M rates are entered by the office in **Setup → Rates** and **T&M rates**, and foremen never see them.

## Existing sources checked (read only)

The existing allen-qc tables were checked without changing anything. None of them is a complete, authoritative list:

| Table | What it holds | Fit |
|---|---|---|
| `public.timesheet_people` | 8 people with employee numbers (QC lab timesheet users) | Too small. It covers one group, not the field crews. |
| `tachauler_link.truck_reference` / `public.ils_truck_reference` | 66 company haul trucks with unit numbers (2,356 rows including outside haulers) | Haul trucks only. It has no pavers, rollers, mills or support equipment. |
| `public.fabric_truck` | 6,570 scale-house truck records, mostly outside haulers | Not an equipment list. |
| `archive_tw.tw_vendors` | Empty | Not usable. |

The complete lists live in the payroll and accounting system (Viewpoint) and in HeavyJob. Neither is connected to allen-qc today.

## Options

### Option A: CSV export and import (recommended to start)

1. Payroll or accounting exports four CSV files from Viewpoint (or HeavyJob for equipment), with only the fields above:
   - pay classes
   - employees
   - equipment
   - vendors
2. An admin opens **Setup → Pay classes / Employees / Equipment / Vendors**, downloads the CSV template, and uses **Import CSV** to load each file. This screen already exists. It:
   - matches columns by name, and lets you fix the match before saving
   - checks pay class codes and operator numbers against what is already loaded
   - updates rows by employee #, equipment # or vendor #, so running it again refreshes the list instead of duplicating it
   - marks every imported row `source = csv`
3. Load order: pay classes → employees → equipment (operators refer to employees) → vendors.
4. Re-run when the lists change, for example on new hires or new units. Weekly or monthly is likely enough.

Pros:
- Nothing new to build.
- No new connection to Viewpoint or HCSS.
- IT reviews only the export files.
- Payroll controls exactly which fields leave Viewpoint.

Cons:
- Manual step.
- Someone has to remember to set people or units inactive. A row missing from a later file is not switched off automatically.

### Option B: a scheduled feed from Viewpoint or HCSS (later)

A nightly job reads the lists from the Viewpoint or HCSS API and updates the `field` tables. The tables already have `source` and `external_id` columns for this.

This needs IT approval for the connection, a service account with read-only access to those four lists, and secrets kept in Supabase or Netlify settings (never in the repository). It is not proposed for now.

### Option C: copy from an existing allen-qc table

Not recommended. As shown above, no existing table is complete.

## Steps once a source is approved

1. Jake approves the source (A or B) and the exact fields.
2. Remove the fake data with `supabase/sql/remove_test_data.sql`. Review the script first: it deletes only `field.*` rows marked as test data and the TEST01 cards.
3. Import pay classes, then employees, equipment and vendors (Option A).
4. Check the counts against the source, and spot-check a few people and units.
5. In **Setup → Users**, link each foreman's sign-in to their employee record.
6. The office enters rates in **Setup → Rates** and **T&M rates**.

## Undo

Imported rows are marked `source = csv`. A bad import can be fixed by re-importing a corrected file, which updates by number. Rows can also be set inactive. Time cards that already use an employee or unit keep their history, so set those rows inactive rather than deleting them.

## Decisions needed from Jake

- Which source: Option A (CSV from Viewpoint and HeavyJob) or Option B later.
- Who exports the files, and how often.
- Whether email and phone are wanted on employees. They are optional, and leaving them out keeps less personal data in the app.
- When to remove the fake test data.
