-- Field time cards: T&M tickets, per-employee T&M rates, material cost rates,
-- office line costs, the cost export and tag costs.
--
-- Everything here is office only. Foremen never read a rate, a price or a cost.
-- No existing table is changed. Two field views are replaced with the same columns
-- (v_co_lines) or the same columns plus one at the end (v_hours_cost).

-- ---------------------------------------------------------------------------
-- Helper: office read and write, with the standard touch and audit triggers
-- ---------------------------------------------------------------------------
create or replace function field._office_table(t text, admin_write boolean) returns void language plpgsql as $$
declare w text := case when admin_write then 'field.is_admin()' else 'field.is_office()' end;
begin
  execute format('create trigger %I before update on field.%I for each row execute function field.touch_updated_at()', t || '_touch', t);
  execute format('create trigger %I after insert or update or delete on field.%I for each row execute function field.audit()', t || '_audit', t);
  execute format('alter table field.%I enable row level security', t);
  execute format('alter table field.%I force row level security', t);
  execute format('create policy %I on field.%I for select to authenticated using ((select field.is_office()))', t || '_read', t);
  execute format('create policy %I on field.%I for insert to authenticated with check ((select %s))', t || '_ins', t, w);
  execute format('create policy %I on field.%I for update to authenticated using ((select %s)) with check ((select %s))', t || '_upd', t, w, w);
  execute format('create policy %I on field.%I for delete to authenticated using ((select %s))', t || '_del', t, w);
  execute format('grant select, insert, update, delete on field.%I to authenticated', t);
  execute format('grant all on field.%I to service_role', t);
  execute format('revoke all on field.%I from anon', t);
end $$;

-- ---------------------------------------------------------------------------
-- Per-employee T&M rates (office keeps them). They take the place of the pay class
-- rate on the same sheet.
-- ---------------------------------------------------------------------------
create table field.tm_employee_rate (
  id          uuid primary key default gen_random_uuid(),
  sheet_id    uuid not null references field.tm_rate_sheet(id) on delete cascade,
  employee_id uuid not null references field.employee(id) on delete cascade,
  hourly_rate numeric(10,2) not null check (hourly_rate >= 0),
  note        text,
  source      text not null default 'manual' check (source in ('manual','csv','viewpoint','heavyjob','heavybid','hcss_api','test')),
  external_id text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (sheet_id, employee_id),
  unique (source, external_id)
);
create index on field.tm_employee_rate (employee_id);
comment on table field.tm_employee_rate is 'Office only. T&M billing rate for one employee on a rate sheet; used instead of the pay class rate.';
select field._office_table('tm_employee_rate', false);

-- ---------------------------------------------------------------------------
-- Material cost rates (admin keeps them, like the other cost rates)
-- ---------------------------------------------------------------------------
create table field.material_rate (
  id             uuid primary key default gen_random_uuid(),
  material_id    uuid not null references field.material(id) on delete cascade,
  unit_cost      numeric(12,4) not null check (unit_cost >= 0),
  effective_from date not null default current_date,
  note           text,
  source         text not null default 'manual' check (source in ('manual','csv','viewpoint','heavyjob','heavybid','hcss_api','test')),
  external_id    text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (material_id, effective_from),
  unique (source, external_id)
);
comment on table field.material_rate is 'Office only. Cost per unit of a material from a date on. The latest rate on or before the work date is used.';
select field._office_table('material_rate', true);

