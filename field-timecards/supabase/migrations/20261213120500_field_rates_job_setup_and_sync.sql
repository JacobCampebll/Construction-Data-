-- TACCon Database Pass, file 3 of 3: rate columns and Shift 4, per-job setup table, the
-- zero-migration settings moved into real columns, transaction tags, per-user prefs and report
-- templates, meeting status / agenda / signatures, and the Project Controls templates.
-- Idempotent and additive. Nothing is deleted; no TEST row is touched.
-- Three constraints are WIDENED (old one replaced by a looser one, every existing row still valid):
--   field.time_card shift 1-3 -> 1-4; field.tag applies_to + 'transaction';
--   field.rate_set_rate unique (set, kind, item, effective_from) -> (set, kind, item, shift, effective_from).
-- Every new table: RLS enabled + forced, policies to authenticated only, no anon grant.

begin;

-- ---------------------------------------------------------------------------------------------
-- 1. Rate set rates: shift, 2nd OT, equipment ownership (Rate 2) / operating (Rate 3)
-- ---------------------------------------------------------------------------------------------
alter table field.rate_set_rate add column if not exists shift          smallint not null default 1;
alter table field.rate_set_rate add column if not exists ot2_rate       numeric(10,2);
alter table field.rate_set_rate add column if not exists ownership_rate numeric(10,2);
alter table field.rate_set_rate add column if not exists operating_rate numeric(10,2);

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'field.rate_set_rate'::regclass and conname = 'rate_set_rate_shift_check') then
    alter table field.rate_set_rate add constraint rate_set_rate_shift_check check (shift between 1 and 4);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'field.rate_set_rate'::regclass and conname = 'rate_set_rate_extra_rates_check') then
    alter table field.rate_set_rate add constraint rate_set_rate_extra_rates_check
      check ((ot2_rate is null or ot2_rate >= 0) and (ownership_rate is null or ownership_rate >= 0) and (operating_rate is null or operating_rate >= 0));
  end if;
end $$;

create unique index if not exists rate_set_rate_shift_uniq
  on field.rate_set_rate (rate_set_id, kind, coalesce(pay_class_id, equipment_id), shift, effective_from);
drop index if exists field.rate_set_rate_uniq;  -- replaced by rate_set_rate_shift_uniq (adds shift)

-- Time cards: allow Shift 4 (existing shifts 1-3 unchanged).
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'field.time_card'::regclass and conname = 'time_card_shift_1_4_check') then
    alter table field.time_card add constraint time_card_shift_1_4_check check (shift between 1 and 4);
    alter table field.time_card drop constraint if exists time_card_shift_check;
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 2. Columns that replace settings JSON (FB-UNION in file 2, FB-RENTAL, FB-VENDOR, FB-CADJ,
--    FB-HCEQ, FB-FREEFORM). Existing setting keys stay readable; none of them exist yet.
-- ---------------------------------------------------------------------------------------------
alter table field.equipment       add column if not exists is_rental boolean not null default false;
alter table field.vendor          add column if not exists description text;
alter table field.vendor          add column if not exists address text;
alter table field.vendor          add column if not exists phone text;
alter table field.cost_adjustment add column if not exists description text;
alter table field.cost_adjustment add column if not exists cost_code text;
alter table field.hour_code       add column if not exists equipment_cost text;
alter table field.signoff_question add column if not exists answer_type text not null default 'yesno';
alter table field.card_signoff    add column if not exists answer_text text;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'field.hour_code'::regclass and conname = 'hour_code_equipment_cost_check') then
    alter table field.hour_code add constraint hour_code_equipment_cost_check
      check (equipment_cost is null or equipment_cost in ('Total Rate','Ownership Rate','Operating Rate','None'));
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'field.signoff_question'::regclass and conname = 'signoff_question_answer_type_check') then
    alter table field.signoff_question add constraint signoff_question_answer_type_check check (answer_type in ('yesno','free'));
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 3. Per-job setup (replaces the single setting job_setup JSON for all jobs, FB-JOB / FB-JOBSET)
-- ---------------------------------------------------------------------------------------------
create table if not exists field.job_setup (
  job_number          text primary key,
  equipment_rate_set  text,
  tm_labor_sheet      text,
  tm_equipment_sheet  text,
  markup_sheet        text,
  premium_factor      numeric(6,3) not null default 1 check (premium_factor >= 0),
  warning_template    text,
  heavybid_code       text,
  notes               text,
  address1            text,
  address2            text,
  city                text,
  state               text,
  zip                 text,
  extra               jsonb not null default '{}'::jsonb,
  updated_by          text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

-- ---------------------------------------------------------------------------------------------
-- 4. Transaction tags (FB-C): tags on a card's cost code line
-- ---------------------------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'field.tag'::regclass and conname = 'tag_applies_to_v2_check') then
    alter table field.tag add constraint tag_applies_to_v2_check check (applies_to in ('any','cost_code','job','transaction'));
    alter table field.tag drop constraint if exists tag_applies_to_check;
  end if;
