# TACCon · The Allen Company Construction

Field time cards, daily reports and job data for The Allen Company.

**Live:** https://taccon.netlify.app (Netlify project `taccon`; the app folder is still named `field-timecards`). The old `tacfield.netlify.app` address no longer works.

Daily crew time cards for The Allen Company: hours by employee, equipment and cost code, production quantities, materials (with ILS plant tickets pulled in), diary and photos, crew sign-off, office approval and payroll export.

- **Front end:** React + Vite, hosted on Netlify.
- **Database:** Supabase project `allen-qc`, schema `field` only. Nothing outside `field` is created or changed. Existing tables are read through views in `field`.
- **Sign-in:** Supabase Auth with the Allen Microsoft (Entra) account. The live site runs with `VITE_AUTH_MODE=entra`; emailed sign-in links can be turned back on with `magiclink` or `both`.

## How it works

| Who | Can do |
| --- | --- |
| Foreman | Create cards for their own crew, edit while Draft or Rejected, submit, pull back (Revise) before approval |
| Office | See every card, approve, reject (with reason), revise, edit any card not yet sent to payroll, run payroll export |
| Admin | Everything office can, plus Setup: users, reference tables, CSV import, sign-off questions, settings |

Card status: **Draft → Submitted → Approved → Sent to payroll**, or **Rejected** back to the foreman. Revise reopens a card as Draft. With the setting *clear approval on edit* on (default), changing hours on an approved card sends it back to Submitted. Status changes only through the database functions `field.submit_card`, `approve_card`, `reject_card`, `revise_card` and `create_payroll_batch`. A trigger refuses any other change to status.

Every insert, update and delete on a `field` table is written to `field.audit_log` (who, when, before, after). Each card's History tab shows its log.

## Pages

