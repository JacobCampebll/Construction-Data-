# Grant whiteboard migrations (applied)

Three migrations, applied on **2026-12-10** to project `knaeexnlyfjgpowihcel` through the Supabase SQL editor, in this order, after approval:

| Order | File (in `supabase/migrations/`) | Covers |
|---|---|---|
| 1 | `20261213120000_field_held_setup_items.sql` | Held layout items I4, I7, I11, I16, G5 |
| 2 | `20261213120100_field_job_setup_workflow.sql` | Capabilities, job setup, daily field, multi-step approvals, alerts, phase groups |
| 3 | `20261213120200_field_safety.sql` | Safety module (uses `field.has_capability` from file 2) |

Checked after the run: schema `field` has 70 tables, all 27 new ones have RLS enabled and forced, `anon` has no grants on `field`, both guard triggers exist, and the security advisors showed no new issues.

## Do not re-push these (or any TACCon migration)

They ran as plain SQL, so `supabase_migrations.schema_migrations` has no rows for `20261213120000`, `20261213120100` or `20261213120200`. The same is true of every earlier file in `supabase/migrations/`: those were applied through the dashboard / API and are recorded under different timestamps. The project also holds about 300 migrations from Allen's other apps that are not in this repo.

So **do not run `supabase db push` from this repo**: it would try to re-run TACCon's whole history. Apply new TACCon migrations the same way (SQL editor or API, one file at a time, in order). If the CLI is ever needed, first mark the files as already applied, for example:

```bash
supabase migration repair --status applied 20261213120000 20261213120100 20261213120200
```

and do the same for the older TACCon files, and check `supabase migration list` shows nothing pending before pushing anything.

All three files:

