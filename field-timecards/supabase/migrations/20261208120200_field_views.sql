-- Field time cards: read-only views.
--
-- Part 1: views over existing tables in public (schedule, jobs, plant and aggregate
-- tickets, Monday Morning Report budgets). These run with the view owner's rights so the
-- app never needs a grant on the source tables. Each one returns rows only to an active
-- field.app_user, which is the access check in place of RLS. Source tables are not changed.
--
-- Part 2: report views over field tables. These use security_invoker so the caller's
-- RLS applies (a foreman sees their own cards, the office sees all).

-- ---------------------------------------------------------------------------
-- Part 1: existing data
-- ---------------------------------------------------------------------------
create or replace view field.v_jobs as
with ils as (
  select distinct on (rtrim(j.code)) rtrim(j.code) as job_number, rtrim(j.job) as ils_name
  from public.fabric_job j
  where j.cust_code = '10000'                       -- Allen's own jobs in ILS
  order by rtrim(j.code), j.date_mod desc nulls last
), mmr as (
  select m.job_number, m.job_name, m.customer, m.cid, m.superintendent, m.pm, m.completion_date
  from public.mmr_job m
), sched as (
  select s.job_number, max(s.job_name) as job_name, max(s.work_date) as last_scheduled
  from public.schedule_entry s
  where s.job_number is not null
  group by s.job_number
), test as (
  select distinct c.job_number from field.cost_code c where c.source = 'test'
), k as (
  select job_number from ils union select job_number from mmr
  union select job_number from sched union select job_number from test
)
select
  k.job_number,
  coalesce(mmr.job_name, sched.job_name, ils.ils_name,
           case when test.job_number is not null then 'TEST JOB (fake data)' end) as job_name,
  mmr.customer,
  mmr.cid,
  mmr.superintendent,
  mmr.pm,
  mmr.completion_date,
  sched.last_scheduled,
  (mmr.job_number is not null)  as on_monday_report,
  (ils.job_number is not null)  as in_ils,
  (test.job_number is not null) as is_test
from k
left join ils   on ils.job_number   = k.job_number
left join mmr   on mmr.job_number   = k.job_number
left join sched on sched.job_number = k.job_number
left join test  on test.job_number  = k.job_number
where (select field.is_member());
comment on view field.v_jobs is 'Jobs for the time card app: Allen jobs in ILS (fabric_job, customer 10000), Monday Morning Report jobs and scheduled jobs. Read only.';

create or replace view field.v_schedule as
select
  s.schedule_entry_id,
  s.work_date,
  s.job_number,
  s.job_name,
  s.foreman_name,
  s.foreman_viewpoint_key,
  s.shift_type,
  s.was_rained_out,
  s.note,
  s.description
from public.schedule_entry s
where (select field.is_member());
comment on view field.v_schedule is 'Viewpoint crew schedule (foreman, job, work date). Read only.';

create or replace view field.v_plant_tickets as
select
  t.site,
  st.site                         as site_name,
  rtrim(t.ticket_no)              as ticket_no,
  t.line_no,
  t.rev_no,
  t.site || '|' || rtrim(t.ticket_no) || '|' || t.line_no as ref,
  t.date_out::date                as ticket_date,
  t.date_out,
  rtrim(t.job_code)               as job_number,
  rtrim(t.phase_code)             as phase_code,
  rtrim(t.mat_code)               as mix_code,
  rtrim(p.product)                as mix_description,
  t.tons,
  rtrim(t.truck_code)             as truck,
  rtrim(t.haul_code)              as hauler_code,
  rtrim(h.hauler)                 as hauler_name
from public.fabric_ticket t
left join public.fabric_product p on p.code = rtrim(t.mat_code)
left join public.fabric_site st   on st.code = t.site
left join public.fabric_hauler h  on h.code = t.haul_code
where t.cust_code = '10000'
  and (select field.is_member());
comment on view field.v_plant_tickets is 'ILS plant tickets on Allen jobs (mix, tons, job, truck). Filter by job_number and ticket_date. Read only.';

