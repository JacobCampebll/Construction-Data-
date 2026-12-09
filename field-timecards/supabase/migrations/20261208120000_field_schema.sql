-- Field time cards: core schema.
-- Everything lives in schema "field". Nothing outside this schema is created or altered.

create schema if not exists field;
comment on schema field is 'Field daily time cards: crews, hours by cost code, production, materials, approvals and payroll export.';

revoke all on schema field from public, anon;
grant usage on schema field to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Users and roles
-- ---------------------------------------------------------------------------
create table field.app_user (
  email                 text primary key check (email = lower(email)),
  display_name          text not null,
  role                  text not null default 'foreman' check (role in ('foreman','office','admin')),
  employee_id           uuid,
  foreman_viewpoint_key text,
  active                boolean not null default true,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
comment on table field.app_user is 'Who may use the time card app and in what role. foreman = own cards; office = all cards, approve/reject, payroll; admin = office plus setup and imports. Keyed by sign-in email (lower case).';
comment on column field.app_user.foreman_viewpoint_key is 'Matches schedule_entry.foreman_viewpoint_key so the foreman sees their scheduled jobs.';

-- ---------------------------------------------------------------------------
-- Reference data (stubs until the Viewpoint / HeavyJob / HeavyBid feed lands)
-- Each table carries source + external_id so a later sync can upsert without
-- touching rows the app created.
-- ---------------------------------------------------------------------------
create table field.pay_class (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique,
  description     text not null,
  accounting_code text,
  active          boolean not null default true,
  source          text not null default 'manual' check (source in ('manual','csv','viewpoint','heavyjob','heavybid','hcss_api','test')),
  external_id     text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (source, external_id)
);
comment on table field.pay_class is 'Craft / pay class. Stub until the payroll feed is connected.';

create table field.employee (
  id           uuid primary key default gen_random_uuid(),
  employee_no  text not null unique,
  first_name   text not null,
  last_name    text not null,
  pay_class_id uuid references field.pay_class(id),
  email        text,
  phone        text,
  is_foreman   boolean not null default false,
  active       boolean not null default true,
  source       text not null default 'manual' check (source in ('manual','csv','viewpoint','heavyjob','heavybid','hcss_api','test')),
  external_id  text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (source, external_id)
);
create index on field.employee (pay_class_id);
comment on table field.employee is 'Employees. employee_no must match the Viewpoint employee number for payroll export.';

alter table field.app_user
  add constraint app_user_employee_fk foreign key (employee_id) references field.employee(id) on delete set null;
create index on field.app_user (employee_id);

create table field.equipment (
  id                  uuid primary key default gen_random_uuid(),
  equipment_no        text not null unique,
  description         text not null,
  category            text,
  hourly_rate         numeric(10,2),
  default_operator_id uuid references field.employee(id) on delete set null,
  active              boolean not null default true,
  source              text not null default 'manual' check (source in ('manual','csv','viewpoint','heavyjob','heavybid','hcss_api','test')),
  external_id         text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (source, external_id)
);
create index on field.equipment (default_operator_id);

create table field.vendor (
  id          uuid primary key default gen_random_uuid(),
  vendor_no   text not null unique,
  name        text not null,
  active      boolean not null default true,
  source      text not null default 'manual' check (source in ('manual','csv','viewpoint','heavyjob','heavybid','hcss_api','test')),
  external_id text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (source, external_id)
);

create table field.material (
  id                uuid primary key default gen_random_uuid(),
  code              text not null unique,
  description       text not null,
  unit              text,
  cost_type         text,
  default_vendor_id uuid references field.vendor(id) on delete set null,
  active            boolean not null default true,
  source            text not null default 'manual' check (source in ('manual','csv','viewpoint','heavyjob','heavybid','hcss_api','test')),
  external_id       text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (source, external_id)
);
create index on field.material (default_vendor_id);

create table field.cost_code (
  id              uuid primary key default gen_random_uuid(),
  job_number      text not null,
  code            text not null,
  description     text not null,
  unit            text,
  budget_qty      numeric(14,3),
  budget_hours    numeric(12,2),
  accounting_code text,
  active          boolean not null default true,
  source          text not null default 'manual' check (source in ('manual','csv','viewpoint','heavyjob','heavybid','hcss_api','test')),
  external_id     text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (job_number, code),
  unique (source, external_id)
);
comment on table field.cost_code is 'Job cost codes with budget quantity and hours. job_number joins to fabric_job.code.';

create table field.hour_code (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,
  description text not null,
  paid        boolean not null default false,
  active      boolean not null default true,
  sort        int not null default 0,
  source      text not null default 'manual' check (source in ('manual','csv','viewpoint','heavyjob','heavybid','hcss_api','test')),
  external_id text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (source, external_id)
);
comment on table field.hour_code is 'Non-production time: Absent, PTO, Weather, Holiday and so on. Used as a column on the time card in place of a cost code.';

-- ---------------------------------------------------------------------------
-- Settings and sign-off questions
-- ---------------------------------------------------------------------------
create table field.setting (
  key         text primary key,
  value       jsonb not null,
  description text,
  updated_at  timestamptz not null default now()
);

create table field.signoff_question (
  id         uuid primary key default gen_random_uuid(),
  prompt     text not null,
  sort       int not null default 0,
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table field.signoff_question is 'Questions each employee answers Yes / No / Waived at end of shift. Configured by admins.';

-- ---------------------------------------------------------------------------
-- Payroll batches
-- ---------------------------------------------------------------------------
create table field.payroll_batch (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  text not null,
  card_count  int not null,
  row_count   int not null,
  total_hours numeric(12,2) not null,
  date_from   date,
  date_to     date,
  format      jsonb not null,
  file_name   text not null,
  file_body   text not null,
  rows        jsonb not null
);
comment on table field.payroll_batch is 'One row per payroll export. Holds the exact file produced so it can be downloaded again.';

-- ---------------------------------------------------------------------------
-- Time cards
-- ---------------------------------------------------------------------------
create table field.time_card (
  id                 uuid primary key default gen_random_uuid(),
  job_number         text not null,
  job_name           text,
  work_date          date not null,
  shift              smallint not null default 1 check (shift between 1 and 3),
  foreman_email      text not null references field.app_user(email) on update cascade,
  foreman_name       text not null,
  status             text not null default 'draft'
                       check (status in ('draft','submitted','approved','rejected','sent_to_payroll')),
  diary              text,
  submitted_at       timestamptz,
  submitted_by       text,
  approved_at        timestamptz,
  approved_by        text,
  rejected_at        timestamptz,
  rejected_by        text,
  reject_reason      text,
  payroll_batch_id   uuid references field.payroll_batch(id),
  sent_to_payroll_at timestamptz,
  copied_from        uuid references field.time_card(id) on delete set null,
  created_at         timestamptz not null default now(),
  created_by         text,
  updated_at         timestamptz not null default now(),
  unique (foreman_email, job_number, work_date, shift)
);
create index on field.time_card (work_date);
create index on field.time_card (job_number, work_date);
create index on field.time_card (status);
create index on field.time_card (payroll_batch_id);
create index on field.time_card (copied_from);
comment on table field.time_card is 'Daily time card: one per foreman, job, date and shift.';

create table field.card_cost_code (
  id             uuid primary key default gen_random_uuid(),
  card_id        uuid not null references field.time_card(id) on delete cascade,
  cost_code_id   uuid references field.cost_code(id) on delete set null,
  hour_code_id   uuid references field.hour_code(id) on delete set null,
  code           text not null,
  description    text,
  unit           text,
  quantity       numeric(14,3),
  internal_note  text,
  inspector_note text,
  sort           int not null default 0,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (card_id, code)
);
create index on field.card_cost_code (cost_code_id);
create index on field.card_cost_code (hour_code_id);
comment on table field.card_cost_code is 'A column on the time card grid: a job cost code (with production quantity and notes) or an hour code such as PTO or Weather.';

create table field.card_employee (
  id           uuid primary key default gen_random_uuid(),
  card_id      uuid not null references field.time_card(id) on delete cascade,
  employee_id  uuid not null references field.employee(id),
  pay_class_id uuid references field.pay_class(id),
  sort         int not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (card_id, employee_id)
);
create index on field.card_employee (employee_id);
create index on field.card_employee (pay_class_id);

create table field.card_equipment (
  id                   uuid primary key default gen_random_uuid(),
  card_id              uuid not null references field.time_card(id) on delete cascade,
  equipment_id         uuid not null references field.equipment(id),
  operator_employee_id uuid references field.employee(id) on delete set null,
  sort                 int not null default 0,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (card_id, equipment_id)
);
create index on field.card_equipment (equipment_id);
create index on field.card_equipment (operator_employee_id);

create table field.card_hours (
  id                uuid primary key default gen_random_uuid(),
  card_id           uuid not null references field.time_card(id) on delete cascade,
  card_cost_code_id uuid not null references field.card_cost_code(id) on delete cascade,
  card_employee_id  uuid references field.card_employee(id) on delete cascade,
  card_equipment_id uuid references field.card_equipment(id) on delete cascade,
  hours             numeric(5,2) not null check (hours >= 0 and hours <= 24),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (num_nonnulls(card_employee_id, card_equipment_id) = 1)
);
create unique index card_hours_emp_uq on field.card_hours (card_cost_code_id, card_employee_id) where card_employee_id is not null;
create unique index card_hours_eq_uq on field.card_hours (card_cost_code_id, card_equipment_id) where card_equipment_id is not null;
create index on field.card_hours (card_id);
create index on field.card_hours (card_employee_id);
create index on field.card_hours (card_equipment_id);
comment on table field.card_hours is 'One cell of the time card grid: hours for an employee or a piece of equipment on one cost code.';

create table field.card_material (
  id                uuid primary key default gen_random_uuid(),
  card_id           uuid not null references field.time_card(id) on delete cascade,
  material_id       uuid references field.material(id) on delete set null,
  item              text not null,
  cost_type         text,
  quantity          numeric(14,3),
  unit              text,
  received_installed text check (received_installed in ('received','installed')),
  card_cost_code_id uuid references field.card_cost_code(id) on delete set null,
  po_number         text,
  loads             int,
  vendor_id         uuid references field.vendor(id) on delete set null,
  vendor_name       text,
  ticket_number     text,
  source            text not null default 'manual' check (source in ('manual','plant_ticket','aggregate_ticket')),
  source_ref        text,
  sort              int not null default 0,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index on field.card_material (card_id);
create index on field.card_material (material_id);
create index on field.card_material (card_cost_code_id);
create index on field.card_material (vendor_id);
create unique index card_material_source_uq on field.card_material (card_id, source_ref) where source_ref is not null;
comment on column field.card_material.source_ref is 'For lines pulled from plant tickets: site|ticket|line, so the same ticket is not added twice.';

create table field.card_photo (
  id           uuid primary key default gen_random_uuid(),
  card_id      uuid not null references field.time_card(id) on delete cascade,
  storage_path text not null unique,
  caption      text,
  content_type text,
  uploaded_by  text,
  created_at   timestamptz not null default now()
);
create index on field.card_photo (card_id);

create table field.card_signoff (
  id               uuid primary key default gen_random_uuid(),
  card_id          uuid not null references field.time_card(id) on delete cascade,
  card_employee_id uuid not null references field.card_employee(id) on delete cascade,
  question_id      uuid not null references field.signoff_question(id),
  answer           text not null check (answer in ('yes','no','waived')),
  note             text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (card_employee_id, question_id)
);
create index on field.card_signoff (card_id);
create index on field.card_signoff (question_id);

-- ---------------------------------------------------------------------------
-- Audit log
-- ---------------------------------------------------------------------------
create table field.audit_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  actor      text,
  table_name text not null,
  row_id     text,
  card_id    uuid,
  action     text not null,
  before     jsonb,
  after      jsonb
);
create index on field.audit_log (card_id, at);
create index on field.audit_log (table_name, at);
comment on table field.audit_log is 'Every insert, update and delete on field tables: who, when, before and after. Written by trigger only.';

-- ---------------------------------------------------------------------------
-- Helper functions
-- ---------------------------------------------------------------------------
create or replace function field.current_email()
returns text language sql stable
set search_path = ''
as $$ select lower(coalesce(auth.jwt() ->> 'email', '')) $$;

create or replace function field.current_role_name()
returns text language sql stable security definer
set search_path = ''
as $$
  select u.role from field.app_user u
  where u.email = field.current_email() and u.active
$$;

create or replace function field.is_member()
returns boolean language sql stable security definer
set search_path = ''
as $$ select field.current_role_name() is not null $$;

create or replace function field.is_office()
returns boolean language sql stable security definer
set search_path = ''
as $$ select coalesce(field.current_role_name() in ('office','admin'), false) $$;

create or replace function field.is_admin()
returns boolean language sql stable security definer
set search_path = ''
as $$ select coalesce(field.current_role_name() = 'admin', false) $$;

create or replace function field.setting_bool(p_key text, p_default boolean)
returns boolean language sql stable security definer
set search_path = ''
as $$
  select coalesce((select (s.value)::text::boolean from field.setting s where s.key = p_key), p_default)
$$;

create or replace function field.can_view_card(p_card uuid)
returns boolean language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from field.time_card c
    where c.id = p_card
      and (field.is_office() or c.foreman_email = field.current_email())
  ) and field.is_member()
$$;

create or replace function field.can_edit_card(p_card uuid)
returns boolean language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from field.time_card c
    where c.id = p_card
      and c.status <> 'sent_to_payroll'
      and (
        field.is_office()
        or (c.foreman_email = field.current_email() and c.status in ('draft','rejected'))
      )
  ) and field.is_member()
