-- APPLIED 2026-12-10 on knaeexnlyfjgpowihcel through the SQL editor, in file order, after approval.
-- Not recorded in supabase_migrations.schema_migrations: do not re-push (see docs/whiteboard-migrations.md).
--
-- Field time cards: the five held setup items from the HeavyJob layout work.
--   I4  Setup Filters                 field.filter_group, field.filter_group_item (new)
--   I7  Labor Rate Sets per job       field.rate_set, field.rate_set_rate, field.rate_set_job (new)
--   I11 Workers' Comp effective date  field.workers_comp.effective_date (new column)
--   I16 Non-Work Hour Code flags      field.hour_code.affects_* and applies_to_equipment (new columns)
--   G5  Quantities 2-week targets     field.cost_code.two_week_target_qty / _hours (new columns)
--
-- Additive only: no drop, no rename, no type change, no constraint removed, no data rewritten.
-- Schema field only. RLS on every new table; policies are for authenticated only; no anon grant.

begin;

-- ---------------------------------------------------------------------------
-- I4 Setup Filters: named lists of values (jobs, cost codes, employees, equipment)
-- that report and page filters can offer as one pick.
-- ---------------------------------------------------------------------------
create table field.filter_group (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  applies_to  text not null check (applies_to in ('job','cost_code','employee','equipment','pay_class','report')),
  description text,
  active      boolean not null default true,
  sort        int not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (applies_to, name)
);
comment on table field.filter_group is 'Setup → Filters: a named set of values (for example "District 7 jobs") offered as one choice in report and page filters.';

create table field.filter_group_item (
  id         uuid primary key default gen_random_uuid(),
  group_id   uuid not null references field.filter_group(id) on delete cascade,
  value      text not null,
  label      text,
  sort       int not null default 0,
  created_at timestamptz not null default now(),
  unique (group_id, value)
);
create index on field.filter_group_item (group_id);
comment on table field.filter_group_item is 'One value in a filter group: a job number, cost code, employee number, equipment number or pay class code, by applies_to.';

-- ---------------------------------------------------------------------------
-- I7 Labor Rate Sets: a named set of pay class / equipment rates (a job scale)
-- assigned to jobs. Jobs with no set keep using the global rates.
-- ---------------------------------------------------------------------------
create table field.rate_set (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  description text,
  active      boolean not null default true,
  source      text not null default 'manual' check (source in ('manual','csv','viewpoint','heavyjob','heavybid','hcss_api','test')),
  external_id text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (source, external_id)
);
comment on table field.rate_set is 'Labor rate set (job scale, for example a prevailing wage scale). Assigned to jobs in rate_set_job.';

create table field.rate_set_rate (
  id             uuid primary key default gen_random_uuid(),
  rate_set_id    uuid not null references field.rate_set(id) on delete cascade,
  kind           text not null check (kind in ('pay_class','equipment')),
  pay_class_id   uuid references field.pay_class(id) on delete cascade,
  equipment_id   uuid references field.equipment(id) on delete cascade,
  effective_from date not null default date '2000-01-01',
  rate           numeric(10,2) not null check (rate >= 0),
  ot_rate        numeric(10,2) check (ot_rate >= 0),
  fringe         numeric(10,2) check (fringe >= 0),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check ((kind = 'pay_class' and pay_class_id is not null and equipment_id is null)
      or (kind = 'equipment' and equipment_id is not null and pay_class_id is null))
);
create unique index rate_set_rate_uniq on field.rate_set_rate (rate_set_id, kind, coalesce(pay_class_id, equipment_id), effective_from);
comment on table field.rate_set_rate is 'Rates inside a rate set, by pay class or equipment, with a start date. Dollar amounts: office only.';

create table field.rate_set_job (
  job_number     text not null,
  rate_set_id    uuid not null references field.rate_set(id) on delete cascade,
  effective_from date not null default date '2000-01-01',
  created_at     timestamptz not null default now(),
  primary key (job_number, effective_from)
);
create index on field.rate_set_job (rate_set_id);
comment on table field.rate_set_job is 'Which rate set a job uses from a date on. No row = global rates.';