create or replace view field.v_aggregate_tickets as
select
  'haydon'::text                        as supplier_key,
  coalesce(h.supplier_name, 'Haydon')   as supplier,
  'haydon|' || h.supplier_id || '|' || h.ticket_no as ref,
  h.ticket_no,
  h.received_date                       as ticket_date,
  m.job_number,
  h.cid,
  h.product_desc                        as product,
  h.material,
  h.tons,
  h.vehicle                             as truck,
  h.carrier                             as hauler,
  h.origin_plant                        as origin
from public.haydon_ticket h
left join (
  select distinct on (cid) cid, job_number from public.mmr_job where cid is not null order by cid, report_date desc
) m on m.cid = h.cid
where (select field.is_member())
union all
select
  'nugent',
  'Nugent',
  'nugent|' || n.ticket_no,
  n.ticket_no,
  n.received_date,
  null,
  null,
  n.product,
  n.material,
  n.tons,
  n.truck_id,
  n.hauler,
  n.location
from public.nugent_ticket n
where not coalesce(n.is_void, false)
  and (select field.is_member());
comment on view field.v_aggregate_tickets is 'Haydon and Nugent aggregate tickets (stockpile tracker). Haydon tickets are tied to a job through the KYTC CID on the Monday Morning Report; Nugent tickets go to plants, not jobs. Read only.';

create or replace view field.v_phase_budget as
select p.job_number, p.phase, p.unit, p.budget, p.used, p.remain, p.report_date
from public.mmr_phase p
where p.report_date = (select max(p2.report_date) from public.mmr_phase p2 where p2.job_number = p.job_number)
  and (select field.is_member());
comment on view field.v_phase_budget is 'Monday Morning Report phase budgets (latest report per job). Read only.';

