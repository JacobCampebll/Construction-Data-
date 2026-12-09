-- Lists filled from the accounting system (Viewpoint) later, with CSV import as the fallback.
--
-- Adds:
--   field.department         new reference list (payroll departments)
--   field.employee.department_id
--   synced_at on employee, pay_class, department, equipment, vendor
--   field.sync_run           one row per sync run, with counts and problems
--   field.audit()            replaced: an update that only moves synced_at (a sync confirming an
--                            unchanged row) is not logged, the same way updated_at is ignored
--
-- Only field.* objects are created or altered. Nothing is dropped, deleted or updated.

-- ---------------------------------------------------------------------------
-- Departments
-- ---------------------------------------------------------------------------
create table field.department (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,
  description text not null,
  active      boolean not null default true,
  source      text not null default 'manual' check (source in ('manual','csv','viewpoint','heavyjob','heavybid','hcss_api','test')),
  external_id text,
  synced_at   timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (source, external_id)
);
comment on table field.department is 'Payroll departments. Filled by CSV import now and by the Viewpoint list sync later.';

alter table field.employee add column department_id uuid references field.department(id) on delete set null;
create index employee_department_idx on field.employee (department_id);
comment on column field.employee.department_id is 'Payroll department.';

-- ---------------------------------------------------------------------------
-- Last-synced time on every list that a sync can fill
-- ---------------------------------------------------------------------------
alter table field.employee  add column synced_at timestamptz;
alter table field.pay_class add column synced_at timestamptz;
alter table field.equipment add column synced_at timestamptz;
alter table field.vendor    add column synced_at timestamptz;

do $$
declare t text;
begin
  foreach t in array array['department','employee','pay_class','equipment','vendor'] loop
    execute format($c$comment on column field.%I.source is 'Where the row came from: manual, csv, viewpoint, test, ...'$c$, t);
    execute format($c$comment on column field.%I.external_id is 'Key of the row in its source system. For Viewpoint: company and key, for example 1:1042.'$c$, t);
    execute format($c$comment on column field.%I.synced_at is 'When a list sync last confirmed this row. Null for rows entered by hand or by CSV.'$c$, t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Sync run log
-- ---------------------------------------------------------------------------
create table field.sync_run (
  id          uuid primary key default gen_random_uuid(),
  source      text not null check (source in ('viewpoint','csv','test')),
  entities    text[] not null,
  dry_run     boolean not null default false,
  status      text not null default 'running' check (status in ('running','ok','partial','failed')),
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  started_by  text default field.current_email(),
  counts      jsonb not null default '{}'::jsonb,
  issues      jsonb not null default '[]'::jsonb,
  error       text
);
create index sync_run_started_idx on field.sync_run (started_at desc);
comment on table field.sync_run is 'One row per list sync run: what was synced, counts of added, changed and deactivated rows, and any problems.';
comment on column field.sync_run.counts is 'Per list: {"employee": {"added": 0, "changed": 0, "unchanged": 0, "deactivated": 0, "skipped": 0}, ...}';
comment on column field.sync_run.issues is 'Rows that could not be applied, with the reason.';

-- ---------------------------------------------------------------------------
-- Triggers and row level security
-- ---------------------------------------------------------------------------
create trigger department_touch before update on field.department
  for each row execute function field.touch_updated_at();
create trigger department_audit after insert or update or delete on field.department
  for each row execute function field.audit();
create trigger sync_run_audit after insert or update or delete on field.sync_run
  for each row execute function field.audit();

alter table field.department enable row level security;
alter table field.department force row level security;
create policy department_read on field.department for select to authenticated using ((select field.is_member()));
create policy department_admin_ins on field.department for insert to authenticated with check ((select field.is_admin()));
create policy department_admin_upd on field.department for update to authenticated
  using ((select field.is_admin())) with check ((select field.is_admin()));
create policy department_admin_del on field.department for delete to authenticated using ((select field.is_admin()));

-- Office reads the log; only admins start or finish a run. Runs are never deleted from the app.
alter table field.sync_run enable row level security;
alter table field.sync_run force row level security;
create policy sync_run_read on field.sync_run for select to authenticated using ((select field.is_office()));
create policy sync_run_admin_ins on field.sync_run for insert to authenticated with check ((select field.is_admin()));
create policy sync_run_admin_upd on field.sync_run for update to authenticated
  using ((select field.is_admin())) with check ((select field.is_admin()));

grant select, insert, update, delete on field.department to authenticated;
grant select, insert, update on field.sync_run to authenticated;
grant all on field.department, field.sync_run to service_role;

-- ---------------------------------------------------------------------------
-- Audit: ignore updates that only move synced_at. Otherwise the same as before.
-- ---------------------------------------------------------------------------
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
  if tg_op = 'UPDATE' and (v_before - 'updated_at' - 'synced_at') = (v_after - 'updated_at' - 'synced_at') then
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