$$;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------
create or replace function field.touch_updated_at()
returns trigger language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end $$;

create or replace function field.audit()
returns trigger language plpgsql security definer
set search_path = ''
as $$
declare
  v_before jsonb := case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end;
  v_after  jsonb := case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end;
  v_row    jsonb := coalesce(v_after, v_before);
  v_card   uuid;
begin
  if tg_op = 'UPDATE' and (v_before - 'updated_at') = (v_after - 'updated_at') then
    return null;
  end if;
  if tg_table_name = 'time_card' then
    v_card := (v_row ->> 'id')::uuid;
  elsif v_row ? 'card_id' then
    v_card := (v_row ->> 'card_id')::uuid;
  end if;
  -- payroll file bodies are large and already stored on the batch row
  if tg_table_name = 'payroll_batch' then
    v_before := v_before - 'file_body' - 'rows';
    v_after  := v_after  - 'file_body' - 'rows';
  end if;
  insert into field.audit_log (actor, table_name, row_id, card_id, action, before, after)
  values (
    coalesce(nullif(field.current_email(), ''), current_user),
    tg_table_name,
    coalesce(v_row ->> 'id', v_row ->> 'email', v_row ->> 'key'),
    v_card,
    lower(tg_op),
    v_before,
    v_after
  );
  return null;
