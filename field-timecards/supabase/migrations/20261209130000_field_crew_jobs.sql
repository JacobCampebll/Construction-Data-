-- Field time cards: job numbers for crew schedule entries.
-- The crew schedule names jobs in shorthand ("Ashtree", "GDK / Sanctuary"). Job numbers, names and
-- customers come from the MMR (public.mmr_job, read only). Each shorthand name is matched to MMR jobs
-- by its words; the office confirms or corrects the match once in Setup (field.crew_job_link).

create table field.crew_job_link (
  crew_job    text primary key check (crew_job = upper(trim(crew_job)) and crew_job <> ''),
  job_number  text,
  not_a_job   boolean not null default false,
  note        text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (not (not_a_job and job_number is not null))
);
comment on table field.crew_job_link is 'Confirmed job number for a crew schedule job name (upper case). not_a_job marks entries such as PTO or shop days.';

create trigger crew_job_link_touch before update on field.crew_job_link for each row execute function field.touch_updated_at();
create trigger crew_job_link_audit after insert or update or delete on field.crew_job_link for each row execute function field.audit();
alter table field.crew_job_link enable row level security;
alter table field.crew_job_link force row level security;
create policy crew_job_link_read on field.crew_job_link for select to authenticated using ((select field.is_member()));
create policy crew_job_link_ins on field.crew_job_link for insert to authenticated with check ((select field.is_office()));
create policy crew_job_link_upd on field.crew_job_link for update to authenticated using ((select field.is_office())) with check ((select field.is_office()));
create policy crew_job_link_del on field.crew_job_link for delete to authenticated using ((select field.is_office()));
grant select, insert, update, delete on field.crew_job_link to authenticated;
grant all on field.crew_job_link to service_role;
revoke all on field.crew_job_link from anon;

-- MMR jobs, latest report row per job, with the superintendent's initials.
create or replace view field.v_mmr_jobs as
select distinct on (j.job_number)
  j.job_number,
  j.job_name,
  j.customer,
  j.superintendent,
  j.pm,
  j.completion_date,
  j.report_date,
  upper(left(split_part(trim(j.superintendent), ' ', 1), 1)
        || left(regexp_replace(trim(j.superintendent), '^.*\s', ''), 1)) as superintendent_code
from public.mmr_job j
where (select field.is_member())
order by j.job_number, j.report_date desc;
comment on view field.v_mmr_jobs is 'MMR jobs (number, name, customer, superintendent) from the latest report. Read only.';

-- Each distinct job name on the crew schedule, split on "/", with suggested MMR jobs.
create or replace view field.v_crew_job_suggest as
with parts as (
  select upper(trim(p)) as crew_job,
         min(trim(p)) as crew_job_text,
         array_agg(distinct s.superintendent_code) filter (where s.superintendent_code is not null) as superintendent_codes,
         max(s.work_date) as last_scheduled,
         count(*) as times_scheduled
  from public.crew_schedule s
  cross join lateral regexp_split_to_table(s.job_name, '/+') p
  where trim(p) <> ''
  group by 1
),
words as (
  select p.crew_job, w
  from parts p cross join lateral regexp_split_to_table(p.crew_job, '[^A-Z0-9]+') w
  where length(w) >= 3
    and w not in ('THE','AND','WITH','JOB','JOBS','PTO','MISC','CLEANUP','ROAD','SHOP','PADS','SIGNS','DRAINS','ROOF',
                  'CLEARING','ENTRANCE','EROSION','CULVERT','PAVING','PHASE','UNIT','DEVELOPMENT','PARKING','LOT')
),
hits as (
  select w.crew_job, j.job_number, j.job_name, j.customer, j.superintendent_code, count(*) as words_matched
  from words w
  join field.v_mmr_jobs j on upper(j.job_name) ~ ('\m' || w.w || '\M')
  group by 1, 2, 3, 4, 5
)
select
  p.crew_job,
  p.crew_job_text,
  p.superintendent_codes,
  p.last_scheduled,
  p.times_scheduled,
  l.job_number  as linked_job_number,
  lj.job_name   as linked_job_name,
  coalesce(l.not_a_job, false) as not_a_job,
  l.note,
  coalesce((
    select jsonb_agg(jsonb_build_object('job_number', h.job_number, 'job_name', h.job_name, 'customer', h.customer,
                                        'superintendent_code', h.superintendent_code)
                     order by (h.superintendent_code = any(p.superintendent_codes)) desc, h.words_matched desc, h.job_number desc)
    from hits h where h.crew_job = p.crew_job), '[]'::jsonb) as suggestions,
  -- the job number to use: the confirmed link, else the only suggestion
  case
    when l.not_a_job then null
    when l.job_number is not null then l.job_number
    when (select count(*) from hits h where h.crew_job = p.crew_job) = 1
      then (select h.job_number from hits h where h.crew_job = p.crew_job)
  end as job_number,
  case
    when l.not_a_job then 'not_a_job'
    when l.job_number is not null then 'confirmed'
    when (select count(*) from hits h where h.crew_job = p.crew_job) = 1 then 'suggested'
    when (select count(*) from hits h where h.crew_job = p.crew_job) > 1 then 'choose'
    else 'no_match'
  end as match_state