end $$;

create table if not exists field.card_cost_code_tag (
  card_cost_code_id uuid not null references field.card_cost_code(id) on delete cascade,
  tag_id            uuid not null references field.tag(id) on delete cascade,
  card_id           uuid not null references field.time_card(id) on delete cascade,
  created_by        text,
  created_at        timestamptz not null default now(),
  primary key (card_cost_code_id, tag_id)
);
create index if not exists card_cost_code_tag_tag_id_idx  on field.card_cost_code_tag (tag_id);
create index if not exists card_cost_code_tag_card_id_idx on field.card_cost_code_tag (card_id);

-- card_id always comes from the cost code line (so RLS can trust it).
create or replace function field.card_cost_code_tag_fill()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  select cc.card_id into new.card_id from field.card_cost_code cc where cc.id = new.card_cost_code_id;
  if new.card_id is null then raise exception 'Cost code line not found.'; end if;
  new.created_by := coalesce(nullif(field.current_email(), ''), new.created_by);
  return new;
end $$;
revoke execute on function field.card_cost_code_tag_fill() from public, anon;
grant  execute on function field.card_cost_code_tag_fill() to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 5. Per-user UI prefs and saved report templates (follow the user across devices)
-- ---------------------------------------------------------------------------------------------
create table if not exists field.user_pref (
  email      text not null,
  key        text not null check (key <> ''),
  value      jsonb,
  updated_at timestamptz not null default now(),
  primary key (email, key)
);

create table if not exists field.report_template (
  id          uuid primary key default gen_random_uuid(),
  owner_email text not null,
  report      text not null check (report <> ''),
  name        text not null check (name <> ''),
  filters     jsonb not null default '{}'::jsonb,
  is_default  boolean not null default false,
  is_shared   boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (owner_email, report, name)
);
create index if not exists report_template_report_idx on field.report_template (report);

-- ---------------------------------------------------------------------------------------------
-- 6. Meetings: status, agenda, attendee signature (FB-MEETSTATE, FB-AGENDA, FB-SIG)
-- ---------------------------------------------------------------------------------------------
alter table field.safety_meeting          add column if not exists status text;
alter table field.safety_meeting          add column if not exists agenda jsonb;
alter table field.safety_meeting_attendee add column if not exists signature_path text;
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'field.safety_meeting'::regclass and conname = 'safety_meeting_status_check') then
    alter table field.safety_meeting add constraint safety_meeting_status_check
      check (status is null or status in ('open','scheduled','completed','cancelled'));
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 7. Triggers, RLS, grants for the new tables
-- ---------------------------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['job_setup','user_pref','report_template'] loop
    if not exists (select 1 from pg_trigger where tgrelid = format('field.%I', t)::regclass and tgname = t || '_touch') then
      execute format('create trigger %I before update on field.%I for each row execute function field.touch_updated_at()', t || '_touch', t);
    end if;
  end loop;
  foreach t in array array['job_setup','card_cost_code_tag','report_template'] loop
    if not exists (select 1 from pg_trigger where tgrelid = format('field.%I', t)::regclass and tgname = t || '_audit') then
      execute format('create trigger %I after insert or update or delete on field.%I for each row execute function field.audit()', t || '_audit', t);
    end if;
  end loop;
  if not exists (select 1 from pg_trigger where tgrelid = 'field.card_cost_code_tag'::regclass and tgname = 'card_cost_code_tag_fill') then
    create trigger card_cost_code_tag_fill before insert or update on field.card_cost_code_tag
      for each row execute function field.card_cost_code_tag_fill();
  end if;
  foreach t in array array['job_setup','card_cost_code_tag','user_pref','report_template'] loop
    execute format('alter table field.%I enable row level security', t);
    execute format('alter table field.%I force row level security', t);
    execute format('revoke all on field.%I from public, anon', t);
    execute format('grant select, insert, update, delete on field.%I to authenticated, service_role', t);
  end loop;
end $$;