end $$;

-- Status may only change through the workflow functions below.
create or replace function field.guard_time_card()
returns trigger language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if coalesce(current_setting('field.workflow', true), '') <> 'on' then
      new.status := 'draft';
      new.submitted_at := null; new.submitted_by := null;
      new.approved_at := null;  new.approved_by := null;
      new.rejected_at := null;  new.rejected_by := null; new.reject_reason := null;
      new.payroll_batch_id := null; new.sent_to_payroll_at := null;
    end if;
    new.created_by := coalesce(nullif(field.current_email(), ''), new.created_by);
    return new;
  end if;

  if coalesce(current_setting('field.workflow', true), '') <> 'on' then
    if new.status is distinct from old.status
       or new.submitted_at is distinct from old.submitted_at
       or new.approved_at is distinct from old.approved_at
       or new.approved_by is distinct from old.approved_by
       or new.rejected_at is distinct from old.rejected_at
       or new.payroll_batch_id is distinct from old.payroll_batch_id
       or new.sent_to_payroll_at is distinct from old.sent_to_payroll_at then
      raise exception 'Card status can only be changed with Submit, Approve, Reject or Revise.';
    end if;
    if new.foreman_email is distinct from old.foreman_email and not field.is_office() then
      raise exception 'Only the office can reassign a card to another foreman.';
    end if;
  end if;
  return new;
