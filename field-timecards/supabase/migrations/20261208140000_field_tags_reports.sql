-- Field time cards: tags (on cost codes and jobs), subcontractor lines, and report views.
-- Schema field only.

-- ---------------------------------------------------------------------------
-- Tags
-- ---------------------------------------------------------------------------
create table field.tag (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  applies_to  text not null default 'any' check (applies_to in ('any','cost_code','job')),
  color       text,
  description text,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
comment on table field.tag is 'Labels for grouping reports, e.g. Paving, Milling, Extra work (cost codes) or District 7, Private (jobs).';

create table field.cost_code_tag (
  cost_code_id uuid not null references field.cost_code(id) on delete cascade,
  tag_id       uuid not null references field.tag(id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (cost_code_id, tag_id)
);
create index on field.cost_code_tag (tag_id);

create table field.job_tag (
  job_number text not null,
  tag_id     uuid not null references field.tag(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (job_number, tag_id)
);
create index on field.job_tag (tag_id);

create trigger tag_touch before update on field.tag for each row execute function field.touch_updated_at();
create trigger tag_audit after insert or update or delete on field.tag for each row execute function field.audit();
create trigger cost_code_tag_audit after insert or update or delete on field.cost_code_tag for each row execute function field.audit();
create trigger job_tag_audit after insert or update or delete on field.job_tag for each row execute function field.audit();

do $$
declare t text;
begin
  foreach t in array array['tag','cost_code_tag','job_tag'] loop
    execute format('alter table field.%I enable row level security', t);
    execute format('alter table field.%I force row level security', t);
    execute format('create policy %I on field.%I for select to authenticated using ((select field.is_member()))', t || '_read', t);
    execute format('create policy %I on field.%I for insert to authenticated with check ((select field.is_admin()))', t || '_admin_ins', t);
    execute format('create policy %I on field.%I for update to authenticated using ((select field.is_admin())) with check ((select field.is_admin()))', t || '_admin_upd', t);
    execute format('create policy %I on field.%I for delete to authenticated using ((select field.is_admin()))', t || '_admin_del', t);
  end loop;
end $$;

grant select, insert, update, delete on field.tag, field.cost_code_tag, field.job_tag to authenticated;
grant all on field.tag, field.cost_code_tag, field.job_tag to service_role;
revoke all on field.tag, field.cost_code_tag, field.job_tag from anon;

-- ---------------------------------------------------------------------------
-- Subcontractors on a card
-- ---------------------------------------------------------------------------
create table field.card_sub (
  id                uuid primary key default gen_random_uuid(),
  card_id           uuid not null references field.time_card(id) on delete cascade,
  vendor_id         uuid references field.vendor(id) on delete set null,
  sub_name          text not null default '',
  description       text,
  card_cost_code_id uuid references field.card_cost_code(id) on delete set null,
  quantity          numeric(14,3),
  unit              text,
  workers           int check (workers is null or workers >= 0),
  hours             numeric(6,2) check (hours is null or hours >= 0),
  po_number         text,
  ticket_number     text,
  note              text,
  sort              int not null default 0,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index on field.card_sub (card_id);
create index on field.card_sub (vendor_id);
create index on field.card_sub (card_cost_code_id);
comment on table field.card_sub is 'Subcontractor work on a card: who, what, quantity, crew size and hours, cost code, PO and ticket.';

create trigger card_sub_touch before update on field.card_sub for each row execute function field.touch_updated_at();
create trigger card_sub_audit after insert or update or delete on field.card_sub for each row execute function field.audit();
alter table field.card_sub enable row level security;
alter table field.card_sub force row level security;
create policy card_sub_read on field.card_sub for select to authenticated using (field.can_view_card(card_id));
create policy card_sub_ins on field.card_sub for insert to authenticated with check (field.can_edit_card(card_id));
create policy card_sub_upd on field.card_sub for update to authenticated using (field.can_edit_card(card_id)) with check (field.can_edit_card(card_id));
create policy card_sub_del on field.card_sub for delete to authenticated using (field.can_edit_card(card_id));
grant select, insert, update, delete on field.card_sub to authenticated;
grant all on field.card_sub to service_role;
revoke all on field.card_sub from anon;

-- ---------------------------------------------------------------------------
-- Report views (caller's RLS applies)
-- ---------------------------------------------------------------------------

-- One row per card with its totals. Time card status, job summary.
create or replace view field.v_card_summary with (security_invoker = true) as
select
  c.id, c.job_number, c.job_name, c.work_date, c.shift, c.foreman_email, c.foreman_name, c.status,
  c.submitted_at, c.submitted_by, c.approved_at, c.approved_by, c.rejected_at, c.rejected_by, c.reject_reason,
  c.sent_to_payroll_at, c.created_at, c.updated_at,
  left(c.diary, 400) as diary,
  coalesce(h.labor_hours, 0) as labor_hours,
  coalesce(h.equipment_hours, 0) as equipment_hours,
  (select count(*) from field.card_employee e where e.card_id = c.id) as crew_count,
  (select count(*) from field.card_equipment q where q.card_id = c.id) as equipment_count,
  (select count(*) from field.card_material m where m.card_id = c.id) as material_lines,
  (select count(*) from field.card_photo p where p.card_id = c.id) as photo_count,
  (select count(*) from field.card_employee e cross join field.signoff_question q
     where e.card_id = c.id and q.active
       and not exists (select 1 from field.card_signoff s where s.card_employee_id = e.id and s.question_id = q.id)) as signoffs_missing,
  (select count(*) from field.card_signoff s where s.card_id = c.id and s.answer = 'no') as signoffs_no
from field.time_card c
left join lateral (
  select sum(hh.hours) filter (where hh.card_employee_id is not null) as labor_hours,
         sum(hh.hours) filter (where hh.card_equipment_id is not null) as equipment_hours
  from field.card_hours hh where hh.card_id = c.id
) h on true;
comment on view field.v_card_summary is 'One row per time card with labor and equipment hours, crew size, materials, photos and sign-off counts.';

-- One row per cost code per card: quantity and hours. Production analysis, cost code detail, end of job.
create or replace view field.v_production with (security_invoker = true) as
select
  cc.id,
  c.id as card_id, c.job_number, c.job_name, c.work_date, c.shift, c.foreman_name, c.status,
  cc.cost_code_id, cc.code, cc.description, cc.unit, cc.quantity,
  coalesce(h.labor_hours, 0) as labor_hours,
  coalesce(h.equipment_hours, 0) as equipment_hours,
  coalesce(h.crew, 0) as crew,
  case when coalesce(h.labor_hours, 0) > 0 and cc.quantity is not null then round(cc.quantity / h.labor_hours, 4) end as units_per_labor_hour,
  cc.internal_note, cc.inspector_note
from field.card_cost_code cc
join field.time_card c on c.id = cc.card_id
left join lateral (
  select sum(hh.hours) filter (where hh.card_employee_id is not null) as labor_hours,
         sum(hh.hours) filter (where hh.card_equipment_id is not null) as equipment_hours,
         count(distinct hh.card_employee_id) as crew
  from field.card_hours hh where hh.card_cost_code_id = cc.id and hh.hours > 0
) h on true
where cc.hour_code_id is null;
comment on view field.v_production is 'Production per cost code per card: quantity, labor and equipment hours, units per labor hour, notes.';

-- Every employee x question on each card, answered or not. Signatures report.
create or replace view field.v_signoff_detail with (security_invoker = true) as
select
  c.id as card_id, c.job_number, c.job_name, c.work_date, c.foreman_name, c.status,
  e.id as employee_id, e.employee_no, e.last_name || ', ' || e.first_name as employee_name,
  q.id as question_id, q.prompt, q.sort,
  s.answer, s.note, s.updated_at as answered_at
from field.card_employee ce
join field.time_card c on c.id = ce.card_id
join field.employee e on e.id = ce.employee_id
join field.signoff_question q on q.active or exists (select 1 from field.card_signoff s2 where s2.card_employee_id = ce.id and s2.question_id = q.id)
left join field.card_signoff s on s.card_employee_id = ce.id and s.question_id = q.id;
comment on view field.v_signoff_detail is 'Sign-off answers per employee per card; answer is null when missing.';

-- Material lines with card and cost code. Materials report.
create or replace view field.v_material_detail with (security_invoker = true) as
select
  m.id, c.id as card_id, c.job_number, c.job_name, c.work_date, c.foreman_name, c.status,
  m.item, m.cost_type, m.quantity, m.unit, m.received_installed, m.po_number, m.loads,
  coalesce(v.name, m.vendor_name) as vendor, m.ticket_number, m.source,
  cc.code as cost_code, cc.description as cost_code_description, mat.code as material_code
from field.card_material m
join field.time_card c on c.id = m.card_id
left join field.card_cost_code cc on cc.id = m.card_cost_code_id
left join field.vendor v on v.id = m.vendor_id
left join field.material mat on mat.id = m.material_id;
comment on view field.v_material_detail is 'Material lines with job, date, foreman, cost code and vendor.';

-- Subcontractor lines with card and cost code. Materials and subs report.
create or replace view field.v_sub_detail with (security_invoker = true) as
select
  s.id, c.id as card_id, c.job_number, c.job_name, c.work_date, c.foreman_name, c.status,
  coalesce(v.name, s.sub_name) as subcontractor, s.description, s.quantity, s.unit, s.workers, s.hours,
  s.po_number, s.ticket_number, s.note, cc.code as cost_code, cc.description as cost_code_description
from field.card_sub s
join field.time_card c on c.id = s.card_id
left join field.card_cost_code cc on cc.id = s.card_cost_code_id
left join field.vendor v on v.id = s.vendor_id;
comment on view field.v_sub_detail is 'Subcontractor lines with job, date, foreman and cost code.';

-- Hours and quantities rolled up by tag (cost code tags and job tags).
create or replace view field.v_tag_rollup with (security_invoker = true) as
select t.id as tag_id, t.name as tag, 'cost_code'::text as tagged_by,
       p.job_number, p.job_name, p.work_date, p.code, p.description, p.unit,
       p.quantity, p.labor_hours, p.equipment_hours, p.card_id, p.status
from field.v_production p
join field.cost_code_tag ct on ct.cost_code_id = p.cost_code_id
join field.tag t on t.id = ct.tag_id
union all
select t.id, t.name, 'job',
       p.job_number, p.job_name, p.work_date, p.code, p.description, p.unit,
       p.quantity, p.labor_hours, p.equipment_hours, p.card_id, p.status
from field.v_production p
join field.job_tag jt on jt.job_number = p.job_number
join field.tag t on t.id = jt.tag_id;
comment on view field.v_tag_rollup is 'Production rows for every tag, through the cost code tag or the job tag.';

revoke all on field.v_card_summary, field.v_production, field.v_signoff_detail, field.v_material_detail, field.v_sub_detail, field.v_tag_rollup from public, anon;
grant select on field.v_card_summary, field.v_production, field.v_signoff_detail, field.v_material_detail, field.v_sub_detail, field.v_tag_rollup to authenticated, service_role;
