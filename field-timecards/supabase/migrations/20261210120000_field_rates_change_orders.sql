-- Field time cards: cost rates, workers comp, cost adjustments, T&M rate sheets and change orders.
--
-- Dollar amounts live only in tables and views the office can read. Foremen never see a rate.
-- Admins keep the rates (Setup → Rates). The office creates change orders; foremen charge
-- hours, equipment, materials and subs to an open change order from the time card.

-- ---------------------------------------------------------------------------
-- Helper: policies for an office-read, admin-write rate table
-- ---------------------------------------------------------------------------
create or replace function field._rate_table_policies(t text) returns void language plpgsql as $$
begin
  execute format('create trigger %I before update on field.%I for each row execute function field.touch_updated_at()', t || '_touch', t);
  execute format('create trigger %I after insert or update or delete on field.%I for each row execute function field.audit()', t || '_audit', t);
  execute format('alter table field.%I enable row level security', t);
  execute format('alter table field.%I force row level security', t);
  execute format('create policy %I on field.%I for select to authenticated using ((select field.is_office()))', t || '_read', t);
  execute format('create policy %I on field.%I for insert to authenticated with check ((select field.is_admin()))', t || '_ins', t);
  execute format('create policy %I on field.%I for update to authenticated using ((select field.is_admin())) with check ((select field.is_admin()))', t || '_upd', t);
  execute format('create policy %I on field.%I for delete to authenticated using ((select field.is_admin()))', t || '_del', t);
  execute format('grant select, insert, update, delete on field.%I to authenticated', t);
  execute format('grant all on field.%I to service_role', t);
  execute format('revoke all on field.%I from anon', t);
end $$;

-- ---------------------------------------------------------------------------
-- Labor cost rates
-- ---------------------------------------------------------------------------
create table field.pay_class_rate (
  id             uuid primary key default gen_random_uuid(),
  pay_class_id   uuid not null references field.pay_class(id) on delete cascade,
  effective_from date not null default date '2000-01-01',
  hourly_rate    numeric(10,2) not null check (hourly_rate >= 0),
  note           text,
  source         text not null default 'manual' check (source in ('manual','csv','viewpoint','heavyjob','heavybid','hcss_api','test')),
  external_id    text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (pay_class_id, effective_from),
  unique (source, external_id)
);
comment on table field.pay_class_rate is 'Hourly wage by pay class, from a start date. Used for labor cost when an employee has no rate of their own.';

create table field.employee_rate (
  id             uuid primary key default gen_random_uuid(),
  employee_id    uuid not null references field.employee(id) on delete cascade,
  effective_from date not null default date '2000-01-01',
  hourly_rate    numeric(10,2) not null check (hourly_rate >= 0),
  note           text,
  source         text not null default 'manual' check (source in ('manual','csv','viewpoint','heavyjob','heavybid','hcss_api','test')),
  external_id    text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (employee_id, effective_from),
  unique (source, external_id)
);
comment on table field.employee_rate is 'Hourly wage for one employee, from a start date. Overrides the pay class rate.';

-- ---------------------------------------------------------------------------
-- Equipment: one hourly rate per unit. Moved off field.equipment so foremen cannot read it.
-- ---------------------------------------------------------------------------
create table field.equipment_rate (
  id           uuid primary key default gen_random_uuid(),
  equipment_id uuid not null unique references field.equipment(id) on delete cascade,
  hourly_rate  numeric(10,2) not null check (hourly_rate >= 0),
  note         text,
  source       text not null default 'manual' check (source in ('manual','csv','viewpoint','heavyjob','heavybid','hcss_api','test')),
  external_id  text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (source, external_id)
);
comment on table field.equipment_rate is 'The one hourly rate for each piece of equipment. Used for equipment cost and, when a T&M sheet has no rate for the unit, for T&M pricing.';

insert into field.equipment_rate (equipment_id, hourly_rate, source, external_id)
select id, hourly_rate, source, external_id from field.equipment where hourly_rate is not null;
alter table field.equipment drop column hourly_rate;