end $$;

-- Editing hours on an approved card clears the approval (setting: clear_approval_on_edit).
create or replace function field.hours_changed()
returns trigger language plpgsql security definer
set search_path = ''
as $$
declare
  v_card uuid := coalesce(new.card_id, old.card_id);
begin
  if field.setting_bool('clear_approval_on_edit', true) then
    perform set_config('field.workflow', 'on', true);
    update field.time_card
       set status = 'submitted', approved_at = null, approved_by = null
     where id = v_card and status = 'approved';
    perform set_config('field.workflow', '', true);
  end if;
  return null;
end $$;

create trigger time_card_guard before insert or update on field.time_card
  for each row execute function field.guard_time_card();

create trigger card_hours_clear_approval after insert or update or delete on field.card_hours
  for each row execute function field.hours_changed();

do $$
declare t text;
begin
  foreach t in array array[
    'app_user','pay_class','employee','equipment','vendor','material','cost_code','hour_code',
    'setting','signoff_question','time_card','card_cost_code','card_employee','card_equipment',
    'card_hours','card_material','card_signoff'
  ] loop
    execute format('create trigger %I before update on field.%I for each row execute function field.touch_updated_at()', t || '_touch', t);
  end loop;

  foreach t in array array[
    'app_user','pay_class','employee','equipment','vendor','material','cost_code','hour_code',
    'setting','signoff_question','payroll_batch','time_card','card_cost_code','card_employee',
    'card_equipment','card_hours','card_material','card_photo','card_signoff'
  ] loop
    execute format('create trigger %I after insert or update or delete on field.%I for each row execute function field.audit()', t || '_audit', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'app_user','pay_class','employee','equipment','vendor','material','cost_code','hour_code',
    'setting','signoff_question','payroll_batch','time_card','card_cost_code','card_employee',
    'card_equipment','card_hours','card_material','card_photo','card_signoff','audit_log'
  ] loop
    execute format('alter table field.%I enable row level security', t);
    execute format('alter table field.%I force row level security', t);
  end loop;

  -- reference tables: any active user reads, admins write
  foreach t in array array[
    'pay_class','employee','equipment','vendor','material','cost_code','hour_code','setting','signoff_question'
  ] loop
    execute format('create policy %I on field.%I for select to authenticated using ((select field.is_member()))', t || '_read', t);
    execute format('create policy %I on field.%I for insert to authenticated with check ((select field.is_admin()))', t || '_admin_ins', t);
    execute format('create policy %I on field.%I for update to authenticated using ((select field.is_admin())) with check ((select field.is_admin()))', t || '_admin_upd', t);
    execute format('create policy %I on field.%I for delete to authenticated using ((select field.is_admin()))', t || '_admin_del', t);
  end loop;

  -- card child tables: follow the card
  foreach t in array array[
    'card_cost_code','card_employee','card_equipment','card_hours','card_material','card_photo','card_signoff'
  ] loop
    execute format('create policy %I on field.%I for select to authenticated using (field.can_view_card(card_id))', t || '_read', t);
    execute format('create policy %I on field.%I for insert to authenticated with check (field.can_edit_card(card_id))', t || '_ins', t);
    execute format('create policy %I on field.%I for update to authenticated using (field.can_edit_card(card_id)) with check (field.can_edit_card(card_id))', t || '_upd', t);
    execute format('create policy %I on field.%I for delete to authenticated using (field.can_edit_card(card_id))', t || '_del', t);
  end loop;
