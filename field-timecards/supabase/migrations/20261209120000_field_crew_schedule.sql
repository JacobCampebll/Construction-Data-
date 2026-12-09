-- Field time cards: foremen from the crew schedule (public.crew_schedule, read only).
-- 1. The office can start a card for any scheduled foreman, even one with no app login yet.
-- 2. Foreman pick lists come from the crew schedule.
-- 3. Scheduled-but-no-card check by foreman and date.
-- Schema field only; public.crew_schedule is read, never changed.

-- 1. A card may belong to a foreman with no login. foreman_email stays the owner when there is one.
alter table field.time_card alter column foreman_email drop not null;
create unique index time_card_unowned_uq
  on field.time_card (upper(trim(foreman_name)), job_number, work_date, shift)
  where foreman_email is null;
comment on column field.time_card.foreman_email is
  'Sign-in email of the foreman who owns the card. Empty when the office keeps the card for a scheduled foreman who has no login yet.';

alter table field.app_user add column crew_name text;
comment on column field.app_user.crew_name is
  'Foreman name exactly as the crew schedule spells it, when it differs from display_name. Links the login to scheduled days and to cards kept by name.';

-- When a login is linked to a crew name (or display name), hand over cards the office kept under that name.
create or replace function field.claim_named_cards()
returns trigger language plpgsql security definer
set search_path = ''
as $$
begin
  if new.active and new.role = 'foreman' then
    perform set_config('field.workflow', 'on', true);
    update field.time_card c
       set foreman_email = new.email
     where c.foreman_email is null
       and upper(trim(c.foreman_name)) in (upper(trim(new.display_name)), upper(trim(coalesce(new.crew_name, new.display_name))));
    perform set_config('field.workflow', '', true);
  end if;
  return null;
end $$;
revoke all on function field.claim_named_cards() from public, anon, authenticated;

create trigger app_user_claim_cards
  after insert or update of crew_name, display_name, active, role on field.app_user
  for each row execute function field.claim_named_cards();

-- 2. Crew schedule, latest report only for each work date (a newer report replaces an older one).
create or replace view field.v_crew_schedule as
with latest as (
  select work_date, max(report_date) as report_date
  from public.crew_schedule group by work_date
)
select
  s.id,
  s.work_date,
  initcap(lower(trim(s.foreman_name))) as foreman_name,
  upper(trim(s.foreman_name))          as foreman_key,
  s.superintendent_code,
  s.job_name,
  s.line_no,
  s.report_date
from public.crew_schedule s
join latest l on l.work_date = s.work_date and l.report_date = s.report_date
where (select field.is_member());
comment on view field.v_crew_schedule is 'Crew schedule (foreman, superintendent, job, work date) from the latest report for each date. Read only.';

-- Foremen for pick lists: everyone on the crew schedule, linked to their login when there is one.
create or replace view field.v_foremen as
with names as (
  select upper(trim(foreman_name)) as foreman_key,
         max(work_date) as last_scheduled,
         (array_agg(superintendent_code order by work_date desc))[1] as superintendent_code
  from public.crew_schedule group by 1
)
select
  n.foreman_key,
  coalesce(u.display_name, initcap(lower(n.foreman_key))) as foreman_name,
  u.email,
  n.superintendent_code,
  n.last_scheduled
from names n
left join lateral (
  select a.email, a.display_name from field.app_user a
  where a.active and upper(trim(coalesce(a.crew_name, a.display_name))) = n.foreman_key
  order by (a.crew_name is not null) desc limit 1
) u on true
where (select field.is_office());
comment on view field.v_foremen is 'Foremen on the crew schedule, with their app login when one is linked. Office only.';

-- 3. Scheduled foremen by date, with the cards they have (or none).
create or replace view field.v_schedule_status as
with sched as (
  select work_date, foreman_key, min(foreman_name) as foreman_name,
         min(superintendent_code) as superintendent_code,
         string_agg(job_name, ' / ' order by line_no) as scheduled_jobs
  from field.v_crew_schedule
  group by work_date, foreman_key
),
login as (
  select f.foreman_key, f.email from field.v_foremen f where f.email is not null
)
select
  s.work_date,
  s.foreman_key,
  s.foreman_name,
  s.superintendent_code,
  s.scheduled_jobs,
  count(c.id)                                                    as card_count,
  count(c.id) filter (where c.status = 'draft')                  as draft_count,
  count(c.id) filter (where c.status = 'submitted')              as submitted_count,
  count(c.id) filter (where c.status in ('approved','sent_to_payroll')) as approved_count,
  count(c.id) filter (where c.status = 'rejected')               as rejected_count,
  coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'job_number', c.job_number, 'job_name', c.job_name, 'shift', c.shift, 'status', c.status)
           order by c.job_number, c.shift) filter (where c.id is not null), '[]'::jsonb) as cards
from sched s
left join login l on l.foreman_key = s.foreman_key
left join field.time_card c
  on c.work_date = s.work_date
 and (upper(trim(c.foreman_name)) = s.foreman_key or (l.email is not null and c.foreman_email = l.email))
where (select field.is_office())
group by s.work_date, s.foreman_key, s.foreman_name, s.superintendent_code, s.scheduled_jobs;
comment on view field.v_schedule_status is 'Each scheduled foreman and date with the time cards entered for it; card_count 0 = scheduled but no card. Office only.';

revoke all on field.v_crew_schedule, field.v_foremen, field.v_schedule_status from public, anon;
grant select on field.v_crew_schedule, field.v_foremen, field.v_schedule_status to authenticated, service_role;
