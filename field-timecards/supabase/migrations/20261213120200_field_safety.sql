-- APPLIED 2026-12-10 on knaeexnlyfjgpowihcel through the SQL editor, in file order, after approval.
-- Not recorded in supabase_migrations.schema_migrations: do not re-push (see docs/whiteboard-migrations.md).
-- Run after 20261213120100_field_job_setup_workflow.sql (uses field.has_capability).
--
-- Field time cards: safety module from Grant's whiteboard.
--   Forms        field.safety_form_template (traffic_control, safety, erosion, grading_pipe, ...)
--                field.safety_form (filled forms; answers in structured JSONB so they can be mined)
--   Incidents    field.safety_incident + field.safety_incident_collaborator (lock / edit / collaborate)
--   Meetings     field.safety_meeting + field.safety_meeting_attendee
--   Observations field.safety_observation + field.safety_observation_comment (feed with photos)
--   Pre-trip     field.pre_trip_inspection (per unit per day)
--   MSDS / SDS   field.msds_item (optionally tied to a library material)
--   Bonus        field.safety_bonus_record (office only: dollar amounts)
--   Certs        field.employee_cert (certs and skills; Vista HR sync can upsert by source + external_id)
--
-- Additive only: new tables, functions, triggers, policies and grants. Nothing existing is
-- dropped or changed. Schema field only. RLS on every new table; authenticated only; no anon.

begin;

-- ---------------------------------------------------------------------------
-- Forms
-- ---------------------------------------------------------------------------
create table field.safety_form_template (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('traffic_control','safety','erosion','grading','pipe','grading_pipe','jsa','other')),
  name        text not null,
  version     int not null default 1,
  fields      jsonb not null default '[]'::jsonb,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (name, version)
);
comment on table field.safety_form_template is 'Fillable form definitions. fields: [{"key","label","type":"text|number|yes_no|choice|date|photo|signature","required","options":[]}]. A new version is a new row so old answers keep their meaning.';

