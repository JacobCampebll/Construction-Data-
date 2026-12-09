-- Field time cards: status workflow, copy card, payroll export.
-- All functions are in schema field. Each checks the caller's role itself.

-- Who am I (used by the app on sign-in)
create or replace function field.my_profile()
returns jsonb language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'email', u.email,
    'display_name', u.display_name,
    'role', u.role,
    'employee_id', u.employee_id,
    'foreman_viewpoint_key', u.foreman_viewpoint_key
  )
  from field.app_user u
  where u.email = field.current_email() and u.active
$$;

create or replace function field._set_status(p_card uuid, p_status text, p_extra jsonb default '{}'::jsonb)
returns field.time_card language plpgsql security definer
set search_path = ''
as $$
declare
  v_me text := field.current_email();
  v_card field.time_card;
begin
  perform set_config('field.workflow', 'on', true);
  update field.time_card c set
    status        = p_status,
    submitted_at  = case when p_status = 'submitted' then now()  when p_status = 'draft' then null else c.submitted_at end,
    submitted_by  = case when p_status = 'submitted' then v_me   when p_status = 'draft' then null else c.submitted_by end,
    approved_at   = case when p_status = 'approved'  then now()  when p_status in ('draft','submitted','rejected') then null else c.approved_at end,
    approved_by   = case when p_status = 'approved'  then v_me   when p_status in ('draft','submitted','rejected') then null else c.approved_by end,
    rejected_at   = case when p_status = 'rejected'  then now()  when p_status in ('submitted','approved') then null else c.rejected_at end,
    rejected_by   = case when p_status = 'rejected'  then v_me   when p_status in ('submitted','approved') then null else c.rejected_by end,
    reject_reason = case when p_status = 'rejected'  then p_extra ->> 'reason' when p_status in ('submitted','approved') then null else c.reject_reason end,
    payroll_batch_id   = case when p_status = 'draft' then null else c.payroll_batch_id end,
    sent_to_payroll_at = case when p_status = 'draft' then null else c.sent_to_payroll_at end
  where c.id = p_card
  returning * into v_card;
  perform set_config('field.workflow', '', true);
  return v_card;
end $$;

create or replace function field.submit_card(p_card uuid)
returns field.time_card language plpgsql security definer
set search_path = ''
as $$
declare
  c field.time_card;
  v_missing int;
begin
  select * into c from field.time_card where id = p_card for update;
  if not found or not field.can_view_card(p_card) then raise exception 'Card not found.'; end if;
  if c.status not in ('draft','rejected') then raise exception 'Only a draft or rejected card can be submitted.'; end if;
  if not (field.is_office() or c.foreman_email = field.current_email()) then
    raise exception 'Only the card''s foreman or the office can submit it.';
  end if;
  if not exists (select 1 from field.card_hours h where h.card_id = p_card) then
    raise exception 'Enter hours before submitting.';
  end if;
  if field.setting_bool('require_signoff', true) then
    select count(*) into v_missing
    from field.card_employee e
    cross join field.signoff_question q
    where e.card_id = p_card and q.active
      and not exists (select 1 from field.card_signoff s where s.card_employee_id = e.id and s.question_id = q.id);
    if v_missing > 0 then
      raise exception '% sign-off answer(s) missing. Every employee must answer every question (Yes, No or Waived).', v_missing;
    end if;
  end if;
  return field._set_status(p_card, 'submitted');
end $$;

create or replace function field.approve_card(p_card uuid)
returns field.time_card language plpgsql security definer
set search_path = ''
as $$
declare c field.time_card;
begin
  if not field.is_office() then raise exception 'Only the office can approve cards.'; end if;
  select * into c from field.time_card where id = p_card for update;
  if not found then raise exception 'Card not found.'; end if;
  if c.status <> 'submitted' then raise exception 'Only a submitted card can be approved.'; end if;
  return field._set_status(p_card, 'approved');
end $$;

create or replace function field.reject_card(p_card uuid, p_reason text)
returns field.time_card language plpgsql security definer
set search_path = ''
as $$
declare c field.time_card;
begin
  if not field.is_office() then raise exception 'Only the office can reject cards.'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason for rejecting the card.'; end if;
  select * into c from field.time_card where id = p_card for update;
  if not found then raise exception 'Card not found.'; end if;
  if c.status not in ('submitted','approved') then raise exception 'Only a submitted or approved card can be rejected.'; end if;
  return field._set_status(p_card, 'rejected', jsonb_build_object('reason', p_reason));