-- ---------------------------------------------------------------------------
-- Workers comp classes (rate per $100 of wages), assigned to pay classes
-- ---------------------------------------------------------------------------
create table field.workers_comp (
  id           uuid primary key default gen_random_uuid(),
  code         text not null unique,
  description  text not null,
  rate_per_100 numeric(8,4) not null check (rate_per_100 >= 0),
  active       boolean not null default true,
  source       text not null default 'manual' check (source in ('manual','csv','viewpoint','heavyjob','heavybid','hcss_api','test')),
  external_id  text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (source, external_id)
);
comment on table field.workers_comp is 'Workers comp class codes and their rate per $100 of wages.';

alter table field.pay_class add column workers_comp_id uuid references field.workers_comp(id) on delete set null;
create index on field.pay_class (workers_comp_id);
comment on column field.pay_class.workers_comp_id is 'Workers comp class for this craft. The rate itself is office-only, in field.workers_comp.';

-- ---------------------------------------------------------------------------
-- Cost adjustments: burden added on top of wages or equipment cost
-- ---------------------------------------------------------------------------
create table field.cost_adjustment (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  applies_to  text not null check (applies_to in ('labor','equipment')),
  method      text not null check (method in ('percent','per_hour')),
  amount      numeric(10,4) not null,
  active      boolean not null default true,
  sort        int not null default 0,
  source      text not null default 'manual' check (source in ('manual','csv','viewpoint','heavyjob','heavybid','hcss_api','test')),
  external_id text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (source, external_id)
);
comment on table field.cost_adjustment is 'Added cost on labor or equipment: a percent of the base cost (payroll taxes, insurance) or an amount per hour (small tools, fuel).';

-- ---------------------------------------------------------------------------
-- T&M rate sheets
-- ---------------------------------------------------------------------------
create table field.tm_rate_sheet (
  id                   uuid primary key default gen_random_uuid(),
  name                 text not null unique,
  labor_markup_pct     numeric(6,2) not null default 0,
  equipment_markup_pct numeric(6,2) not null default 0,
  material_markup_pct  numeric(6,2) not null default 0,
  sub_markup_pct       numeric(6,2) not null default 0,
  is_default           boolean not null default false,
  note                 text,
  active               boolean not null default true,
  source               text not null default 'manual' check (source in ('manual','csv','viewpoint','heavyjob','heavybid','hcss_api','test')),
  external_id          text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (source, external_id)
);
create unique index tm_rate_sheet_one_default on field.tm_rate_sheet (is_default) where is_default;
comment on table field.tm_rate_sheet is 'A set of T&M billing rates with markups. A change order uses its own sheet, or the default sheet.';

create table field.tm_labor_rate (
  id           uuid primary key default gen_random_uuid(),
  sheet_id     uuid not null references field.tm_rate_sheet(id) on delete cascade,
  pay_class_id uuid not null references field.pay_class(id) on delete cascade,
  hourly_rate  numeric(10,2) not null check (hourly_rate >= 0),
  source       text not null default 'manual' check (source in ('manual','csv','viewpoint','heavyjob','heavybid','hcss_api','test')),
  external_id  text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (sheet_id, pay_class_id),
  unique (source, external_id)
);
comment on table field.tm_labor_rate is 'T&M billing rate per hour for a pay class on a rate sheet.';

create table field.tm_equipment_rate (
  id           uuid primary key default gen_random_uuid(),
  sheet_id     uuid not null references field.tm_rate_sheet(id) on delete cascade,
  equipment_id uuid not null references field.equipment(id) on delete cascade,
  hourly_rate  numeric(10,2) not null check (hourly_rate >= 0),
  source       text not null default 'manual' check (source in ('manual','csv','viewpoint','heavyjob','heavybid','hcss_api','test')),
  external_id  text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (sheet_id, equipment_id),
  unique (source, external_id)
);
comment on table field.tm_equipment_rate is 'T&M billing rate per hour for a piece of equipment on a rate sheet. Without one, the equipment rate is used.';

select field._rate_table_policies(t) from unnest(array[
  'pay_class_rate','employee_rate','equipment_rate','workers_comp','cost_adjustment','tm_rate_sheet','tm_labor_rate','tm_equipment_rate'
]) t;
create index on field.employee_rate (employee_id);
create index on field.tm_labor_rate (pay_class_id);
create index on field.tm_equipment_rate (equipment_id);