| Page | Who | What |
| --- | --- | --- |
| Dashboard (`/`) | Office | Three sections with jump links under the title. **Needs attention**: scheduled with no card, split into Today and Yesterday groups that collapse (remembered per device); schedule names with no matched job number are flagged and link to Schedule jobs; cards waiting for approval, rejected cards, old drafts. **Hours and quantities by job**: hours and quantities by job and cost code for a date range (default this week) with a job tag filter and search. **Recent activity**; links to deleted cards say "deleted". Foremen land on My cards instead. Office users who are not admins match schedule names at `/schedule-jobs`. |
| Digest (`/digest`) | Office | One day across all jobs: cards, crew, hours, production, materials, subs, diary, photo counts, sign-off issues, scheduled with no card. PDF, print, or an email summary that opens in the user's mail program (nothing is sent automatically). |
| Photos & docs (`/files`) | Everyone | Every photo from a job's cards by date, and the job's documents (plans, specs, permits…), for one job or **All jobs**. Office uploads and deletes documents; everyone can view and download. |
| Activity (`/activity`) | Office | The audit log, filtered by date, area, person and job. A card that was deleted shows as "deleted" instead of a link. |
| Change orders (`/change-orders`) | Office | T&M extra work. The office creates a change order on a job; foremen pick it under "Charge to" when adding a cost code column, or on a material or sub line. The office prices materials and subs, adds extra lines (rentals, permits, overtime premium) and prints a summary PDF with markups. Its T&M tickets are listed on the change order. |
| T&M tickets (`/tm-tickets`) | Office | The daily T&M ticket the customer signs: one job and date, optionally tied to a change order on the same job. Lines can be filled from that day's time cards (only work charged to the change order when one is picked) and edited or added by hand. Priced from the T&M rate sheet (the ticket's, else the change order's, else the default) with markup per type; prints a PDF with signature lines. |
| T&M rates (`/tm-rates`) | Office | Per-employee T&M rates (office edits), and the rate sheets, pay class and equipment T&M rates for reference (admins edit those in Setup → Rates). |
| Cost export (`/cost-export`) | Office | Job cost by job and cost code (or by day) for a date range from approved cards: quantity, labor and equipment hours and cost, material and sub cost, total. Downloads a CSV in the layout set in Setup → Settings (`cost_export_format`), like the payroll file. Lists material and sub lines with no cost so the office can type the invoice cost. Download only; not connected to any other system. |
| General diary notes (`/diary-notes`) | Everyone | Every card diary in a date range, filtered by job, foreman and words, with Export to Excel and print. The newest notes also open the Dashboard (office) and My cards (foremen). A foreman sees their own cards. |
| Daily digest PM / Super feed | Office | On the Digest, **PM / Super feed** limits the feed to one PM's or superintendent's jobs, using the names in the job list (Monday Morning Report). The email summary link keeps the choice. |
| Quantities phase grouping | Office | On Quantities → Details, **Group phases by** cost code prefix, unit or transaction tag. A view only; nothing is saved. |
| Live Allen data (`/live/ils`, `/live/qc`, `/live/po`, `/live/weather`) | Everyone | Read-only ILS tons to date by phase and mix, QC tests / mix designs / cores per job, purchase orders and plant weather from Allen's other tables. Sources TACCon users cannot read show an access note. See [docs/integrations.md](docs/integrations.md). |
| Field links (`/field-links`) | Everyone | Quick Find Equipment Moves, Plans & Specs, BuildWitt and Motive. Admins set the addresses. |
| Setup → Integrations | Admin | Every outside system (Vista JCJM, JC contract, PR craft class, HR skills, Vista push, Dynamics, BuildWitt, Minds, telematics, Motive): status, endpoint and the credentials it needs, a CSV column check and a status note. Nothing is connected. |
| Safety (`/safety/observations`, `/meetings`, `/incidents`, `/certs`, `/sds`) | Everyone | **Observations** with comments, by job. **Toolbox Talks** with a sign-in list of attendees. **Incidents**: anyone reports; the reporter, people added to the report, office and safety see it; only safety or an admin can lock, unlock or close it, and a locked report can't be edited. **Certifications** per employee with expired and due-in-30-days flags (office and safety add them). **SDS Library** of safety data sheet links (office and safety add them). |
| Job Setup (`/job-setup`) | Office edits, everyone reads | Per job: **Notes & Safety** (general, safety requirement, high-risk area, estimate, budget, PO), with "show on the foreman's card" putting the note as a banner on every card for that job (danger first, within its dates); **Locations** (whole job or one phase: route, road, county, city, milepoints, coordinates or Maps link, utility notes); **Budgeted Crew** (head count by pay class or equipment category, optionally per cost code). Safety can also edit notes. |
| Setup → User Capabilities | Admin | Extra roles on top of foreman / office / admin: PM, Superintendent, Accounting, Safety, Shop. The database checks them (`field.has_capability`). |
| Safety → Forms, Safety Bonus | Everyone / Office | **Forms**: office or safety build checklists (JSA, traffic control, erosion, grading, pipe…) from yes/no, checkbox, text and number questions; anyone fills one in for a job and day, required questions must be answered to submit, "No" answers are flagged, and office or safety can lock a submitted form. **Safety Bonus** (office only): bonus records per employee and period; only admins enter or change amounts. Pre-trip inspections stay on Allen's pre-trip QR app, https://pretripqr.netlify.app/ (linked from Tools → Field Links). |
| Repair Requests, Truck Orders (`/requests/repairs`, `/requests/trucks`) | Everyone | Report a problem on a unit with a priority (down, high, normal, low); the shop (Shop role or office) acknowledges, starts and closes it with notes, and the reporter can cancel while it is open. Order trucks or material for a job and day (plant, mix, tons, trucks, hauler); the office confirms and marks them filled. Not sent to ILS or dispatch yet. |
| Alerts (`/alerts`) | Office | Alert rules (crew short of the budgeted crew, units down, high-risk job notes on jobs that worked, plus tag and custom rules saved for later) with who should hear about each. **Run checks** for a day records what it finds; results can be marked seen. Emails are not sent yet. |
| Setup → Phase Groups, Rate Sets | Admin | **Phase Groups**: named groups of cost codes using `*` patterns, company-wide or per job; Quantities → Details can group by them. **Rate Sets**: named sets of dated pay class and equipment rates (rate, OT, fringe) assigned to jobs from a date; cost reports do not use them yet. |
| Time card: ground conditions and approval stages | Foreman / Office | Ground conditions for the day are picked on the card and Submit asks for them. On a submitted or approved card, office users with the Superintendent, PM or Accounting role (or admins) stamp their stage; the database refuses anyone else. |

## Rates and cost (office only)

Setup → Rates (admin edits, office can read; foremen never see a dollar amount):

| Table | What |
| --- | --- |
| `pay_class_rate` | Hourly wage by pay class, from a start date |
| `employee_rate` | Hourly wage for one employee, overriding the pay class, from a start date |
| `equipment_rate` | The one hourly rate for each piece of equipment |
| `workers_comp` | Class codes with rate per $100 of wages; set on each pay class (`pay_class.workers_comp_id`) |
| `cost_adjustment` | Labor or equipment add-ons, as a percent of cost or dollars per hour |
| `tm_rate_sheet`, `tm_labor_rate`, `tm_equipment_rate` | T&M billing rates by pay class and by unit, with markups per type; one sheet is the default |
| `tm_employee_rate` | T&M billing rate for one employee on a sheet; used instead of the pay class T&M rate. **Office edits** (T&M rates page) |
| `material_rate` | Cost per unit of a material, from a start date, for the cost export |
| `line_cost` | Cost the office types for one material or sub line (from the invoice); wins over `material_rate`. Office edits (Cost export page) |