end $$;

-- Revise: reopen a card for editing. Foreman may pull back their own submitted card;
-- office may reopen submitted / approved / rejected; only admin may reopen a card already sent to payroll.
create or replace function field.revise_card(p_card uuid)
returns field.time_card language plpgsql security definer
set search_path = ''
as $$
declare c field.time_card;
begin
  select * into c from field.time_card where id = p_card for update;
  if not found or not field.can_view_card(p_card) then raise exception 'Card not found.'; end if;
  if c.status = 'draft' then return c; end if;
  if c.status = 'sent_to_payroll' and not field.is_admin() then
    raise exception 'This card was sent to payroll. Only an admin can reopen it, and payroll must be corrected by hand.';
  end if;
  if not field.is_office() and not (c.foreman_email = field.current_email() and c.status in ('submitted','rejected')) then
    raise exception 'Only the office can reopen an approved card.';
  end if;
  return field._set_status(p_card, 'draft');
end $$;

-- Start a new card from an earlier one: crew, equipment and cost code columns; hours optional.
create or replace function field.copy_card(
  p_source uuid,
  p_work_date date,
  p_job_number text default null,
  p_shift smallint default null,
  p_include_hours boolean default false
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

  insert into field.card_cost_code (card_id, cost_code_id, hour_code_id, code, description, unit, sort)
  select v_new, cc.cost_code_id, cc.hour_code_id, cc.code, cc.description, cc.unit, cc.sort
  from field.card_cost_code cc where cc.card_id = p_source;

  insert into field.card_employee (card_id, employee_id, pay_class_id, sort)
  select v_new, e.employee_id, e.pay_class_id, e.sort
  from field.card_employee e where e.card_id = p_source;

  insert into field.card_equipment (card_id, equipment_id, operator_employee_id, sort)
  select v_new, q.equipment_id, q.operator_employee_id, q.sort
  from field.card_equipment q where q.card_id = p_source;

  if p_include_hours then
    -- match old rows to new rows by cost code, employee and equipment
    insert into field.card_hours (card_id, card_cost_code_id, card_employee_id, card_equipment_id, hours)
    select v_new, ncc.id, nce.id, nq.id, h.hours
    from field.card_hours h
    join field.card_cost_code occ on occ.id = h.card_cost_code_id
    join field.card_cost_code ncc on ncc.card_id = v_new and ncc.code = occ.code
    left join field.card_employee oce on oce.id = h.card_employee_id
    left join field.card_employee nce on nce.card_id = v_new and nce.employee_id = oce.employee_id
    left join field.card_equipment oq on oq.id = h.card_equipment_id
    left join field.card_equipment nq on nq.card_id = v_new and nq.equipment_id = oq.equipment_id
    where h.card_id = p_source;
  end if;

  return v_new;
end $$;

-- ---------------------------------------------------------------------------
-- Payroll export
-- ---------------------------------------------------------------------------
-- Rows going to payroll: employee hours on approved cards not yet sent.
create or replace function field._payroll_rows(p_from date, p_to date)
returns table (
  card_id uuid, employee_no text, employee_name text, pay_class text, job_number text,
  cost_code text, hour_code text, accounting_code text, work_date date, shift smallint, hours numeric
) language sql stable security definer
set search_path = ''
as $$
  select c.id, e.employee_no, e.last_name || ', ' || e.first_name, pc.code, c.job_number,
         case when cc.hour_code_id is null then cc.code end,
         hc.code,
         coalesce(cost.accounting_code, pc.accounting_code),
         c.work_date, c.shift, sum(h.hours)
  from field.time_card c
  join field.card_hours h on h.card_id = c.id and h.card_employee_id is not null
  join field.card_employee ce on ce.id = h.card_employee_id
  join field.employee e on e.id = ce.employee_id
  left join field.pay_class pc on pc.id = coalesce(ce.pay_class_id, e.pay_class_id)
  join field.card_cost_code cc on cc.id = h.card_cost_code_id
  left join field.cost_code cost on cost.id = cc.cost_code_id
  left join field.hour_code hc on hc.id = cc.hour_code_id
  where c.status = 'approved' and c.payroll_batch_id is null
    and (p_from is null or c.work_date >= p_from)
    and (p_to is null or c.work_date <= p_to)
    and h.hours > 0
  group by c.id, e.employee_no, e.last_name, e.first_name, pc.code, c.job_number, cc.hour_code_id, cc.code,
           hc.code, cost.accounting_code, pc.accounting_code, c.work_date, c.shift
  order by c.work_date, e.employee_no, c.job_number, cc.code
$$;

create or replace function field.preview_payroll(p_from date default null, p_to date default null)
returns jsonb language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not field.is_office() then raise exception 'Only the office can export payroll.'; end if;
  return coalesce((select jsonb_agg(to_jsonb(r)) from field._payroll_rows(p_from, p_to) r), '[]'::jsonb);
end $$;

-- Build the file from the configured format, mark the cards sent, log the batch.
-- Format (setting payroll_format): {"delimiter":",","header":true,"date_format":"MM/DD/YYYY",
--   "columns":[{"header":"Employee","field":"employee_no"}, ...]}
create or replace function field.create_payroll_batch(p_from date default null, p_to date default null)
returns field.payroll_batch language plpgsql security definer
set search_path = ''
as $$
declare
  v_fmt   jsonb;
  v_delim text;
  v_datef text;
  v_rows  jsonb;
  v_lines text[] := '{}';
  v_line  text[];
  r jsonb; col jsonb; v_val text;
  v_batch field.payroll_batch;
  v_cards uuid[];
begin
  if not field.is_office() then raise exception 'Only the office can export payroll.'; end if;
  select value into v_fmt from field.setting where key = 'payroll_format';
  if v_fmt is null then raise exception 'Payroll format is not set up (Admin > Settings).'; end if;
  v_delim := coalesce(v_fmt ->> 'delimiter', ',');
  v_datef := coalesce(v_fmt ->> 'date_format', 'MM/DD/YYYY');

  select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb), array_agg(distinct x.card_id)
    into v_rows, v_cards
  from field._payroll_rows(p_from, p_to) x;
  if jsonb_array_length(v_rows) = 0 then raise exception 'No approved hours waiting for payroll in that range.'; end if;

  if coalesce((v_fmt ->> 'header')::boolean, true) then
    select array_agg(field._csv_cell(c ->> 'header', v_delim) order by o) into v_line
    from jsonb_array_elements(v_fmt -> 'columns') with ordinality as t(c, o);
    v_lines := v_lines || array_to_string(v_line, v_delim);
  end if;

  for r in select * from jsonb_array_elements(v_rows) loop
    v_line := '{}';
    for col in select * from jsonb_array_elements(v_fmt -> 'columns') loop
      if col ? 'value' then
        v_val := col ->> 'value';
      elsif col ->> 'field' = 'work_date' then
        v_val := to_char((r ->> 'work_date')::date, v_datef);
      else
        v_val := r ->> (col ->> 'field');
      end if;
      v_line := v_line || field._csv_cell(coalesce(v_val, ''), v_delim);
    end loop;
    v_lines := v_lines || array_to_string(v_line, v_delim);
  end loop;

  insert into field.payroll_batch (created_by, card_count, row_count, total_hours, date_from, date_to, format, file_name, file_body, rows)
  values (
    field.current_email(),
    coalesce(array_length(v_cards, 1), 0),
    jsonb_array_length(v_rows),
    (select sum((x ->> 'hours')::numeric) from jsonb_array_elements(v_rows) x),
    p_from, p_to, v_fmt,
    'payroll_' || to_char(now() at time zone 'America/New_York', 'YYYYMMDD_HH24MI') || coalesce(v_fmt ->> 'extension', '.csv'),
    array_to_string(v_lines, E'\r\n') || E'\r\n',
    v_rows
  ) returning * into v_batch;

  perform set_config('field.workflow', 'on', true);
  update field.time_card
     set status = 'sent_to_payroll', payroll_batch_id = v_batch.id, sent_to_payroll_at = now()
   where id = any(v_cards);
  perform set_config('field.workflow', '', true);

  return v_batch;
end $$;

create or replace function field._csv_cell(p text, p_delim text)
returns text language sql immutable
set search_path = ''
as $$
  select case when p ~ ('["\r\n' || p_delim || ']') then '"' || replace(p, '"', '""') || '"' else p end
$$;

-- ---------------------------------------------------------------------------
-- Function grants
-- ---------------------------------------------------------------------------
revoke all on all functions in schema field from public, anon;
grant execute on all functions in schema field to authenticated, service_role;
-- internal helpers are not part of the API
revoke execute on function field._set_status(uuid, text, jsonb) from authenticated;
revoke execute on function field._payroll_rows(date, date) from authenticated;