-- ---------------------------------------------------------------------------
-- Change orders (T&M extra work)
-- ---------------------------------------------------------------------------
create table field.change_order (
  id           uuid primary key default gen_random_uuid(),
  job_number   text not null,
  co_number    text not null check (co_number <> ''),
  title        text not null check (title <> ''),
  description  text,
  customer_ref text,
  status       text not null default 'open' check (status in ('open','closed','void')),
  tm_sheet_id  uuid references field.tm_rate_sheet(id) on delete set null,
  created_by   text default field.current_email(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (job_number, co_number)
);
create index on field.change_order (tm_sheet_id);
comment on table field.change_order is 'T&M extra work on a job. Foremen charge time card columns, materials and subs to an open change order; the office prices it.';

create trigger change_order_touch before update on field.change_order for each row execute function field.touch_updated_at();
create trigger change_order_audit after insert or update or delete on field.change_order for each row execute function field.audit();
alter table field.change_order enable row level security;
alter table field.change_order force row level security;
create policy change_order_read on field.change_order for select to authenticated using ((select field.is_member()));
create policy change_order_ins on field.change_order for insert to authenticated with check ((select field.is_office()));
create policy change_order_upd on field.change_order for update to authenticated using ((select field.is_office())) with check ((select field.is_office()));
create policy change_order_del on field.change_order for delete to authenticated using ((select field.is_office()));
grant select, insert, update, delete on field.change_order to authenticated;
grant all on field.change_order to service_role;
revoke all on field.change_order from anon;

-- Time card columns, materials and subs can be charged to a change order.
alter table field.card_cost_code add column change_order_id uuid references field.change_order(id);
alter table field.card_material  add column change_order_id uuid references field.change_order(id);
alter table field.card_sub       add column change_order_id uuid references field.change_order(id);
create index on field.card_cost_code (change_order_id);
create index on field.card_material (change_order_id);
create index on field.card_sub (change_order_id);
comment on column field.card_cost_code.change_order_id is 'Set when the hours in this column are extra work on a change order.';
comment on column field.card_material.change_order_id is 'Set when this material is for a change order. A material on a change order column belongs to it as well.';
comment on column field.card_sub.change_order_id is 'Set when this sub work is for a change order. A sub line on a change order column belongs to it as well.';

-- The same cost code may now appear twice on a card: once for base work and once for a change order.
alter table field.card_cost_code drop constraint card_cost_code_card_id_code_key;
alter table field.card_cost_code add constraint card_cost_code_card_code_co_key unique nulls not distinct (card_id, code, change_order_id);

-- A change order must be on the card's job, and open, when something is charged to it.
create or replace function field.check_change_order() returns trigger
language plpgsql security definer set search_path = '' as $$
declare co field.change_order; v_job text;
begin
  if new.change_order_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.change_order_id is not distinct from old.change_order_id then return new; end if;
  select * into co from field.change_order where id = new.change_order_id;
  select job_number into v_job from field.time_card where id = new.card_id;
  if co.job_number is distinct from v_job then raise exception 'That change order is for job %, not this card''s job.', co.job_number; end if;
  if co.status <> 'open' and not field.is_office() then raise exception 'Change order % is %. Ask the office.', co.co_number, co.status; end if;
  return new;
end $$;
revoke all on function field.check_change_order() from public, anon;

create trigger card_cost_code_co_check before insert or update on field.card_cost_code for each row execute function field.check_change_order();
create trigger card_material_co_check  before insert or update on field.card_material  for each row execute function field.check_change_order();
create trigger card_sub_co_check       before insert or update on field.card_sub       for each row execute function field.check_change_order();

-- Office pricing on a change order: unit prices for its materials and subs, and extra lines.
create table field.co_price (
  id              uuid primary key default gen_random_uuid(),
  change_order_id uuid not null references field.change_order(id) on delete cascade,
  source_table    text not null check (source_table in ('card_material','card_sub','extra')),
  source_id       uuid,
  line_type       text not null default 'other' check (line_type in ('labor','equipment','material','sub','other')),
  work_date       date,
  description     text,
  quantity        numeric(14,3),
  unit            text,
  unit_price      numeric(12,4),
  amount          numeric(14,2),
  note            text,
  created_by      text default field.current_email(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check ((source_table = 'extra') = (source_id is null))
);
create unique index co_price_source_uq on field.co_price (source_table, source_id) where source_id is not null;
create index on field.co_price (change_order_id);
comment on table field.co_price is 'Office prices on a change order: a unit price or lump sum for a material or sub line from a time card, or an extra line (rental, permit, overtime premium).';

create trigger co_price_touch before update on field.co_price for each row execute function field.touch_updated_at();
create trigger co_price_audit after insert or update or delete on field.co_price for each row execute function field.audit();
alter table field.co_price enable row level security;
alter table field.co_price force row level security;
create policy co_price_read on field.co_price for select to authenticated using ((select field.is_office()));
create policy co_price_ins on field.co_price for insert to authenticated with check ((select field.is_office()));
create policy co_price_upd on field.co_price for update to authenticated using ((select field.is_office())) with check ((select field.is_office()));
create policy co_price_del on field.co_price for delete to authenticated using ((select field.is_office()));
grant select, insert, update, delete on field.co_price to authenticated;
grant all on field.co_price to service_role;
revoke all on field.co_price from anon;

-- Copying a card keeps change order columns while the change order is still open.
create or replace function field.copy_card(
  p_source uuid, p_work_date date, p_job_number text default null, p_shift smallint default null, p_include_hours boolean default false
) returns uuid language plpgsql security definer
set search_path = ''
as $$
declare
  s field.time_card;
  v_new uuid;
  v_me text := field.current_email();
  v_name text;
begin
  select * into s from field.time_card where id = p_source;
  if not found or not field.can_view_card(p_source) then raise exception 'Card not found.'; end if;
  select display_name into v_name from field.app_user where email = v_me;

  insert into field.time_card (job_number, job_name, work_date, shift, foreman_email, foreman_name, copied_from, created_by)
  values (
    coalesce(p_job_number, s.job_number),
    case when p_job_number is null or p_job_number = s.job_number then s.job_name end,
    p_work_date,
    coalesce(p_shift, s.shift),
    case when field.is_office() then s.foreman_email else v_me end,
    case when field.is_office() then s.foreman_name else v_name end,
    s.id,
    v_me
  ) returning id into v_new;

  insert into field.card_cost_code (card_id, cost_code_id, hour_code_id, code, description, unit, sort, change_order_id)
  select v_new, cc.cost_code_id, cc.hour_code_id, cc.code, cc.description, cc.unit, cc.sort, cc.change_order_id
  from field.card_cost_code cc
  left join field.change_order co on co.id = cc.change_order_id
  where cc.card_id = p_source
    and (cc.change_order_id is null
         or (co.status = 'open' and co.job_number = coalesce(p_job_number, s.job_number)));

  insert into field.card_employee (card_id, employee_id, pay_class_id, sort)
  select v_new, e.employee_id, e.pay_class_id, e.sort
  from field.card_employee e where e.card_id = p_source;

  insert into field.card_equipment (card_id, equipment_id, operator_employee_id, sort)
  select v_new, q.equipment_id, q.operator_employee_id, q.sort
  from field.card_equipment q where q.card_id = p_source;

  if p_include_hours then
    insert into field.card_hours (card_id, card_cost_code_id, card_employee_id, card_equipment_id, hours)
    select v_new, ncc.id, nce.id, nq.id, h.hours
    from field.card_hours h
    join field.card_cost_code occ on occ.id = h.card_cost_code_id
    join field.card_cost_code ncc on ncc.card_id = v_new and ncc.code = occ.code
                                 and ncc.change_order_id is not distinct from occ.change_order_id
    left join field.card_employee oce on oce.id = h.card_employee_id
    left join field.card_employee nce on nce.card_id = v_new and nce.employee_id = oce.employee_id
    left join field.card_equipment oq on oq.id = h.card_equipment_id
    left join field.card_equipment nq on nq.card_id = v_new and nq.equipment_id = oq.equipment_id
    where h.card_id = p_source;
  end if;

  return v_new;
end $$;

-- ---------------------------------------------------------------------------
-- Cost views (office only)
-- ---------------------------------------------------------------------------
-- Every hours entry with its cost: base rate, workers comp and adjustments.
create or replace view field.v_hours_cost with (security_invoker = true) as
with adj as (
  select applies_to,
         coalesce(sum(amount) filter (where method = 'percent'), 0) as pct,
         coalesce(sum(amount) filter (where method = 'per_hour'), 0) as per_hour
  from field.cost_adjustment where active group by applies_to
),
lines as (
  select h.id, c.id as card_id, c.job_number, c.job_name, c.work_date, c.foreman_name, c.status,
         case when h.card_employee_id is not null then 'employee' else 'equipment' end as row_type,
         cc.code as cost_code, cc.description as cost_code_description, cc.change_order_id,
         e.id as employee_id, e.employee_no, e.last_name || ', ' || e.first_name as employee_name, pc.code as pay_class,
         q.id as equipment_id, q.equipment_no, q.description as equipment_description,
         h.hours,
         case when h.card_employee_id is not null
              then coalesce(er.hourly_rate, pr.hourly_rate)
              else eqr.hourly_rate end as rate,
         case when h.card_employee_id is not null then wc.rate_per_100 end as wc_rate_per_100
  from field.card_hours h
  join field.time_card c on c.id = h.card_id
  join field.card_cost_code cc on cc.id = h.card_cost_code_id
  left join field.card_employee ce on ce.id = h.card_employee_id
  left join field.employee e on e.id = ce.employee_id
  left join field.pay_class pc on pc.id = coalesce(ce.pay_class_id, e.pay_class_id)
  left join field.workers_comp wc on wc.id = pc.workers_comp_id and wc.active
  left join lateral (select r.hourly_rate from field.employee_rate r
                     where r.employee_id = e.id and r.effective_from <= c.work_date
                     order by r.effective_from desc limit 1) er on true
  left join lateral (select r.hourly_rate from field.pay_class_rate r
                     where r.pay_class_id = pc.id and r.effective_from <= c.work_date
                     order by r.effective_from desc limit 1) pr on true
  left join field.card_equipment ceq on ceq.id = h.card_equipment_id
  left join field.equipment q on q.id = ceq.equipment_id
  left join field.equipment_rate eqr on eqr.equipment_id = q.id
  where h.hours > 0 and (select field.is_office())
)
select l.*,
       round(l.hours * l.rate, 2) as base_cost,
       round(coalesce(l.hours * l.rate * l.wc_rate_per_100 / 100, 0), 2) as wc_cost,
       round(coalesce(l.hours * l.rate * a.pct / 100, 0) + l.hours * coalesce(a.per_hour, 0), 2) as adj_cost,
       round(coalesce(l.hours * l.rate, 0)
             + coalesce(l.hours * l.rate * l.wc_rate_per_100 / 100, 0)
             + coalesce(l.hours * l.rate * a.pct / 100, 0) + l.hours * coalesce(a.per_hour, 0), 2) as total_cost,
       l.rate is null as rate_missing
from lines l
left join adj a on a.applies_to = case when l.row_type = 'employee' then 'labor' else 'equipment' end;
comment on view field.v_hours_cost is 'Office only. Each hours entry with its cost: hours × rate, workers comp, and cost adjustments.';

-- Every priced line on a change order.
create or replace view field.v_co_lines with (security_invoker = true) as
with co as (
  select co.*, coalesce(co.tm_sheet_id, (select s.id from field.tm_rate_sheet s where s.is_default limit 1)) as sheet_id
  from field.change_order co
),
lab as (
  select co.id as change_order_id, 'labor'::text as line_type, c.id as card_id, c.work_date, c.foreman_name, c.status as card_status,
         h.id as source_id, e.employee_no as ref, e.last_name || ', ' || e.first_name as description, pc.code as class,
         cc.code as cost_code, h.hours as quantity, 'HR'::text as unit, tr.hourly_rate as unit_price, null::numeric as fixed_amount
  from co
  join field.card_cost_code cc on cc.change_order_id = co.id
  join field.card_hours h on h.card_cost_code_id = cc.id and h.card_employee_id is not null and h.hours > 0
  join field.time_card c on c.id = h.card_id
  join field.card_employee ce on ce.id = h.card_employee_id
  join field.employee e on e.id = ce.employee_id
  left join field.pay_class pc on pc.id = coalesce(ce.pay_class_id, e.pay_class_id)
  left join field.tm_labor_rate tr on tr.sheet_id = co.sheet_id and tr.pay_class_id = pc.id
),
eqp as (
  select co.id, 'equipment', c.id, c.work_date, c.foreman_name, c.status,
         h.id, q.equipment_no, q.description, q.category,
         cc.code, h.hours, 'HR', coalesce(tr.hourly_rate, er.hourly_rate), null::numeric
  from co
  join field.card_cost_code cc on cc.change_order_id = co.id
  join field.card_hours h on h.card_cost_code_id = cc.id and h.card_equipment_id is not null and h.hours > 0
  join field.time_card c on c.id = h.card_id
  join field.card_equipment ceq on ceq.id = h.card_equipment_id
  join field.equipment q on q.id = ceq.equipment_id
  left join field.tm_equipment_rate tr on tr.sheet_id = co.sheet_id and tr.equipment_id = q.id
  left join field.equipment_rate er on er.equipment_id = q.id
),
mat as (
  select co.id, 'material', c.id, c.work_date, c.foreman_name, c.status,
         m.id, coalesce(mm.code, m.ticket_number), m.item, coalesce(v.name, m.vendor_name),
         cc.code, m.quantity, m.unit, p.unit_price, p.amount
  from field.card_material m
  join field.time_card c on c.id = m.card_id
  left join field.card_cost_code cc on cc.id = m.card_cost_code_id
  join co on co.id = coalesce(m.change_order_id, cc.change_order_id)
  left join field.material mm on mm.id = m.material_id
  left join field.vendor v on v.id = m.vendor_id
  left join field.co_price p on p.source_table = 'card_material' and p.source_id = m.id
),
sub as (
  select co.id, 'sub', c.id, c.work_date, c.foreman_name, c.status,
         s.id, s.ticket_number, coalesce(v.name, s.sub_name) || coalesce(' - ' || s.description, ''), null::text,
         cc.code, s.quantity, s.unit, p.unit_price, p.amount
  from field.card_sub s
  join field.time_card c on c.id = s.card_id
  left join field.card_cost_code cc on cc.id = s.card_cost_code_id
  join co on co.id = coalesce(s.change_order_id, cc.change_order_id)
  left join field.vendor v on v.id = s.vendor_id
  left join field.co_price p on p.source_table = 'card_sub' and p.source_id = s.id
),
extra as (
  select p.change_order_id, p.line_type, null::uuid, p.work_date, null::text, null::text,
         p.id, null::text, p.description, p.note,
         null::text, p.quantity, p.unit, p.unit_price, p.amount
  from field.co_price p where p.source_table = 'extra'
),
alll as (
  select * from lab union all select * from eqp union all select * from mat union all select * from sub union all select * from extra
)
select a.change_order_id, co.job_number, co.co_number, co.title, a.line_type,
       a.card_id, a.work_date, a.foreman_name, a.card_status, a.source_id,
       a.line_type in ('material','sub') and a.card_id is not null as priced_by_office,
       a.ref, a.description, a.class, a.cost_code, a.quantity, a.unit, a.unit_price,
       round(coalesce(a.fixed_amount, a.quantity * a.unit_price), 2) as amount,
       coalesce(a.fixed_amount, a.quantity * a.unit_price) is null as price_missing
from alll a
join co on co.id = a.change_order_id
where (select field.is_office());
comment on view field.v_co_lines is 'Office only. Every line on a change order with its T&M price: labor and equipment hours from time cards, materials and subs (priced by the office) and extra lines.';

revoke all on field.v_hours_cost, field.v_co_lines from public, anon;
grant select on field.v_hours_cost, field.v_co_lines to authenticated, service_role;

drop function field._rate_table_policies(text);