from parts p
left join field.crew_job_link l on l.crew_job = p.crew_job
left join field.v_mmr_jobs lj on lj.job_number = l.job_number
where (select field.is_member());
comment on view field.v_crew_job_suggest is 'Crew schedule job names with suggested MMR jobs and the confirmed link. match_state: confirmed, suggested (one match), choose (several), no_match, not_a_job.';

-- Crew schedule lines, one row per job named on the line, with the job number when known.
create or replace view field.v_crew_schedule_jobs as
select
  s.id as crew_schedule_id,
  s.work_date,
  s.foreman_name,
  s.foreman_key,
  s.superintendent_code,
  s.line_no,
  trim(p.part) as crew_job_text,
  p.ord,
  g.job_number,
  j.job_name,
  j.customer,
  coalesce(g.match_state, 'no_match') as match_state
from field.v_crew_schedule s
cross join lateral regexp_split_to_table(s.job_name, '/+') with ordinality as p(part, ord)
left join field.v_crew_job_suggest g on g.crew_job = upper(trim(p.part))
left join field.v_mmr_jobs j on j.job_number = g.job_number
where trim(p.part) <> '';
comment on view field.v_crew_schedule_jobs is 'Crew schedule by foreman and date, one row per job named, with the MMR job number when it is confirmed or unambiguous.';

-- Status by foreman and day now also lists the scheduled job numbers and flags cards on other jobs.
drop view field.v_schedule_status;
create view field.v_schedule_status as
with sched as (
  select work_date, foreman_key, min(foreman_name) as foreman_name,
         min(superintendent_code) as superintendent_code,
         string_agg(job_name, ' / ' order by line_no) as scheduled_jobs
  from field.v_crew_schedule
  group by work_date, foreman_key
),
sched_jobs as (
  select work_date, foreman_key,
         jsonb_agg(jsonb_build_object('text', crew_job_text, 'job_number', job_number, 'job_name', job_name, 'match_state', match_state)
                   order by line_no, ord) as jobs,
         array_agg(distinct job_number) filter (where job_number is not null) as job_numbers,
         bool_and(job_number is not null or match_state = 'not_a_job') as all_known
  from field.v_crew_schedule_jobs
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
  coalesce(sj.jobs, '[]'::jsonb)          as scheduled_job_list,
  coalesce(sj.job_numbers, '{}'::text[])  as scheduled_job_numbers,
  count(c.id)                                                    as card_count,
  count(c.id) filter (where c.status = 'draft')                  as draft_count,
  count(c.id) filter (where c.status = 'submitted')              as submitted_count,
  count(c.id) filter (where c.status in ('approved','sent_to_payroll')) as approved_count,
  count(c.id) filter (where c.status = 'rejected')               as rejected_count,
  count(c.id) filter (where sj.all_known and not (c.job_number = any(coalesce(sj.job_numbers, '{}')))) as off_schedule_count,
  coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'job_number', c.job_number, 'job_name', c.job_name, 'shift', c.shift, 'status', c.status,
                                        'on_schedule', case when c.job_number = any(coalesce(sj.job_numbers, '{}')) then true when sj.all_known then false end)
           order by c.job_number, c.shift) filter (where c.id is not null), '[]'::jsonb) as cards
from sched s
left join sched_jobs sj on sj.work_date = s.work_date and sj.foreman_key = s.foreman_key
left join login l on l.foreman_key = s.foreman_key
left join field.time_card c
  on c.work_date = s.work_date
 and (upper(trim(c.foreman_name)) = s.foreman_key or (l.email is not null and c.foreman_email = l.email))
where (select field.is_office())
group by s.work_date, s.foreman_key, s.foreman_name, s.superintendent_code, s.scheduled_jobs, sj.jobs, sj.job_numbers, sj.all_known;
comment on view field.v_schedule_status is 'Each scheduled foreman and date with the scheduled job numbers and the time cards entered; card_count 0 = scheduled but no card; off_schedule_count = cards on a job not on the schedule. Office only.';

revoke all on field.v_mmr_jobs, field.v_crew_job_suggest, field.v_crew_schedule_jobs, field.v_schedule_status from public, anon;
grant select on field.v_mmr_jobs, field.v_crew_job_suggest, field.v_crew_schedule_jobs, field.v_schedule_status to authenticated, service_role;