end $$;

create policy app_user_read on field.app_user for select to authenticated
  using (email = (select field.current_email()) or (select field.is_office()));
create policy app_user_admin_ins on field.app_user for insert to authenticated with check ((select field.is_admin()));
create policy app_user_admin_upd on field.app_user for update to authenticated
  using ((select field.is_admin())) with check ((select field.is_admin()));
create policy app_user_admin_del on field.app_user for delete to authenticated using ((select field.is_admin()));

create policy time_card_read on field.time_card for select to authenticated
  using ((select field.is_office()) or (foreman_email = (select field.current_email()) and (select field.is_member())));
create policy time_card_ins on field.time_card for insert to authenticated
  with check (
    (select field.is_member())
    and (foreman_email = (select field.current_email()) or (select field.is_office()))
  );
create policy time_card_upd on field.time_card for update to authenticated
  using (field.can_edit_card(id)) with check ((select field.is_member()));
create policy time_card_del on field.time_card for delete to authenticated
  using (
    status = 'draft'
    and ((foreman_email = (select field.current_email()) and (select field.is_member())) or (select field.is_admin()))
  );

create policy payroll_batch_read on field.payroll_batch for select to authenticated using ((select field.is_office()));

create policy audit_log_read on field.audit_log for select to authenticated
  using ((select field.is_office()) or (card_id is not null and field.can_view_card(card_id)));

-- ---------------------------------------------------------------------------
-- Grants (RLS decides rows; anon gets nothing)
-- ---------------------------------------------------------------------------
grant select, insert, update, delete on all tables in schema field to authenticated;
revoke insert, update, delete on field.audit_log, field.payroll_batch from authenticated;
grant all on all tables in schema field to service_role;
revoke all on all tables in schema field from anon;
