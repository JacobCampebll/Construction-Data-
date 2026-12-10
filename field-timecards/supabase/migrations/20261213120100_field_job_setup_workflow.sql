-- APPLIED 2026-12-10 on knaeexnlyfjgpowihcel through the SQL editor, in file order, after approval.
-- Not recorded in supabase_migrations.schema_migrations: do not re-push (see docs/whiteboard-migrations.md).
--
-- Field time cards: Grant's whiteboard, job setup, daily field and workflow items.
--   Capabilities        field.app_user_capability + field.has_capability()  (PM, superintendent,
--                       accounting, safety, shop) without changing the existing role column
--   Job setup           field.job_location, field.job_note, field.budget_crew
--   Daily field         field.equipment_repair_request, field.truck_order,
--                       field.time_card.ground_conditions (new column)
--   Multi-step approval field.time_card pm_/super_/accounting_ columns (new, nullable) + a guard
--                       trigger so only the right people can set them
--   Alerts              field.alert_rule, field.alert_event
--   Phase grouping      field.phase_group, field.phase_group_code
--
-- Additive only: no drop, no rename, no type change, no constraint removed, no status values
-- changed, no data rewritten. Schema field only. RLS on every new table; policies are for
-- authenticated only; no anon grant. Nothing in public is touched.

begin;

-- ---------------------------------------------------------------------------
-- Capabilities: extra hats on top of foreman / office / admin.
-- ---------------------------------------------------------------------------
create table field.app_user_capability (
  email      text not null references field.app_user(email) on update cascade on delete cascade,
  capability text not null check (capability in ('pm','superintendent','accounting','safety','shop')),
  created_at timestamptz not null default now(),
  primary key (email, capability)
);
comment on table field.app_user_capability is 'Extra capabilities per user: pm and superintendent (approval stage), accounting (review before the Vista push), safety (safety notes, incidents), shop (repair requests).';

create or replace function field.has_capability(p_cap text)
returns boolean language sql stable security definer
set search_path = ''
as $$
  select field.is_member() and exists (
    select 1 from field.app_user_capability c where c.email = field.current_email() and c.capability = p_cap
  )
$$;
comment on function field.has_capability(text) is 'True when the signed-in, active user holds the capability.';

-- ---------------------------------------------------------------------------
-- Job setup
-- ---------------------------------------------------------------------------
create table field.job_location (
  id            uuid primary key default gen_random_uuid(),
  job_number    text not null,
  kind          text not null default 'job' check (kind in ('job','phase')),
  phase_code    text,
  name          text not null,
  road_name     text,
  route_number  text,
  county        text,
  city          text,
  begin_mp      numeric(8,3),
  end_mp        numeric(8,3),
  latitude      double precision check (latitude between -90 and 90),
  longitude     double precision check (longitude between -180 and 180),
  maps_url      text,
  utility_notes text,
  sort          int not null default 0,
  created_by    text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (kind = 'job' or phase_code is not null)
);
create index on field.job_location (job_number);
comment on table field.job_location is 'Job and phase locations (county roads, city streets) with coordinates or a Maps link, plus utility notes.';

create table field.job_note (
  id                 uuid primary key default gen_random_uuid(),
  job_number         text not null,
  kind               text not null check (kind in ('general','safety_requirement','high_risk_area','estimate','budget','po')),
  title              text not null,
  body               text,
  budgeted_crew_size int check (budgeted_crew_size >= 0),
  severity           text not null default 'info' check (severity in ('info','caution','danger')),
  show_banner        boolean not null default false,
  active             boolean not null default true,
  starts_on          date,
  ends_on            date,
  created_by         text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);
create index on field.job_note (job_number) where active;
comment on table field.job_note is 'Job notes: specific notes, high-risk safety requirements (power lines and so on), estimate and budget notes, budgeted crew size. show_banner puts it on the foreman''s card for that job.';