-- ---------------------------------------------------------------------------
-- Part 2: reports over field tables (caller's RLS applies)
-- ---------------------------------------------------------------------------
create or replace view field.v_hours_detail with (security_invoker = true) as
select
  h.id,
  c.id                as card_id,
  c.status,
  c.work_date,
  c.shift,
  c.job_number,
  c.job_name,
  c.foreman_email,
  c.foreman_name,
  case when h.card_employee_id is not null then 'employee' else 'equipment' end as row_type,
  e.id                as employee_id,
  e.employee_no,
  case when e.id is not null then e.last_name || ', ' || e.first_name end as employee_name,
  pc.code             as pay_class,
  q.id                as equipment_id,
  q.equipment_no,
  q.description       as equipment_description,
  cc.code             as cost_code,
  cc.description      as cost_code_description,
  (cc.hour_code_id is not null) as is_hour_code,
  h.hours
from field.card_hours h
join field.time_card c       on c.id = h.card_id
join field.card_cost_code cc on cc.id = h.card_cost_code_id
left join field.card_employee ce  on ce.id = h.card_employee_id
left join field.employee e        on e.id = ce.employee_id
left join field.pay_class pc      on pc.id = coalesce(ce.pay_class_id, e.pay_class_id)
left join field.card_equipment cq on cq.id = h.card_equipment_id
left join field.equipment q       on q.id = cq.equipment_id;
comment on view field.v_hours_detail is 'Every hours cell with card, person or equipment, and cost code. Basis for weekly hours reports.';

create or replace view field.v_cost_code_progress with (security_invoker = true) as
with used as (
  select
    c.job_number,
    cc.code,
    max(cc.description) as description,
    max(cc.unit)        as unit,
    sum(cc.quantity)    as qty_to_date,
    max(c.work_date)    as last_date
  from field.card_cost_code cc
  join field.time_card c on c.id = cc.card_id
  where c.status <> 'rejected' and cc.hour_code_id is null
  group by c.job_number, cc.code
), hrs as (
  select c.job_number, cc.code, sum(h.hours) as hours_to_date
  from field.card_hours h
  join field.time_card c on c.id = h.card_id
  join field.card_cost_code cc on cc.id = h.card_cost_code_id
  where c.status <> 'rejected' and cc.hour_code_id is null and h.card_employee_id is not null
  group by c.job_number, cc.code
)
select
  coalesce(b.job_number, u.job_number)  as job_number,
  coalesce(b.code, u.code)              as code,
  coalesce(b.description, u.description) as description,
  coalesce(b.unit, u.unit)              as unit,
  b.budget_qty,
  coalesce(u.qty_to_date, 0)            as qty_to_date,
  b.budget_qty - coalesce(u.qty_to_date, 0) as qty_remaining,
  case when b.budget_qty > 0 then round(100 * coalesce(u.qty_to_date, 0) / b.budget_qty, 1) end as pct_complete,
  b.budget_hours,
  coalesce(hrs.hours_to_date, 0)        as hours_to_date,
  b.budget_hours - coalesce(hrs.hours_to_date, 0) as hours_remaining,
  case when coalesce(u.qty_to_date, 0) > 0 then round(coalesce(hrs.hours_to_date, 0) / u.qty_to_date, 4) end as hours_per_unit,
  u.last_date,
  (b.id is not null) as has_budget
from field.cost_code b
full join used u on u.job_number = b.job_number and u.code = b.code
left join hrs on hrs.job_number = coalesce(b.job_number, u.job_number) and hrs.code = coalesce(b.code, u.code);
comment on view field.v_cost_code_progress is 'Budget vs to date per job cost code. Quantities from time cards that are not rejected; hours are labor hours.';

revoke all on field.v_jobs, field.v_schedule, field.v_plant_tickets, field.v_aggregate_tickets,
              field.v_phase_budget, field.v_hours_detail, field.v_cost_code_progress from public, anon;
grant select on field.v_jobs, field.v_schedule, field.v_plant_tickets, field.v_aggregate_tickets,
                field.v_phase_budget, field.v_hours_detail, field.v_cost_code_progress to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Default settings and setup lists (configuration, not test data)
-- ---------------------------------------------------------------------------
insert into field.setting (key, value, description) values
  ('clear_approval_on_edit', 'true', 'Editing hours on an approved card sends it back to Submitted.'),
  ('require_signoff', 'true', 'Every employee must answer every sign-off question before the card can be submitted.'),
  ('pay_week_start', '1', 'First day of the pay week, 0 = Sunday ... 6 = Saturday.'),
  ('payroll_format', '{
     "delimiter": ",",
     "header": true,
     "date_format": "MM/DD/YYYY",
     "extension": ".csv",
     "columns": [
       {"header": "Employee",   "field": "employee_no"},
       {"header": "Name",       "field": "employee_name"},
       {"header": "Class",      "field": "pay_class"},
       {"header": "Job",        "field": "job_number"},
       {"header": "Phase",      "field": "cost_code"},
       {"header": "Hour Code",  "field": "hour_code"},
       {"header": "GL",         "field": "accounting_code"},
       {"header": "Date",       "field": "work_date"},
       {"header": "Shift",      "field": "shift"},
       {"header": "Hours",      "field": "hours"}
     ]
   }', 'Payroll export layout. Columns can be reordered, renamed, removed, or set to a fixed value ("value"). Fields: employee_no, employee_name, pay_class, job_number, cost_code, hour_code, accounting_code, work_date, shift, hours.')
on conflict (key) do nothing;

insert into field.hour_code (code, description, paid, sort) values
  ('ABSENT',  'Absent',  false, 10),
  ('PTO',     'Paid time off', true, 20),
  ('WEATHER', 'Weather', false, 30),
  ('HOLIDAY', 'Holiday', true, 40),
  ('SICK',    'Sick',    false, 50)
on conflict (code) do nothing;

insert into field.signoff_question (prompt, sort) values
  ('I was not injured at work today.', 10),
  ('I took my meal and rest breaks.', 20),
  ('My hours on this card are correct.', 30);