-- ---------------------------------------------------------------------------
-- I11 Workers' Comp effective date
-- ---------------------------------------------------------------------------
alter table field.workers_comp add column if not exists effective_date date;
comment on column field.workers_comp.effective_date is 'Date this workers comp rate takes effect. Null = in effect for all dates.';

-- ---------------------------------------------------------------------------
-- I16 Non-Work Hour Codes: what hours on the code count toward
-- ---------------------------------------------------------------------------
alter table field.hour_code
  add column if not exists affects_labor_cost   boolean not null default false,
  add column if not exists affects_total_hours  boolean not null default true,
  add column if not exists affects_approvals    boolean not null default true,
  add column if not exists affects_overtime     boolean not null default false,
  add column if not exists affects_productivity boolean not null default false,
  add column if not exists applies_to_equipment boolean not null default false;
comment on column field.hour_code.affects_labor_cost   is 'Hours on this code are costed as labor.';
comment on column field.hour_code.affects_total_hours  is 'Hours on this code count in card and report hour totals.';
comment on column field.hour_code.affects_approvals    is 'Hours on this code need the normal card approval.';
comment on column field.hour_code.affects_overtime     is 'Hours on this code count toward the weekly overtime threshold.';
comment on column field.hour_code.affects_productivity is 'Hours on this code count in hours-per-unit productivity.';
comment on column field.hour_code.applies_to_equipment is 'The code can be used on equipment rows (for example Down, Standby).';

-- ---------------------------------------------------------------------------
-- G5 Quantities 2-week look-ahead targets per job cost code
-- ---------------------------------------------------------------------------
alter table field.cost_code
  add column if not exists two_week_target_qty   numeric(14,3) check (two_week_target_qty >= 0),
  add column if not exists two_week_target_hours numeric(12,2) check (two_week_target_hours >= 0);
comment on column field.cost_code.two_week_target_qty   is 'Quantity planned for the next two weeks (Quantities → Progress and Planning).';
comment on column field.cost_code.two_week_target_hours is 'Labor hours planned for the next two weeks.';

-- ---------------------------------------------------------------------------
-- Triggers, RLS, grants (same pattern as the existing setup tables)
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['filter_group','rate_set','rate_set_rate'] loop
    execute format('create trigger %I before update on field.%I for each row execute function field.touch_updated_at()', t || '_touch', t);
  end loop;
  foreach t in array array['filter_group','filter_group_item','rate_set','rate_set_rate','rate_set_job'] loop
    execute format('create trigger %I after insert or update or delete on field.%I for each row execute function field.audit()', t || '_audit', t);
    execute format('alter table field.%I enable row level security', t);
    execute format('alter table field.%I force row level security', t);
  end loop;

  -- Filters: every member reads, admin writes.
  foreach t in array array['filter_group','filter_group_item'] loop
    execute format('create policy %I on field.%I for select to authenticated using ((select field.is_member()))', t || '_read', t);
    execute format('create policy %I on field.%I for insert to authenticated with check ((select field.is_admin()))', t || '_admin_ins', t);
    execute format('create policy %I on field.%I for update to authenticated using ((select field.is_admin())) with check ((select field.is_admin()))', t || '_admin_upd', t);
    execute format('create policy %I on field.%I for delete to authenticated using ((select field.is_admin()))', t || '_admin_del', t);
  end loop;

  -- Rate sets carry dollars: office reads, admin writes (same as the existing rate tables).
  foreach t in array array['rate_set','rate_set_rate','rate_set_job'] loop
    execute format('create policy %I on field.%I for select to authenticated using ((select field.is_office()))', t || '_read', t);
    execute format('create policy %I on field.%I for insert to authenticated with check ((select field.is_admin()))', t || '_admin_ins', t);
    execute format('create policy %I on field.%I for update to authenticated using ((select field.is_admin())) with check ((select field.is_admin()))', t || '_admin_upd', t);
    execute format('create policy %I on field.%I for delete to authenticated using ((select field.is_admin()))', t || '_admin_del', t);
  end loop;
end $$;

grant select, insert, update, delete on field.filter_group, field.filter_group_item, field.rate_set, field.rate_set_rate, field.rate_set_job to authenticated;
grant all on field.filter_group, field.filter_group_item, field.rate_set, field.rate_set_rate, field.rate_set_job to service_role;

commit;