-- Policies (drop-if-exists + create keeps re-runs clean; these are new policy names only).
-- job_setup: members read, office writes.
drop policy if exists job_setup_read on field.job_setup;
drop policy if exists job_setup_ins  on field.job_setup;
drop policy if exists job_setup_upd  on field.job_setup;
drop policy if exists job_setup_del  on field.job_setup;
create policy job_setup_read on field.job_setup for select to authenticated using ((select field.is_member()));
create policy job_setup_ins  on field.job_setup for insert to authenticated with check ((select field.is_office()));
create policy job_setup_upd  on field.job_setup for update to authenticated using ((select field.is_office())) with check ((select field.is_office()));
create policy job_setup_del  on field.job_setup for delete to authenticated using ((select field.is_office()));

-- card_cost_code_tag: follows the card.
drop policy if exists card_cost_code_tag_read on field.card_cost_code_tag;
drop policy if exists card_cost_code_tag_ins  on field.card_cost_code_tag;
drop policy if exists card_cost_code_tag_upd  on field.card_cost_code_tag;
drop policy if exists card_cost_code_tag_del  on field.card_cost_code_tag;
create policy card_cost_code_tag_read on field.card_cost_code_tag for select to authenticated using (field.can_view_card(card_id));
create policy card_cost_code_tag_ins  on field.card_cost_code_tag for insert to authenticated with check (field.can_edit_card(card_id));
create policy card_cost_code_tag_upd  on field.card_cost_code_tag for update to authenticated using (field.can_edit_card(card_id)) with check (field.can_edit_card(card_id));
create policy card_cost_code_tag_del  on field.card_cost_code_tag for delete to authenticated using (field.can_edit_card(card_id));

-- user_pref: own rows only.
drop policy if exists user_pref_own on field.user_pref;
create policy user_pref_own on field.user_pref for all to authenticated
  using ((select field.is_member()) and email = (select field.current_email()))
  with check ((select field.is_member()) and email = (select field.current_email()));

-- report_template: owner reads/writes; shared ones readable by every member.
drop policy if exists report_template_read on field.report_template;
drop policy if exists report_template_ins  on field.report_template;
drop policy if exists report_template_upd  on field.report_template;
drop policy if exists report_template_del  on field.report_template;
create policy report_template_read on field.report_template for select to authenticated
  using ((select field.is_member()) and (owner_email = (select field.current_email()) or is_shared));
create policy report_template_ins on field.report_template for insert to authenticated
  with check ((select field.is_member()) and owner_email = (select field.current_email()));
create policy report_template_upd on field.report_template for update to authenticated
  using ((select field.is_member()) and owner_email = (select field.current_email()))
  with check ((select field.is_member()) and owner_email = (select field.current_email()));
create policy report_template_del on field.report_template for delete to authenticated
  using ((select field.is_member()) and owner_email = (select field.current_email()));

-- ---------------------------------------------------------------------------------------------
-- 8. Project Controls templates (same rows the "Set up Project Controls" button makes,
--    src/lib/projectControls.js PC_TEMPLATE_DEFS / pcTemplateRows)
-- ---------------------------------------------------------------------------------------------
insert into field.safety_form_template (kind, name, version, fields, active)
values
  ('other', 'Project Controls · Issue', 1, '[
    {"key":"title","label":"Title","type":"text","required":true},
    {"key":"description","label":"Description","type":"text"},
    {"key":"priority","label":"Priority","type":"choice","options":["Low","Normal","High"]},
    {"key":"assigned_to","label":"Assigned to","type":"text"},
    {"key":"due_date","label":"Due date","type":"date"},
    {"key":"status","label":"Status","type":"choice","options":["Open","In Progress","Closed"]}
  ]'::jsonb, true),
  ('other', 'Project Controls · RFI', 1, '[
    {"key":"number","label":"Number","type":"text"},
    {"key":"subject","label":"Subject","type":"text","required":true},
    {"key":"question","label":"Question","type":"text","required":true},
    {"key":"to","label":"To","type":"text"},
    {"key":"due_date","label":"Due date","type":"date"},
    {"key":"answer","label":"Answer","type":"text"},
    {"key":"status","label":"Status","type":"choice","options":["Open","Answered","Closed"]}
  ]'::jsonb, true),
  ('other', 'Project Controls · Dig Permit', 1, '[
    {"key":"ticket_no","label":"Ticket no.","type":"text","required":true},
    {"key":"locate_company","label":"Utility locate company","type":"text"},
    {"key":"called_on","label":"Called on","type":"date"},
    {"key":"valid_from","label":"Valid from","type":"date"},
    {"key":"expires_on","label":"Expires on","type":"date"},
    {"key":"locations","label":"Locations","type":"text"},
    {"key":"status","label":"Status","type":"choice","options":["Requested","Clear","Expired"]}
  ]'::jsonb, true)
on conflict (name, version) do nothing;

commit;
