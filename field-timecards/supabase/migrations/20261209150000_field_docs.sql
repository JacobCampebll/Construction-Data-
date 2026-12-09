-- Field time cards: job documents (plans, specs, permits, traffic control layouts) and a job photo list.
-- Files live in the private storage bucket; the Netlify function hands out short-lived links
-- only after the database (RLS) has allowed the request.

create table field.job_doc (
  id           uuid primary key default gen_random_uuid(),
  job_number   text not null,
  name         text not null check (name <> ''),
  category     text,
  note         text,
  storage_path text not null unique,
  content_type text,
  size_bytes   bigint check (size_bytes is null or size_bytes >= 0),
  uploaded_by  text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index on field.job_doc (job_number, created_at);
comment on table field.job_doc is 'Documents kept with a job (plans, specs, permits). Everyone in the app can read them; the office adds and removes them.';

create trigger job_doc_touch before update on field.job_doc for each row execute function field.touch_updated_at();
create trigger job_doc_audit after insert or update or delete on field.job_doc for each row execute function field.audit();
alter table field.job_doc enable row level security;
alter table field.job_doc force row level security;
create policy job_doc_read on field.job_doc for select to authenticated using ((select field.is_member()));
create policy job_doc_ins on field.job_doc for insert to authenticated with check ((select field.is_office()));
create policy job_doc_upd on field.job_doc for update to authenticated using ((select field.is_office())) with check ((select field.is_office()));
create policy job_doc_del on field.job_doc for delete to authenticated using ((select field.is_office()));
grant select, insert, update, delete on field.job_doc to authenticated;
grant all on field.job_doc to service_role;
revoke all on field.job_doc from anon;

-- Photos with their card's job and date, for the job photo gallery. The caller's RLS applies.
create or replace view field.v_job_photos with (security_invoker = true) as
select p.id, p.card_id, p.storage_path, p.caption, p.content_type, p.uploaded_by, p.created_at,
       c.job_number, c.job_name, c.work_date, c.foreman_name, c.status
from field.card_photo p
join field.time_card c on c.id = p.card_id;
comment on view field.v_job_photos is 'Card photos with job, date and foreman, for the photo gallery.';

revoke all on field.v_job_photos from public, anon;
grant select on field.v_job_photos to authenticated, service_role;