- Create or alter objects only in the `field` schema. Nothing in `public` (Allen's tables) is touched.
- Are additive. There is no `drop`, `rename`, `truncate`, column type change, removed constraint, changed status value or data rewrite. Altered tables only gain nullable columns, or columns with a default.
- Turn on and force RLS on every new table. Every policy is `to authenticated` and uses the existing `field.is_member()`, `field.is_office()` and `field.is_admin()` checks, plus the new `field.has_capability()`.
- Grant to `authenticated` and `service_role` only. No `anon` grant anywhere. New functions have execute revoked from `public` and `anon`.
- Add the usual `touch_updated_at` and `audit` triggers, so changes show up in Activity.
- Run in one transaction each (`begin … commit`).

## What was added

### New tables (27)

| Table | Purpose | Read | Write |
|---|---|---|---|
| `filter_group` | I4: named filter sets | members | admin |
| `filter_group_item` | I4: values in a filter set | members | admin |
| `rate_set` | I7: labor rate set (job scale) | office | admin |
| `rate_set_rate` | I7: pay class / equipment rates in a set | office | admin |
| `rate_set_job` | I7: which set a job uses, from a date | office | admin |
| `app_user_capability` | Extra hats: pm, superintendent, accounting, safety, shop | members | admin (insert/delete) |
| `job_location` | Job and phase locations, coordinates, Maps link, utility notes | members | office |
| `job_note` | Specific notes, high-risk safety requirements, estimate/budget notes, budgeted crew size, banner flag | members | office or safety |
| `budget_crew` | Budgeted crew makeup (head count by pay class / equipment category) | members | office |
| `equipment_repair_request` | Repair request on a unit, status for the shop | members | file: any member (as self); edit: reporter while open, office, shop |
| `truck_order` | Truck / material order from the field | members | request: any member (as self); edit: requester while requested, office |
| `alert_rule` | Crew makeup, tag, equipment breakdown and job note alert rules | members | office |
| `alert_event` | Raised alerts | members | insert: members; acknowledge: office |
| `phase_group` | Named cost code groups for Quantities (per job or template) | members | office |
| `phase_group_code` | Codes / prefix patterns in a phase group | members | office |
| `safety_form_template` | Form definitions: traffic_control, safety, erosion, grading, pipe, grading_pipe, jsa, other | members | office or safety |
| `safety_form` | Filled forms, answers in JSONB (GIN index) so they can be mined | members | file: any member (as self); edit: author while draft, office, safety |
| `safety_incident` | Incident report with lock | creator, collaborators, office, safety | create: any member (as self); edit: creator or edit-collaborator while not locked, safety/admin always; delete: admin |
| `safety_incident_collaborator` | Who may view / edit an incident | people who can view the incident | people who can edit it |
| `safety_meeting` | Safety / toolbox meeting | members | creator or office |
| `safety_meeting_attendee` | Attendees and sign-in | members | meeting creator or office |
| `safety_observation` | Observation feed with photos | members | creator, office or safety |
| `safety_observation_comment` | Comments on observations | members | add: members (as self); delete: author or office |
| `pre_trip_inspection` | Daily pre-trip per unit (one per unit, day, inspector) | members | add: members (as self); edit: inspector, office, shop |
| `msds_item` | Safety data sheets, optionally tied to a library material | members | office or safety |
| `safety_bonus_record` | Safety bonus per employee per period (dollars) | office | admin |
| `employee_cert` | Certs, skills, training, licenses (Vista HR sync upserts by source + external id) | members | office or safety |

### Altered existing `field` tables (new columns only)

| Table | New columns |
|---|---|
| `field.workers_comp` | `effective_date date` (nullable) |
| `field.hour_code` | `affects_labor_cost` (default false), `affects_total_hours` (default true), `affects_approvals` (default true), `affects_overtime` (default false), `affects_productivity` (default false), `applies_to_equipment` (default false), all `boolean not null` |
| `field.cost_code` | `two_week_target_qty numeric(14,3)`, `two_week_target_hours numeric(12,2)` (nullable, not negative) |
| `field.time_card` | `ground_conditions text`; `pm_approved_by text`, `pm_approved_at timestamptz`, `super_approved_by text`, `super_approved_at timestamptz`, `accounting_reviewed_by text`, `accounting_reviewed_at timestamptz` (all nullable) |

The existing `time_card.status` values (draft, submitted, approved, rejected, sent_to_payroll) are not changed. The PM, superintendent and accounting stages are recorded beside them.

### New functions and triggers

| Object | What it does |
|---|---|
| `field.has_capability(text)` | True when the signed-in, active user holds a capability. Security definer, `search_path = ''`. |
| `field.guard_approval_stages()` + trigger on `time_card` | Only a user with the pm / superintendent / accounting capability (or an admin) can set or clear that stage's columns. Needed because foremen can update their own draft cards. |
| `field.can_view_incident(uuid)`, `field.can_edit_incident(uuid)` | Incident read / edit checks used by its RLS policies. |
| `field.guard_incident_lock()` + trigger on `safety_incident` | Only safety or admin can lock, unlock or close; stamps `locked_by` / `locked_at`. |
| `touch_updated_at` / `audit` triggers on every new table | Same pattern as the existing tables. |

### Confirmations

- Zero destructive operations: no `drop`, `truncate`, `rename` or `alter column` statements, and no statement that deletes or updates rows.
- Zero changes outside the `field` schema.
- Zero `anon` grants or policies.
- No existing RLS policy is changed or removed.

### Not in these files (on purpose)

- No new values in `app_user.role` (that would mean replacing its check constraint). Capabilities are a separate table instead.
- Nothing changes Allen's `public` tables or their RLS. `po_orders`, `po_lines` and `plant_weather_daily` stay unreadable to TACCon until their owners decide otherwise.

# Database Pass migrations (applied via SQL, do not `db push`)

Three more migrations were applied as plain SQL to project `knaeexnlyfjgpowihcel`, in this order. **Applied via SQL, do not `db push`.** They are **not** recorded in `supabase_migrations.schema_migrations`, so `supabase db push` would try to run them again.

| Order | File (in `supabase/migrations/`) | Covers | Status |
|---|---|---|---|
| 4 | `20261213120300_field_security_and_fk_indexes.sql` | Execute on `check_ticket_change_order()` revoked from public/anon, 17 foreign-key indexes, private `field-photos` bucket | applied via SQL, do not `db push` |
| 5 | `20261213120400_field_payroll_lock_and_earn_codes.sql` | Server-enforced payroll lock (admins override), `card_hours.ot_hours` / `ot2_hours`, `pay_class.union_code`, `_payroll_rows_ext` (reg / OT / 2nd OT hours, earn codes, union code, department) | applied via SQL, do not `db push` |
| 6 | `20261213120500_field_rates_job_setup_and_sync.sql` | `rate_set_rate` shift / `ot2_rate` / `ownership_rate` / `operating_rate`, Shift 4 on time cards, `field.job_setup`, settings moved into columns, `card_cost_code_tag`, `user_pref`, `report_template`, meeting status / agenda / signatures, Project Controls templates | applied via SQL, do not `db push` |

Checked after the run: schema `field` has 74 tables, all with RLS enabled, `anon` has no grants and no execute, the 3 Project Controls templates are seeded, the private `field-photos` bucket exists, and no `TEST` row was touched.

If the CLI is ever needed, mark them as applied first:

```bash
supabase migration repair --status applied 20261213120300 20261213120400 20261213120500
```

### What the app now reads and writes

| Was (setting / local storage / packed note) | Now |
|---|---|
| `taccon_field_photo_labels` local storage | `card_photo.caption` (local storage kept only as an offline fallback) |
| Client-only payroll lock | Server lock in `can_edit_card`, `_set_status` and `guard_time_card` (admins override; the app shows the server message) |
| `job_setup` setting JSON | `field.job_setup` (one row per job) |
| `pay_class_union` setting | `pay_class.union_code` |
| `equipment_rental` setting | `equipment.is_rental` |
| `vendor_extras` setting | `vendor.description`, `vendor.address`, `vendor.phone` |
| `cost_adjustment_meta` setting | `cost_adjustment.description`, `cost_adjustment.cost_code` |
| `equipment_hour_code_cost` setting | `hour_code.equipment_cost` |
| `signoff_answer_types` setting | `signoff_question.answer_type`, `card_signoff.answer_text` |
| Shift notes, `equipment_rate_split` setting (named sets) | `rate_set_rate.shift` (1-4), `ot2_rate`, `ownership_rate`, `operating_rate`. The global EQUIP set keeps its split in the setting: `equipment_rate` has no such columns |
| Card OT (not recorded) | `card_hours.ot_hours`, `ot2_hours` (card OT / 2nd OT dialog, Employee Detail report) |
| Transaction tag note | `card_cost_code_tag` |
| `lib/templates.js` and `hj:*` local storage | `report_template`; `user_pref` for `hj:last-job`, `hj:qty-columns`, `hj:digest-collapsed`, `hj:digest-cc-options` (local storage kept as an offline fallback; device-only keys stay local) |
| `FB-MEETSTATE`, `FB-AGENDA`, `FB-SIG` packed notes | `safety_meeting.status`, `safety_meeting.agenda`, `safety_meeting_attendee.signature_path` (old packed notes still read) |
