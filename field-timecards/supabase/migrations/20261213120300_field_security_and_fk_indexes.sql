-- TACCon Database Pass, file 1 of 3: security and foreign-key indexes.
-- Additive and idempotent: safe to re-run, and safe on a fresh TACCon database.
-- Schema field only (plus one private storage bucket). No drop, no delete, no data rewrite.
--   1. field.check_ticket_change_order(): execute revoked from public/anon (it is a trigger
--      function; authenticated and service_role keep execute).
--   2. 17 covering indexes for foreign keys that had none.
--   3. Private storage bucket field-photos (the bucket netlify/functions/photos.mjs and docs.mjs
--      use by default). No storage policies are added on purpose: the Netlify functions reach the
--      bucket with the server key only after RLS on field.card_photo / field.job_doc allowed the
--      request, so authenticated users get no direct bucket access. Other buckets are untouched.

begin;

-- 1. Function execute ------------------------------------------------------------------------
revoke execute on function field.check_ticket_change_order() from public, anon;
grant  execute on function field.check_ticket_change_order() to authenticated, service_role;

-- 2. Foreign-key indexes ---------------------------------------------------------------------
create index if not exists pre_trip_inspection_card_id_idx            on field.pre_trip_inspection (card_id);
create index if not exists pre_trip_inspection_repair_request_id_idx  on field.pre_trip_inspection (repair_request_id);
create index if not exists rate_set_rate_pay_class_id_idx             on field.rate_set_rate (pay_class_id);
create index if not exists rate_set_rate_equipment_id_idx             on field.rate_set_rate (equipment_id);
create index if not exists safety_form_template_id_idx                on field.safety_form (template_id);
create index if not exists safety_form_card_id_idx                    on field.safety_form (card_id);
create index if not exists budget_crew_pay_class_id_idx               on field.budget_crew (pay_class_id);
create index if not exists equipment_repair_request_card_id_idx       on field.equipment_repair_request (card_id);
create index if not exists alert_rule_tag_id_idx                      on field.alert_rule (tag_id);
create index if not exists alert_event_rule_id_idx                    on field.alert_event (rule_id);
create index if not exists alert_event_card_id_idx                    on field.alert_event (card_id);
create index if not exists alert_event_equipment_id_idx               on field.alert_event (equipment_id);
create index if not exists safety_incident_injured_employee_id_idx    on field.safety_incident (injured_employee_id);
create index if not exists safety_incident_card_id_idx                on field.safety_incident (card_id);
create index if not exists safety_incident_collaborator_email_idx     on field.safety_incident_collaborator (email);
create index if not exists safety_meeting_card_id_idx                 on field.safety_meeting (card_id);
create index if not exists safety_meeting_attendee_employee_id_idx    on field.safety_meeting_attendee (employee_id);

-- 3. Private photo/doc bucket ----------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('field-photos', 'field-photos', false)
on conflict (id) do nothing;

commit;