create table field.safety_form (
  id           uuid primary key default gen_random_uuid(),
  template_id  uuid not null references field.safety_form_template(id),
  kind         text not null,
  job_number   text,
  card_id      uuid references field.time_card(id) on delete set null,
  work_date    date not null default current_date,
  answers      jsonb not null default '{}'::jsonb,
  status       text not null default 'draft' check (status in ('draft','submitted','locked')),
  submitted_by text not null default field.current_email(),
  submitted_at timestamptz,
  locked_by    text,
  locked_at    timestamptz,
  photo_paths  text[] not null default '{}',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index on field.safety_form (job_number, work_date desc);
create index on field.safety_form (kind, work_date desc);
create index safety_form_answers_gin on field.safety_form using gin (answers jsonb_path_ops);
comment on table field.safety_form is 'One filled form. answers is keyed by the template field keys, so reports can query answers->>''key''.';

-- ---------------------------------------------------------------------------
-- Incidents with lock / edit / collaborate
-- ---------------------------------------------------------------------------
create table field.safety_incident (
  id                   uuid primary key default gen_random_uuid(),
  job_number           text,
  occurred_at          timestamptz not null,
  location             text,
  incident_type        text not null check (incident_type in ('injury','near_miss','property_damage','vehicle','environmental','other')),
  severity             text not null default 'minor' check (severity in ('minor','recordable','lost_time','serious')),
  description          text not null,
  injured_employee_id  uuid references field.employee(id) on delete set null,
  card_id              uuid references field.time_card(id) on delete set null,
  details              jsonb not null default '{}'::jsonb,
  status               text not null default 'open' check (status in ('open','under_review','locked','closed')),
  created_by           text not null default field.current_email(),
  locked_by            text,
  locked_at            timestamptz,
  photo_paths          text[] not null default '{}',
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index on field.safety_incident (occurred_at desc);
create index on field.safety_incident (job_number);
comment on table field.safety_incident is 'Incident report. Locked incidents can only be changed (or unlocked) by safety or admin.';

create table field.safety_incident_collaborator (
  incident_id uuid not null references field.safety_incident(id) on delete cascade,
  email       text not null references field.app_user(email) on update cascade on delete cascade,
  can_edit    boolean not null default false,
  added_by    text,
  created_at  timestamptz not null default now(),
  primary key (incident_id, email)
);
comment on table field.safety_incident_collaborator is 'People invited to an incident: view only, or view and edit while it is not locked.';

create or replace function field.can_view_incident(p_id uuid)
returns boolean language sql stable security definer
set search_path = ''
as $$
  select field.is_member() and exists (
    select 1 from field.safety_incident i
    where i.id = p_id
      and (field.is_office() or field.has_capability('safety')
           or i.created_by = field.current_email()
           or exists (select 1 from field.safety_incident_collaborator c where c.incident_id = i.id and c.email = field.current_email()))
  )
$$;

create or replace function field.can_edit_incident(p_id uuid)
returns boolean language sql stable security definer
set search_path = ''
as $$
  select field.is_member() and exists (
    select 1 from field.safety_incident i
    where i.id = p_id
      and (field.has_capability('safety') or field.is_admin()
           or (i.status not in ('locked','closed')
               and (i.created_by = field.current_email()
                    or exists (select 1 from field.safety_incident_collaborator c
                               where c.incident_id = i.id and c.email = field.current_email() and c.can_edit))))
  )
$$;

-- Only safety or admin may lock, unlock or close.
create or replace function field.guard_incident_lock()
returns trigger language plpgsql security definer
set search_path = ''
as $$
begin
  if (new.status in ('locked','closed') or old.status in ('locked','closed'))
     and new.status is distinct from old.status
     and not (field.has_capability('safety') or field.is_admin()) then
    raise exception 'Only safety can lock, unlock or close an incident.';
  end if;
  if new.status = 'locked' and old.status is distinct from 'locked' then
    new.locked_by := field.current_email();
    new.locked_at := now();
  end if;
  return new;
end $$;
create trigger safety_incident_guard_lock before update on field.safety_incident
  for each row execute function field.guard_incident_lock();

-- ---------------------------------------------------------------------------
-- Meetings
-- ---------------------------------------------------------------------------
create table field.safety_meeting (
  id           uuid primary key default gen_random_uuid(),
  job_number   text,
  card_id      uuid references field.time_card(id) on delete set null,
  meeting_date date not null default current_date,
  topic        text not null,
  leader       text,
  notes        text,
  created_by   text not null default field.current_email(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index on field.safety_meeting (meeting_date desc);
comment on table field.safety_meeting is 'Safety / toolbox meeting: date, topic, leader. Attendees in safety_meeting_attendee (usually the crew on the card).';

create table field.safety_meeting_attendee (
  id          uuid primary key default gen_random_uuid(),
  meeting_id  uuid not null references field.safety_meeting(id) on delete cascade,
  employee_id uuid references field.employee(id) on delete set null,
  name        text not null,
  signed_at   timestamptz,
  created_at  timestamptz not null default now()
);
create index on field.safety_meeting_attendee (meeting_id);

-- ---------------------------------------------------------------------------
-- Observations feed
-- ---------------------------------------------------------------------------
create table field.safety_observation (
  id          uuid primary key default gen_random_uuid(),
  job_number  text,
  observed_at timestamptz not null default now(),
  kind        text not null default 'observation' check (kind in ('positive','hazard','near_miss','observation')),
  body        text not null,
  photo_paths text[] not null default '{}',
  created_by  text not null default field.current_email(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index on field.safety_observation (observed_at desc);
comment on table field.safety_observation is 'Short safety observation with photos, shown as a feed.';

create table field.safety_observation_comment (
  id             uuid primary key default gen_random_uuid(),
  observation_id uuid not null references field.safety_observation(id) on delete cascade,
  body           text not null,
  created_by     text not null default field.current_email(),
  created_at     timestamptz not null default now()
);
create index on field.safety_observation_comment (observation_id);

-- ---------------------------------------------------------------------------
-- Pre-trip inspections
-- ---------------------------------------------------------------------------
create table field.pre_trip_inspection (
  id            uuid primary key default gen_random_uuid(),
  equipment_id  uuid not null references field.equipment(id) on delete cascade,
  work_date     date not null default current_date,
  job_number    text,
  card_id       uuid references field.time_card(id) on delete set null,
  inspector     text not null default field.current_email(),
  meter_reading numeric(12,1),
  items         jsonb not null default '{}'::jsonb,
  defects_found boolean not null default false,
  notes         text,
  repair_request_id uuid references field.equipment_repair_request(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (equipment_id, work_date, inspector)
);
create index on field.pre_trip_inspection (work_date desc);
comment on table field.pre_trip_inspection is 'Daily pre-trip checklist per unit. items: {"lights":"ok","brakes":"defect",...}. A defect can open a repair request.';

-- ---------------------------------------------------------------------------
-- MSDS / SDS
-- ---------------------------------------------------------------------------
create table field.msds_item (
  id            uuid primary key default gen_random_uuid(),
  material_id   uuid references field.material(id) on delete set null,
  product_name  text not null,
  manufacturer  text,
  revision_date date,
  storage_path  text,
  url           text,
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (storage_path is not null or url is not null)
);
create index on field.msds_item (material_id);
comment on table field.msds_item is 'Safety data sheet, optionally tied to a library material so it shows on cards that use it.';

-- ---------------------------------------------------------------------------
-- Safety bonus (office only)
-- ---------------------------------------------------------------------------
create table field.safety_bonus_record (
  id           uuid primary key default gen_random_uuid(),
  employee_id  uuid not null references field.employee(id) on delete cascade,
  period_start date not null,
  period_end   date not null,
  rule         text,
  amount       numeric(10,2) check (amount >= 0),
  status       text not null default 'pending' check (status in ('pending','approved','paid','forfeited')),
  notes        text,
  source       text not null default 'manual' check (source in ('manual','csv','viewpoint','heavyjob','heavybid','hcss_api','test')),
  external_id  text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (period_end >= period_start),
  unique (source, external_id)
);
create index on field.safety_bonus_record (employee_id, period_start);
comment on table field.safety_bonus_record is 'Safety bonus per employee per period. Source and rule still to be confirmed by Grant. Dollar amounts: office only.';

-- ---------------------------------------------------------------------------
-- Certs and skills
-- ---------------------------------------------------------------------------
create table field.employee_cert (
  id          uuid primary key default gen_random_uuid(),
  employee_id uuid not null references field.employee(id) on delete cascade,
  kind        text not null default 'cert' check (kind in ('cert','skill','training','license')),
  name        text not null,
  number      text,
  level       text,
  issuer      text,
  issued_on   date,
  expires_on  date,
  source      text not null default 'manual' check (source in ('manual','csv','viewpoint','heavyjob','heavybid','hcss_api','test')),
  external_id text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (source, external_id)
);
create index on field.employee_cert (employee_id);
create index on field.employee_cert (expires_on) where expires_on is not null;
comment on table field.employee_cert is 'Employee certs, skills, training and licenses. Vista HR sync upserts by (source, external_id).';

-- ---------------------------------------------------------------------------
-- Triggers and RLS switch-on
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['safety_form_template','safety_form','safety_incident','safety_meeting','safety_observation',
                           'pre_trip_inspection','msds_item','safety_bonus_record','employee_cert'] loop
    execute format('create trigger %I before update on field.%I for each row execute function field.touch_updated_at()', t || '_touch', t);
  end loop;
  foreach t in array array['safety_form_template','safety_form','safety_incident','safety_incident_collaborator','safety_meeting',
                           'safety_meeting_attendee','safety_observation','safety_observation_comment','pre_trip_inspection',
                           'msds_item','safety_bonus_record','employee_cert'] loop
    execute format('create trigger %I after insert or update or delete on field.%I for each row execute function field.audit()', t || '_audit', t);
    execute format('alter table field.%I enable row level security', t);
    execute format('alter table field.%I force row level security', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- RLS policies (authenticated only)
-- ---------------------------------------------------------------------------
-- Templates and SDS: members read; office or safety writes.
do $$
declare t text;
begin
  foreach t in array array['safety_form_template','msds_item'] loop
    execute format('create policy %I on field.%I for select to authenticated using ((select field.is_member()))', t || '_read', t);
    execute format('create policy %I on field.%I for insert to authenticated with check ((select field.is_office()) or (select field.has_capability(''safety'')))', t || '_ins', t);
    execute format('create policy %I on field.%I for update to authenticated using ((select field.is_office()) or (select field.has_capability(''safety''))) with check ((select field.is_office()) or (select field.has_capability(''safety'')))', t || '_upd', t);
    execute format('create policy %I on field.%I for delete to authenticated using ((select field.is_office()) or (select field.has_capability(''safety'')))', t || '_del', t);
  end loop;
end $$;

-- Filled forms: members read; anyone files their own; author edits until submitted;
-- office or safety can edit and lock.
create policy safety_form_read on field.safety_form for select to authenticated using ((select field.is_member()));
create policy safety_form_ins on field.safety_form for insert to authenticated
  with check ((select field.is_member()) and submitted_by = (select field.current_email()));
create policy safety_form_upd on field.safety_form for update to authenticated
  using ((select field.is_office()) or (select field.has_capability('safety'))
         or (submitted_by = (select field.current_email()) and status = 'draft'))
  with check ((select field.is_office()) or (select field.has_capability('safety'))
              or (submitted_by = (select field.current_email()) and status in ('draft','submitted')));
create policy safety_form_del on field.safety_form for delete to authenticated
  using ((select field.is_office()) or (submitted_by = (select field.current_email()) and status = 'draft'));

-- Incidents: see the helper functions above.
create policy safety_incident_read on field.safety_incident for select to authenticated using (field.can_view_incident(id));
create policy safety_incident_ins on field.safety_incident for insert to authenticated
  with check ((select field.is_member()) and created_by = (select field.current_email()));
create policy safety_incident_upd on field.safety_incident for update to authenticated
  using (field.can_edit_incident(id)) with check ((select field.is_member()));
create policy safety_incident_del on field.safety_incident for delete to authenticated using ((select field.is_admin()));

create policy safety_incident_collaborator_read on field.safety_incident_collaborator for select to authenticated using (field.can_view_incident(incident_id));
create policy safety_incident_collaborator_ins on field.safety_incident_collaborator for insert to authenticated with check (field.can_edit_incident(incident_id));
create policy safety_incident_collaborator_upd on field.safety_incident_collaborator for update to authenticated
  using (field.can_edit_incident(incident_id)) with check (field.can_edit_incident(incident_id));
create policy safety_incident_collaborator_del on field.safety_incident_collaborator for delete to authenticated using (field.can_edit_incident(incident_id));

-- Meetings, observations, pre-trips: members read and add their own; author or office edits.
create policy safety_meeting_read on field.safety_meeting for select to authenticated using ((select field.is_member()));
create policy safety_meeting_ins on field.safety_meeting for insert to authenticated with check ((select field.is_member()) and created_by = (select field.current_email()));
create policy safety_meeting_upd on field.safety_meeting for update to authenticated
  using ((select field.is_office()) or created_by = (select field.current_email())) with check ((select field.is_member()));
create policy safety_meeting_del on field.safety_meeting for delete to authenticated using ((select field.is_office()) or created_by = (select field.current_email()));

create policy safety_meeting_attendee_read on field.safety_meeting_attendee for select to authenticated using ((select field.is_member()));
create policy safety_meeting_attendee_write on field.safety_meeting_attendee for all to authenticated
  using (exists (select 1 from field.safety_meeting m where m.id = meeting_id and ((select field.is_office()) or m.created_by = (select field.current_email()))))
  with check (exists (select 1 from field.safety_meeting m where m.id = meeting_id and ((select field.is_office()) or m.created_by = (select field.current_email()))));

create policy safety_observation_read on field.safety_observation for select to authenticated using ((select field.is_member()));
create policy safety_observation_ins on field.safety_observation for insert to authenticated with check ((select field.is_member()) and created_by = (select field.current_email()));
create policy safety_observation_upd on field.safety_observation for update to authenticated
  using ((select field.is_office()) or (select field.has_capability('safety')) or created_by = (select field.current_email())) with check ((select field.is_member()));
create policy safety_observation_del on field.safety_observation for delete to authenticated
  using ((select field.is_office()) or (select field.has_capability('safety')) or created_by = (select field.current_email()));

create policy safety_observation_comment_read on field.safety_observation_comment for select to authenticated using ((select field.is_member()));
create policy safety_observation_comment_ins on field.safety_observation_comment for insert to authenticated with check ((select field.is_member()) and created_by = (select field.current_email()));
create policy safety_observation_comment_del on field.safety_observation_comment for delete to authenticated
  using ((select field.is_office()) or created_by = (select field.current_email()));

create policy pre_trip_inspection_read on field.pre_trip_inspection for select to authenticated using ((select field.is_member()));
create policy pre_trip_inspection_ins on field.pre_trip_inspection for insert to authenticated with check ((select field.is_member()) and inspector = (select field.current_email()));
create policy pre_trip_inspection_upd on field.pre_trip_inspection for update to authenticated
  using ((select field.is_office()) or (select field.has_capability('shop')) or inspector = (select field.current_email())) with check ((select field.is_member()));
create policy pre_trip_inspection_del on field.pre_trip_inspection for delete to authenticated using ((select field.is_office()));

-- Safety bonus: office reads, admin writes (dollars).
create policy safety_bonus_record_read on field.safety_bonus_record for select to authenticated using ((select field.is_office()));
create policy safety_bonus_record_ins on field.safety_bonus_record for insert to authenticated with check ((select field.is_admin()));
create policy safety_bonus_record_upd on field.safety_bonus_record for update to authenticated using ((select field.is_admin())) with check ((select field.is_admin()));
create policy safety_bonus_record_del on field.safety_bonus_record for delete to authenticated using ((select field.is_admin()));

-- Certs: members read; office or safety writes.
create policy employee_cert_read on field.employee_cert for select to authenticated using ((select field.is_member()));
create policy employee_cert_ins on field.employee_cert for insert to authenticated with check ((select field.is_office()) or (select field.has_capability('safety')));
create policy employee_cert_upd on field.employee_cert for update to authenticated
  using ((select field.is_office()) or (select field.has_capability('safety'))) with check ((select field.is_office()) or (select field.has_capability('safety')));
create policy employee_cert_del on field.employee_cert for delete to authenticated using ((select field.is_office()) or (select field.has_capability('safety')));

-- ---------------------------------------------------------------------------
-- Grants (authenticated + service_role only; no anon)
-- ---------------------------------------------------------------------------
grant select, insert, update, delete on
  field.safety_form_template, field.safety_form, field.safety_incident, field.safety_incident_collaborator,
  field.safety_meeting, field.safety_meeting_attendee, field.safety_observation, field.pre_trip_inspection,
  field.msds_item, field.safety_bonus_record, field.employee_cert
  to authenticated;
grant select, insert, delete on field.safety_observation_comment to authenticated;
grant all on
  field.safety_form_template, field.safety_form, field.safety_incident, field.safety_incident_collaborator,
  field.safety_meeting, field.safety_meeting_attendee, field.safety_observation, field.safety_observation_comment,
  field.pre_trip_inspection, field.msds_item, field.safety_bonus_record, field.employee_cert
  to service_role;
grant execute on function field.can_view_incident(uuid), field.can_edit_incident(uuid) to authenticated, service_role;
revoke execute on function field.can_view_incident(uuid), field.can_edit_incident(uuid), field.guard_incident_lock() from public, anon;

commit;