-- Actual cost the office enters for one material or sub line on a card (from the invoice).
-- It wins over the material rate.
create table field.line_cost (
  id           uuid primary key default gen_random_uuid(),
  source_table text not null check (source_table in ('card_material','card_sub')),
  source_id    uuid not null,
  unit_cost    numeric(12,4) check (unit_cost >= 0),
  amount       numeric(14,2) check (amount >= 0),
  note         text,
  created_by   text default field.current_email(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (source_table, source_id),
  check (unit_cost is not null or amount is not null)
);
comment on table field.line_cost is 'Office only. Cost of a material or subcontractor line on a card, as a unit cost or a lump sum.';
select field._office_table('line_cost', false);

-- ---------------------------------------------------------------------------
-- T&M tickets: the daily extra-work ticket the customer signs
-- ---------------------------------------------------------------------------
create table field.tm_ticket (
  id              uuid primary key default gen_random_uuid(),
  job_number      text not null,
  ticket_number   text not null check (ticket_number <> ''),
  work_date       date not null,
  change_order_id uuid references field.change_order(id) on delete set null,
  tm_sheet_id     uuid references field.tm_rate_sheet(id) on delete set null,
  description     text,
  customer_rep    text,
  status          text not null default 'draft' check (status in ('draft','signed','void')),
  note            text,
  created_by      text default field.current_email(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (job_number, ticket_number)
);
create index on field.tm_ticket (job_number, work_date);
create index on field.tm_ticket (change_order_id);
create index on field.tm_ticket (tm_sheet_id);
comment on table field.tm_ticket is 'Office only. A T&M ticket for one job and date, priced from a T&M rate sheet with markup, and tied to a change order where one applies.';

create table field.tm_ticket_line (
  id            uuid primary key default gen_random_uuid(),
  ticket_id     uuid not null references field.tm_ticket(id) on delete cascade,
  line_type     text not null check (line_type in ('labor','equipment','material','sub','other')),
  employee_id   uuid references field.employee(id) on delete set null,
  pay_class_id  uuid references field.pay_class(id) on delete set null,
  equipment_id  uuid references field.equipment(id) on delete set null,
  description   text,
  quantity      numeric(14,3) not null default 0 check (quantity >= 0),
  unit          text,
  unit_price    numeric(12,4) check (unit_price >= 0),
  cost_code     text,
  from_card_id  uuid references field.time_card(id) on delete set null,
  sort          int not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index on field.tm_ticket_line (ticket_id);
create index on field.tm_ticket_line (employee_id);
create index on field.tm_ticket_line (pay_class_id);
create index on field.tm_ticket_line (equipment_id);
create index on field.tm_ticket_line (from_card_id);
comment on table field.tm_ticket_line is 'Office only. A line on a T&M ticket. Labor and equipment are priced from the rate sheet unless a unit price is typed in; materials, subs and other lines take the typed price.';

select field._office_table('tm_ticket', false);
select field._office_table('tm_ticket_line', false);

-- A ticket's change order must be on the same job.
create or replace function field.check_ticket_change_order() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.change_order_id is not null and not exists (
    select 1 from field.change_order co where co.id = new.change_order_id and co.job_number = new.job_number
  ) then
    raise exception 'That change order is on a different job.';
  end if;
  return new;
end $$;
create trigger tm_ticket_co_check before insert or update on field.tm_ticket
  for each row execute function field.check_ticket_change_order();

-- Ticket lines, priced. Sheet: the ticket's, else its change order's, else the default.
create or replace view field.v_tm_ticket_lines with (security_invoker = true) as
with t as (
  select tk.*, coalesce(tk.tm_sheet_id, co.tm_sheet_id, (select s.id from field.tm_rate_sheet s where s.is_default limit 1)) as sheet_id
  from field.tm_ticket tk
  left join field.change_order co on co.id = tk.change_order_id
),
priced as (
  select l.*, t.sheet_id,
         coalesce(l.pay_class_id, e.pay_class_id) as class_id,
         case l.line_type
           when 'labor' then coalesce(l.unit_price, ter.hourly_rate, tlr.hourly_rate)
           when 'equipment' then coalesce(l.unit_price, teq.hourly_rate, eqr.hourly_rate)
           else l.unit_price end as rate,
         case when l.line_type in ('labor','equipment') and l.unit_price is null then 'sheet' else 'typed' end as rate_from,
         case l.line_type
           when 'labor' then s.labor_markup_pct when 'equipment' then s.equipment_markup_pct
           when 'material' then s.material_markup_pct when 'sub' then s.sub_markup_pct else 0 end as markup_pct,
         e.employee_no, e.last_name || ', ' || e.first_name as employee_name,
         q.equipment_no, q.description as equipment_description
  from field.tm_ticket_line l
  join t on t.id = l.ticket_id
  left join field.tm_rate_sheet s on s.id = t.sheet_id
  left join field.employee e on e.id = l.employee_id
  left join field.equipment q on q.id = l.equipment_id
  left join field.tm_employee_rate ter on ter.sheet_id = t.sheet_id and ter.employee_id = l.employee_id
  left join field.tm_labor_rate tlr on tlr.sheet_id = t.sheet_id and tlr.pay_class_id = coalesce(l.pay_class_id, e.pay_class_id)
  left join field.tm_equipment_rate teq on teq.sheet_id = t.sheet_id and teq.equipment_id = l.equipment_id
  left join field.equipment_rate eqr on eqr.equipment_id = l.equipment_id
)
select p.id, p.ticket_id, p.line_type, p.sort, p.employee_id, p.employee_no, p.employee_name,
       p.class_id as pay_class_id, pc.code as pay_class, p.equipment_id, p.equipment_no, p.equipment_description,
       p.description, p.cost_code, p.quantity, p.unit, p.unit_price, p.from_card_id,
       p.sheet_id, p.rate, p.rate_from,
       round(p.quantity * p.rate, 2) as amount,
       coalesce(p.markup_pct, 0) as markup_pct,
       round(p.quantity * p.rate * coalesce(p.markup_pct, 0) / 100, 2) as markup,
       round(p.quantity * p.rate * (1 + coalesce(p.markup_pct, 0) / 100), 2) as total,
       p.rate is null as price_missing
from priced p
left join field.pay_class pc on pc.id = p.class_id
where (select field.is_office());
comment on view field.v_tm_ticket_lines is 'Office only. T&M ticket lines with the rate used (typed, employee T&M rate, pay class T&M rate, equipment T&M rate or equipment rate), markup and total.';

-- ---------------------------------------------------------------------------
-- Change order lines: labor now uses the employee T&M rate first. Same columns.
-- ---------------------------------------------------------------------------
create or replace view field.v_co_lines with (security_invoker = true) as
with co as (
  select co.*, coalesce(co.tm_sheet_id, (select s.id from field.tm_rate_sheet s where s.is_default limit 1)) as sheet_id
  from field.change_order co
),
lab as (
  select co.id as change_order_id, 'labor'::text as line_type, c.id as card_id, c.work_date, c.foreman_name, c.status as card_status,
         h.id as source_id, e.employee_no as ref, e.last_name || ', ' || e.first_name as description, pc.code as class,
         cc.code as cost_code, h.hours as quantity, 'HR'::text as unit, coalesce(ter.hourly_rate, tr.hourly_rate) as unit_price, null::numeric as fixed_amount
  from co
  join field.card_cost_code cc on cc.change_order_id = co.id
  join field.card_hours h on h.card_cost_code_id = cc.id and h.card_employee_id is not null and h.hours > 0
  join field.time_card c on c.id = h.card_id
  join field.card_employee ce on ce.id = h.card_employee_id
  join field.employee e on e.id = ce.employee_id
  left join field.pay_class pc on pc.id = coalesce(ce.pay_class_id, e.pay_class_id)
  left join field.tm_employee_rate ter on ter.sheet_id = co.sheet_id and ter.employee_id = e.id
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
comment on view field.v_co_lines is 'Office only. Every line on a change order with its T&M price: labor (employee T&M rate, else pay class T&M rate) and equipment hours from time cards, materials and subs (priced by the office) and extra lines.';

-- ---------------------------------------------------------------------------
-- Hours cost: same as before, plus the card cost code row id at the end.
-- ---------------------------------------------------------------------------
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
         case when h.card_employee_id is not null then wc.rate_per_100 end as wc_rate_per_100,
         cc.id as card_cost_code_id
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
select l.id, l.card_id, l.job_number, l.job_name, l.work_date, l.foreman_name, l.status, l.row_type,
       l.cost_code, l.cost_code_description, l.change_order_id, l.employee_id, l.employee_no, l.employee_name, l.pay_class,
       l.equipment_id, l.equipment_no, l.equipment_description, l.hours, l.rate, l.wc_rate_per_100,
       round(l.hours * l.rate, 2) as base_cost,
       round(coalesce(l.hours * l.rate * l.wc_rate_per_100 / 100, 0), 2) as wc_cost,
       round(coalesce(l.hours * l.rate * a.pct / 100, 0) + l.hours * coalesce(a.per_hour, 0), 2) as adj_cost,
       round(coalesce(l.hours * l.rate, 0)
             + coalesce(l.hours * l.rate * l.wc_rate_per_100 / 100, 0)
             + coalesce(l.hours * l.rate * a.pct / 100, 0) + l.hours * coalesce(a.per_hour, 0), 2) as total_cost,
       l.rate is null as rate_missing,
       l.card_cost_code_id
from lines l
left join adj a on a.applies_to = case when l.row_type = 'employee' then 'labor' else 'equipment' end;
comment on view field.v_hours_cost is 'Office only. Each hours entry with its cost: hours × rate, workers comp, and cost adjustments.';

-- ---------------------------------------------------------------------------
-- Cost detail for the accounting export: one row per quantity, hours entry,
-- material and sub line, each with its cost code.
-- ---------------------------------------------------------------------------
create or replace view field.v_cost_detail with (security_invoker = true) as
with base as (
  select c.id as card_id, c.job_number, c.job_name, c.work_date, c.shift, c.foreman_name, c.status
  from field.time_card c
),
qty as (
  select 'quantity'::text as line_type, b.*, cc.id as card_cost_code_id, cc.code as cost_code, cc.description as cost_code_description,
         k.accounting_code, cc.change_order_id, null::text as ref, cc.description as item,
         cc.quantity, cc.unit, null::numeric as hours, null::numeric as unit_cost, null::numeric as cost, false as cost_missing, null::uuid as source_id
  from field.card_cost_code cc
  join base b on b.card_id = cc.card_id
  left join field.cost_code k on k.id = cc.cost_code_id
  where cc.hour_code_id is null and cc.quantity is not null
),
hrs as (
  select case when hc.row_type = 'employee' then 'labor' else 'equipment' end, b.*, cc.id, cc.code, cc.description,
         k.accounting_code, cc.change_order_id,
         coalesce(hc.employee_no, hc.equipment_no), coalesce(hc.employee_name, hc.equipment_description),
         null::numeric, null::text, hc.hours, hc.rate, hc.total_cost, hc.rate_missing, hc.id
  from field.v_hours_cost hc
  join base b on b.card_id = hc.card_id
  join field.card_cost_code cc on cc.id = hc.card_cost_code_id
  left join field.cost_code k on k.id = cc.cost_code_id
),
mat as (
  select 'material', b.*, cc.id, cc.code, cc.description, k.accounting_code, coalesce(m.change_order_id, cc.change_order_id),
         coalesce(mm.code, m.ticket_number), m.item, m.quantity, m.unit, null::numeric,
         coalesce(lc.unit_cost, case when lc.amount is null then mr.unit_cost end),
         round(coalesce(lc.amount, m.quantity * coalesce(lc.unit_cost, mr.unit_cost)), 2),
         coalesce(lc.amount, m.quantity * coalesce(lc.unit_cost, mr.unit_cost)) is null, m.id
  from field.card_material m
  join base b on b.card_id = m.card_id
  left join field.card_cost_code cc on cc.id = m.card_cost_code_id
  left join field.cost_code k on k.id = cc.cost_code_id
  left join field.material mm on mm.id = m.material_id
  left join field.line_cost lc on lc.source_table = 'card_material' and lc.source_id = m.id
  left join lateral (select r.unit_cost from field.material_rate r
                     where r.material_id = m.material_id and r.effective_from <= b.work_date
                     order by r.effective_from desc limit 1) mr on true
),
sub as (
  select 'sub', b.*, cc.id, cc.code, cc.description, k.accounting_code, coalesce(s.change_order_id, cc.change_order_id),
         s.ticket_number, coalesce(v.name, s.sub_name) || coalesce(' - ' || s.description, ''), s.quantity, s.unit, s.hours,
         lc.unit_cost,
         round(coalesce(lc.amount, s.quantity * lc.unit_cost), 2),
         coalesce(lc.amount, s.quantity * lc.unit_cost) is null, s.id
  from field.card_sub s
  join base b on b.card_id = s.card_id
  left join field.card_cost_code cc on cc.id = s.card_cost_code_id
  left join field.cost_code k on k.id = cc.cost_code_id
  left join field.vendor v on v.id = s.vendor_id
  left join field.line_cost lc on lc.source_table = 'card_sub' and lc.source_id = s.id
)
select d.*, co.co_number
from (select * from qty union all select * from hrs union all select * from mat union all select * from sub) d
left join field.change_order co on co.id = d.change_order_id
where (select field.is_office());
comment on view field.v_cost_detail is 'Office only. Cost detail for the accounting export: quantities, labor and equipment hours with cost, and material and sub lines with cost (office line cost, else material rate).';

-- ---------------------------------------------------------------------------
-- Tag costs: labor, equipment, material and sub cost for each tag (office only)
-- ---------------------------------------------------------------------------
create or replace view field.v_tag_cost with (security_invoker = true) as
with d as (
  select d.card_id, d.card_cost_code_id, d.job_number, d.work_date, d.status, d.line_type, d.cost, d.cost_missing,
         cc.cost_code_id, d.cost_code
  from field.v_cost_detail d
  left join field.card_cost_code cc on cc.id = d.card_cost_code_id
  where d.line_type <> 'quantity'
)
select t.id as tag_id, 'cost_code'::text as tagged_by, d.*
from d join field.cost_code_tag ct on ct.cost_code_id = d.cost_code_id join field.tag t on t.id = ct.tag_id
union all
select t.id, 'job', d.*
from d join field.job_tag jt on jt.job_number = d.job_number join field.tag t on t.id = jt.tag_id;
comment on view field.v_tag_cost is 'Office only. Cost lines for every tag, through the cost code tag or the job tag.';

-- Tag rollup: same as before, plus the card cost code row id at the end, so tag costs
-- line up with the right row when a card has the same code twice (base work and a change order).
create or replace view field.v_tag_rollup with (security_invoker = true) as
select t.id as tag_id, t.name as tag, 'cost_code'::text as tagged_by,
       p.job_number, p.job_name, p.work_date, p.code, p.description, p.unit,
       p.quantity, p.labor_hours, p.equipment_hours, p.card_id, p.status, p.id as card_cost_code_id
from field.v_production p
join field.cost_code_tag ct on ct.cost_code_id = p.cost_code_id
join field.tag t on t.id = ct.tag_id
union all
select t.id, t.name, 'job',
       p.job_number, p.job_name, p.work_date, p.code, p.description, p.unit,
       p.quantity, p.labor_hours, p.equipment_hours, p.card_id, p.status, p.id
from field.v_production p
join field.job_tag jt on jt.job_number = p.job_number
join field.tag t on t.id = jt.tag_id;
comment on view field.v_tag_rollup is 'Production rows for every tag, through the cost code tag or the job tag.';

revoke all on field.v_tm_ticket_lines, field.v_co_lines, field.v_hours_cost, field.v_cost_detail, field.v_tag_cost from public, anon;
grant select on field.v_tm_ticket_lines, field.v_co_lines, field.v_hours_cost, field.v_cost_detail, field.v_tag_cost to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Cost export layout (same shape as the payroll layout)
-- ---------------------------------------------------------------------------
insert into field.setting (key, value, description) values
  ('cost_export_format', '{
     "delimiter": ",",
     "header": true,
     "date_format": "MM/DD/YYYY",
     "extension": ".csv",
     "group_by": "job_cost_code",
     "columns": [
       {"header": "Job",            "field": "job_number"},
       {"header": "Cost Code",      "field": "cost_code"},
       {"header": "Description",    "field": "cost_code_description"},
       {"header": "GL",             "field": "accounting_code"},
       {"header": "Quantity",       "field": "quantity"},
       {"header": "Unit",           "field": "unit"},
       {"header": "Labor Hours",    "field": "labor_hours"},
       {"header": "Labor Cost",     "field": "labor_cost"},
       {"header": "Equip Hours",    "field": "equipment_hours"},
       {"header": "Equip Cost",     "field": "equipment_cost"},
       {"header": "Material Cost",  "field": "material_cost"},
       {"header": "Sub Cost",       "field": "sub_cost"},
       {"header": "Total Cost",     "field": "total_cost"}
     ]
   }', 'Accounting cost export layout. group_by is job_cost_code or job_cost_code_day. Columns can be reordered, renamed, removed, or set to a fixed value ("value"). Fields: job_number, job_name, cost_code, cost_code_description, accounting_code, co_number, work_date, date_from, date_to, quantity, unit, labor_hours, labor_cost, equipment_hours, equipment_cost, material_cost, sub_cost, total_cost, missing_costs.')
on conflict (key) do nothing;

drop function field._office_table(text, boolean);