create table field.budget_crew (
  id           uuid primary key default gen_random_uuid(),
  job_number   text not null,
  cost_code    text,
  pay_class_id uuid references field.pay_class(id) on delete cascade,
  equipment_category text,
  head_count   numeric(6,2) not null check (head_count >= 0),
  source       text not null default 'manual' check (source in ('manual','csv','viewpoint','heavyjob','heavybid','hcss_api','test')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (pay_class_id is not null or equipment_category is not null)
);
create index on field.budget_crew (job_number);
comment on table field.budget_crew is 'Budgeted crew makeup per job (and optionally cost code): head count by pay class or equipment category. Compared to the card crew by crew_makeup alert rules.';

-- ---------------------------------------------------------------------------
-- Daily field
-- ---------------------------------------------------------------------------
create table field.equipment_repair_request (
  id           uuid primary key default gen_random_uuid(),
  equipment_id uuid references field.equipment(id) on delete set null,
  equipment_no text,
  job_number   text,
  card_id      uuid references field.time_card(id) on delete set null,
  problem      text not null,
  priority     text not null default 'normal' check (priority in ('low','normal','high','down')),
  status       text not null default 'open' check (status in ('open','acknowledged','in_progress','done','cancelled')),
  reported_by  text not null default field.current_email(),
  reported_at  timestamptz not null default now(),
  shop_notes   text,
  closed_at    timestamptz,
  closed_by    text,
  photo_paths  text[] not null default '{}',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (equipment_id is not null or equipment_no is not null)
);
create index on field.equipment_repair_request (status, reported_at desc);
create index on field.equipment_repair_request (equipment_id);
comment on table field.equipment_repair_request is 'Repair request on a unit from the field, with status for the shop.';

create table field.truck_order (
  id           uuid primary key default gen_random_uuid(),
  job_number   text not null,
  phase_code   text,
  order_date   date not null,
  needed_at    timestamptz,
  plant_site   text,
  mix_code     text,
  tons         numeric(10,2) check (tons >= 0),
  truck_count  int check (truck_count >= 0),
  hauler       text,
  status       text not null default 'requested' check (status in ('requested','confirmed','filled','cancelled')),
  requested_by text not null default field.current_email(),
  confirmed_by text,
  external_ref text,
  notes        text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index on field.truck_order (order_date, job_number);
comment on table field.truck_order is 'Truck / material order from the field. external_ref holds the ILS or dispatch reference once that hand-off exists.';

alter table field.time_card add column if not exists ground_conditions text;
comment on column field.time_card.ground_conditions is 'Ground conditions for the day (dry, wet, muddy, frozen, ...). The app will require it on submit once this column exists.';

-- ---------------------------------------------------------------------------
-- Multi-step approvals: PM / superintendent stage, then accounting review,
-- recorded alongside the existing single office approval. Status values are unchanged.
-- ---------------------------------------------------------------------------
alter table field.time_card
  add column if not exists pm_approved_by         text,
  add column if not exists pm_approved_at         timestamptz,
  add column if not exists super_approved_by      text,
  add column if not exists super_approved_at      timestamptz,
  add column if not exists accounting_reviewed_by text,
  add column if not exists accounting_reviewed_at timestamptz;
comment on column field.time_card.pm_approved_by is 'PM approval stage (email).';
comment on column field.time_card.super_approved_by is 'Superintendent approval stage (email).';
comment on column field.time_card.accounting_reviewed_by is 'Accounting review before the Vista push (email).';

-- Foremen can update their own draft cards, so these columns are guarded by a trigger:
-- only a user with the matching capability (or an admin) may set or clear them.
create or replace function field.guard_approval_stages()
returns trigger language plpgsql security definer
set search_path = ''
as $$
begin
  if (new.pm_approved_by, new.pm_approved_at) is distinct from (old.pm_approved_by, old.pm_approved_at)
     and not (field.has_capability('pm') or field.is_admin()) then
    raise exception 'Only a PM can set the PM approval.';
  end if;
  if (new.super_approved_by, new.super_approved_at) is distinct from (old.super_approved_by, old.super_approved_at)
     and not (field.has_capability('superintendent') or field.is_admin()) then
    raise exception 'Only a superintendent can set the superintendent approval.';
  end if;
  if (new.accounting_reviewed_by, new.accounting_reviewed_at) is distinct from (old.accounting_reviewed_by, old.accounting_reviewed_at)
     and not (field.has_capability('accounting') or field.is_admin()) then
    raise exception 'Only accounting can set the accounting review.';
  end if;
  return new;
end $$;
create trigger time_card_guard_approval_stages before update on field.time_card
  for each row execute function field.guard_approval_stages();

-- ---------------------------------------------------------------------------
-- Alerts: rules (crew makeup vs budget, tag / note-type triggers such as
-- equipment breakdown) and the events they raise.
-- ---------------------------------------------------------------------------
create table field.alert_rule (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  kind       text not null check (kind in ('crew_makeup','tag','equipment_breakdown','job_note','custom')),
  job_number text,
  tag_id     uuid references field.tag(id) on delete cascade,
  condition  jsonb not null default '{}'::jsonb,
  notify     jsonb not null default '{}'::jsonb,
  active     boolean not null default true,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table field.alert_rule is 'Alert rule. condition: rule settings (for crew_makeup, the allowed head-count difference). notify: {"emails":[], "capabilities":["pm","superintendent"], "foreman":true}.';

create table field.alert_event (
  id              uuid primary key default gen_random_uuid(),
  rule_id         uuid references field.alert_rule(id) on delete set null,
  kind            text not null,
  job_number      text,
  card_id         uuid references field.time_card(id) on delete cascade,
  equipment_id    uuid references field.equipment(id) on delete set null,
  message         text not null,
  payload         jsonb not null default '{}'::jsonb,
  triggered_at    timestamptz not null default now(),
  acknowledged_by text,
  acknowledged_at timestamptz
);
create index on field.alert_event (triggered_at desc);
create index on field.alert_event (job_number, triggered_at desc);
comment on table field.alert_event is 'One raised alert. Shown in the app; delivery (email / push) is a later step.';

-- ---------------------------------------------------------------------------
-- Flexible phase grouping for Quantities
-- ---------------------------------------------------------------------------
create table field.phase_group (
  id         uuid primary key default gen_random_uuid(),
  job_number text,
  name       text not null,
  sort       int not null default 0,
  color      text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index phase_group_uniq on field.phase_group (coalesce(job_number, ''), name);
comment on table field.phase_group is 'A named group of cost codes (phases) for Quantities. job_number null = a template for every job.';

create table field.phase_group_code (
  group_id     uuid not null references field.phase_group(id) on delete cascade,
  code_pattern text not null,
  created_at   timestamptz not null default now(),
  primary key (group_id, code_pattern)
);
comment on table field.phase_group_code is 'Cost codes in a phase group. A pattern ending in * matches a prefix (for example 2*).';

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['job_location','job_note','budget_crew','equipment_repair_request','truck_order','alert_rule','phase_group'] loop
    execute format('create trigger %I before update on field.%I for each row execute function field.touch_updated_at()', t || '_touch', t);
  end loop;
  foreach t in array array['app_user_capability','job_location','job_note','budget_crew','equipment_repair_request','truck_order',
                           'alert_rule','alert_event','phase_group','phase_group_code'] loop
    execute format('create trigger %I after insert or update or delete on field.%I for each row execute function field.audit()', t || '_audit', t);
    execute format('alter table field.%I enable row level security', t);
    execute format('alter table field.%I force row level security', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- RLS policies (authenticated only)
-- ---------------------------------------------------------------------------
-- Capabilities: members read, admin writes.
create policy app_user_capability_read on field.app_user_capability for select to authenticated using ((select field.is_member()));
create policy app_user_capability_ins on field.app_user_capability for insert to authenticated with check ((select field.is_admin()));
create policy app_user_capability_del on field.app_user_capability for delete to authenticated using ((select field.is_admin()));

-- Job locations, phase groups: members read, office writes.
do $$
declare t text;
begin
  foreach t in array array['job_location','phase_group','phase_group_code'] loop
    execute format('create policy %I on field.%I for select to authenticated using ((select field.is_member()))', t || '_read', t);
    execute format('create policy %I on field.%I for insert to authenticated with check ((select field.is_office()))', t || '_ins', t);
    execute format('create policy %I on field.%I for update to authenticated using ((select field.is_office())) with check ((select field.is_office()))', t || '_upd', t);
    execute format('create policy %I on field.%I for delete to authenticated using ((select field.is_office()))', t || '_del', t);
  end loop;
end $$;

-- Job notes: members read; office or safety writes.
create policy job_note_read on field.job_note for select to authenticated using ((select field.is_member()));
create policy job_note_ins on field.job_note for insert to authenticated with check ((select field.is_office()) or (select field.has_capability('safety')));
create policy job_note_upd on field.job_note for update to authenticated
  using ((select field.is_office()) or (select field.has_capability('safety')))
  with check ((select field.is_office()) or (select field.has_capability('safety')));
create policy job_note_del on field.job_note for delete to authenticated using ((select field.is_office()) or (select field.has_capability('safety')));

-- Budgeted crew: members read (head counts only, no dollars); office writes.
create policy budget_crew_read on field.budget_crew for select to authenticated using ((select field.is_member()));
create policy budget_crew_ins on field.budget_crew for insert to authenticated with check ((select field.is_office()));
create policy budget_crew_upd on field.budget_crew for update to authenticated using ((select field.is_office())) with check ((select field.is_office()));
create policy budget_crew_del on field.budget_crew for delete to authenticated using ((select field.is_office()));

-- Repair requests: members read and file; reporter edits while open; office or shop manages.
create policy equipment_repair_request_read on field.equipment_repair_request for select to authenticated using ((select field.is_member()));
create policy equipment_repair_request_ins on field.equipment_repair_request for insert to authenticated
  with check ((select field.is_member()) and reported_by = (select field.current_email()));
create policy equipment_repair_request_upd on field.equipment_repair_request for update to authenticated
  using ((select field.is_office()) or (select field.has_capability('shop'))
         or (reported_by = (select field.current_email()) and status = 'open'))
  with check ((select field.is_office()) or (select field.has_capability('shop'))
              or (reported_by = (select field.current_email()) and status in ('open','cancelled')));
create policy equipment_repair_request_del on field.equipment_repair_request for delete to authenticated using ((select field.is_office()));

-- Truck orders: members read and request; requester edits while requested; office manages.
create policy truck_order_read on field.truck_order for select to authenticated using ((select field.is_member()));
create policy truck_order_ins on field.truck_order for insert to authenticated
  with check ((select field.is_member()) and requested_by = (select field.current_email()));
create policy truck_order_upd on field.truck_order for update to authenticated
  using ((select field.is_office()) or (requested_by = (select field.current_email()) and status = 'requested'))
  with check ((select field.is_office()) or (requested_by = (select field.current_email()) and status in ('requested','cancelled')));
create policy truck_order_del on field.truck_order for delete to authenticated using ((select field.is_office()));

-- Alert rules: members read, office writes. Alert events: members read; office acknowledges.
create policy alert_rule_read on field.alert_rule for select to authenticated using ((select field.is_member()));
create policy alert_rule_ins on field.alert_rule for insert to authenticated with check ((select field.is_office()));
create policy alert_rule_upd on field.alert_rule for update to authenticated using ((select field.is_office())) with check ((select field.is_office()));
create policy alert_rule_del on field.alert_rule for delete to authenticated using ((select field.is_office()));
create policy alert_event_read on field.alert_event for select to authenticated using ((select field.is_member()));
create policy alert_event_ins on field.alert_event for insert to authenticated with check ((select field.is_member()));
create policy alert_event_upd on field.alert_event for update to authenticated using ((select field.is_office())) with check ((select field.is_office()));

-- ---------------------------------------------------------------------------
-- Grants (authenticated + service_role only; no anon)
-- ---------------------------------------------------------------------------
grant select, insert, delete on field.app_user_capability to authenticated;
grant select, insert, update, delete on field.job_location, field.job_note, field.budget_crew, field.equipment_repair_request,
  field.truck_order, field.alert_rule, field.phase_group, field.phase_group_code to authenticated;
grant select, insert, update on field.alert_event to authenticated;
grant all on field.app_user_capability, field.job_location, field.job_note, field.budget_crew, field.equipment_repair_request,
  field.truck_order, field.alert_rule, field.alert_event, field.phase_group, field.phase_group_code to service_role;
grant execute on function field.has_capability(text) to authenticated, service_role;
revoke execute on function field.has_capability(text) from public, anon;
revoke execute on function field.guard_approval_stages() from public, anon;

commit;