Cost = hours × rate, plus workers comp, plus adjustments (`field.v_hours_cost`). Reports → Cost has job cost detail and cost per unit. Change order lines are priced in `field.v_co_lines`: labor at the employee's T&M rate, else the T&M rate for the pay class, equipment at its T&M rate or else its equipment rate, materials and subs at the price the office enters (`field.co_price`). T&M labor uses one rate per hour; add any overtime premium as an extra line. T&M tickets (`field.tm_ticket`, `field.tm_ticket_line`) are priced in `field.v_tm_ticket_lines` the same way, with markup. The cost export reads `field.v_cost_detail`; Reports → By tag adds costs for the office from `field.v_tag_cost`. All of these views return rows to the office only.

A proposal for loading the real employee, equipment and vendor lists is in `docs/real-lists-proposal.md` (not built; the data source needs approval).

Photos and documents are stored in the private storage bucket `field-photos` and served through the Netlify functions `photos` and `docs`, which check access with the signed-in user's own token before handing out short-lived links. Documents live in `field.job_doc`; job photos are listed through the view `field.v_job_photos`.

Users are listed in `field.app_user` by sign-in email. A signed-in person with no active row there sees nothing.

## Database objects (schema `field`)

Migrations are in `supabase/migrations/`, in order:

1. `..._field_schema.sql`: tables, triggers, row level security (on every table), grants.
2. `..._field_workflow.sql`: status workflow, copy card, payroll export functions.
3. `..._field_views.sql`: read-only views over existing data, report views, default settings, hour codes and sign-off questions.
4. `..._field_test_data.sql`: **fake** test rows (`source = 'test'`, job `TEST01`). Remove them with `supabase/sql/remove_test_data.sql`.
5. Later migrations add tags and reports, crew schedule, documents, rates and change orders, T&M tickets and the cost export, and the list sync (`..._field_list_sync.sql`: `department`, `synced_at`, `sync_run`). `..._field_test_tags_cards.sql` adds more **fake** rows: three approved TEST01 cards, TEST tags, test rates, a TEST T&M sheet and change order, and an inactive fake foreman sign-in. `remove_test_data.sql` removes those too.

**Views over existing tables** (read only; return rows only to an active `field.app_user`):

| View | Source |
| --- | --- |
| `v_jobs` | `fabric_job` (customer `10000`, Allen's own jobs), `mmr_job`, `schedule_entry` |
| `v_schedule` | `schedule_entry` |
| `v_crew_schedule` | `crew_schedule`, latest report for each work date |
| `v_foremen` | `crew_schedule` foremen, linked to `app_user` logins (office only) |
| `v_mmr_jobs` | `mmr_job`, latest report row per job |
| `v_crew_job_suggest`, `v_crew_schedule_jobs` | `crew_schedule` job names matched to `mmr_job` numbers (confirmed in Setup → Schedule jobs, table `crew_job_link`) |
| `v_schedule_status` | `crew_schedule` foremen by day with the cards entered; 0 cards = scheduled but no card (office only) |
| `v_plant_tickets` | `fabric_ticket` + `fabric_product`, `fabric_site`, `fabric_hauler` |
| `v_aggregate_tickets` | `haydon_ticket` (tied to a job by CID on `mmr_job`), `nugent_ticket` |
| `v_phase_budget` | `mmr_phase`, latest report per job |

**Report views:** `v_hours_detail` and `v_cost_code_progress`. These use the caller's own access.

**Reference tables:** `employee`, `pay_class`, `department`, `equipment`, `vendor`, `material`, `cost_code`, `hour_code`. Each has `source` (`manual`, `csv`, `viewpoint`, `heavyjob`, `heavybid`, `hcss_api`, `test`) and `external_id`, unique per source. Employees, pay classes, departments, equipment and vendors also have `synced_at` and are filled by the Viewpoint list sync once it is connected (`sync/`, run log in `sync_run`; see [docs/viewpoint-sync.md](docs/viewpoint-sync.md)). The sync matches on source id, then natural key, writes only the columns Viewpoint owns, and makes missing rows inactive rather than deleting them.

### Foremen without a login

Foreman pick lists come from the crew schedule. The office can start a card for any scheduled foreman, even one who has no login yet; that card has no `foreman_email` and only the office sees it. When an admin later adds the foreman under Setup → Users (with `crew_name` set to the name as the crew schedule spells it, if it differs), the cards kept under that name move to their login automatically.

## One-time setup

1. **Apply the migrations** to `allen-qc` in order (already applied on 2026-12-08).
2. **Serve the `field` schema through the API.** Supabase dashboard → Project Settings → Data API → *Exposed schemas*: add `field`. Until this is done the app shows "The database is not serving the field schema yet".
3. **Auth redirect.** Supabase → Authentication → URL Configuration → *Redirect URLs*: set *Site URL* to `https://taccon.netlify.app` and add `https://taccon.netlify.app/**` to *Redirect URLs* (and `https://deploy-preview-*--taccon.netlify.app/**` for previews).
4. **Add users.** Add the first admin by SQL. After that, admins add users under Setup › Users:
   ```sql
   insert into field.app_user (email, display_name, role) values ('first.last@theallen.com', 'First Last', 'admin');
   ```
5. **Microsoft sign-in (on).** The Entra app's redirect URI is the Supabase callback, `https://knaeexnlyfjgpowihcel.supabase.co/auth/v1/callback`, so it does not change when the site address changes. Its client ID, secret and tenant URL are under Supabase → Authentication → Providers → Azure. Netlify has `VITE_AUTH_MODE=entra`. Signing in with Microsoft is also what lets users read Allen's staff-only tables (see [docs/integrations.md](docs/integrations.md)).
6. **Photos.** Set `SUPABASE_SERVICE_ROLE_KEY` in Netlify (Functions scope). The function creates a private bucket `field-photos` on first upload. No Storage policies are added. The function checks access by reading or writing `field.card_photo` with the user's own token, so the card's RLS applies.

## Environment variables

Set these in Netlify → Site configuration → Environment variables. Never commit values. `.env.example` lists them.

| Name | Used by | Notes |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | browser, function | Project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | browser, function | Publishable (anon) key |
| `VITE_AUTH_MODE` | browser | `entra` (live site), `magiclink` (code default) or `both` |
| `SUPABASE_SERVICE_ROLE_KEY` | `netlify/functions/photos.mjs` only | Secret. Functions scope only |
| `FIELD_PHOTO_BUCKET` | function | Optional, default `field-photos` |

The Viewpoint company numbers and pay class code format are a setting (Setup → List sync), not variables. The Viewpoint connection's address and credentials will be Netlify variables (secret, Functions scope). They are not used yet; [docs/viewpoint-sync.md](docs/viewpoint-sync.md) lists them.

## Local development

```bash
npm install
cp .env.example .env.local   # fill in values
npm run dev                  # app only
npx netlify dev              # app + photo function
npm test                     # list sync tests (made-up records, no network)
```

## Admin: loading data by hand

Employees, pay classes, departments, equipment and vendors will come from Viewpoint through the list sync (Setup → **List sync**). The sync is built and tested but not connected yet; see [docs/viewpoint-sync.md](docs/viewpoint-sync.md) for the field map and the access it needs. Until then, CSV import is the way to load them.

Setup has a screen for each reference table, with **Import CSV**. Use *CSV template* for the expected headers. Lookups use codes, not ids: an employee's `pay_class` is the pay class code; equipment `default_operator` is an employee number; material `default_vendor` is a vendor number. Import departments and pay classes before employees, and employees before equipment. An employee's `department` is the department code. Rows are matched on the natural key, so re-importing updates rows instead of duplicating them.

## Payroll export

Payroll lists approved cards that have not been sent. **Create batch** produces the file, marks the cards *Sent to payroll* and stores the file in `field.payroll_batch`, where it can be downloaded again. The layout (columns, order, delimiter, date format, header row) is set in Setup › Settings as JSON. It defaults to: Employee, Name, Class, Job, Phase, Hour Code, GL, Date, Shift, Hours. **Match it to the Viewpoint timecard import format before the first live run.**

## Waiting on data feeds

These work now with hand-loaded or fake data. They need the Viewpoint / HeavyJob / HeavyBid feed (the Fabric to Supabase sync, or an HCSS API pull):

- **Employees and pay classes:** `employee_no` must match Viewpoint for payroll.
- **Equipment**, with default operators and rates.
- **Cost codes per job**, with budget quantity, budget hours and accounting (GL) codes. *Cost code progress* needs these.
- **Vendors and the materials library.**
- **Safety, job setup and field operations:** every table from the 2026-12-10 migrations now has a screen. Still to do: send alert emails, send truck orders to ILS or dispatch, use a job's rate set in the cost reports, and filter groups (defined in the database, no screen).
- **Viewpoint payroll import layout:** confirm the columns and set them in Settings.

Until then, admins can load these from CSV under Setup. Delete the fake rows with `supabase/sql/remove_test_data.sql` once real data is in.
