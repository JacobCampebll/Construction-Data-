-- TACCon Database Pass, file 2 of 3: server-enforced payroll lock, OT / 2nd OT hours,
-- earn codes, union code and department in the payroll file.
-- Additive and idempotent (add column if not exists, create or replace, guarded constraints).
-- Nothing is dropped. field._payroll_rows() is kept exactly as it was (its return type cannot
-- change without a drop); the payroll RPCs now read the new field._payroll_rows_ext() instead.
--
-- Payroll lock = setting payroll_lock { "enabled": true, "from": "YYYY-MM-DD", "to": "YYYY-MM-DD" }
-- (the value Preferences > Payroll and Exports already writes). With no row, or enabled false,
-- nothing changes. When a work date is in the range:
--   * non-admins cannot create, edit (cards and every card child row, via can_edit_card),
--     submit, approve, reject or reopen cards on that date;
--   * admins override (they can still do all of it); the audit log keeps recording every change;
--   * server context with no signed-in user (service_role / sync jobs) is not blocked.
-- Error text matches the app: 'This date is payroll-locked (Preferences)'.

begin;

-- ---------------------------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------------------------
alter table field.pay_class  add column if not exists union_code text;
-- OT / 2nd OT are the part of card_hours.hours paid at overtime; hours stays the total, so every
-- existing view and total keeps working. Regular = hours - ot_hours - ot2_hours.
alter table field.card_hours add column if not exists ot_hours  numeric(5,2) not null default 0;
alter table field.card_hours add column if not exists ot2_hours numeric(5,2) not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'field.card_hours'::regclass and conname = 'card_hours_ot_split_check') then
    alter table field.card_hours add constraint card_hours_ot_split_check
      check (ot_hours >= 0 and ot2_hours >= 0 and ot_hours + ot2_hours <= hours);
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Lock functions
-- ---------------------------------------------------------------------------------------------
-- True when the date falls inside an enabled payroll lock (both ends included; one open end allowed).
create or replace function field.payroll_lock_covers(p_work_date date)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  with l as (
    select s.value -> 'enabled' = 'true'::jsonb as enabled,
           case when s.value ->> 'from' ~ '^\d{4}-\d{2}-\d{2}' then left(s.value ->> 'from', 10)::date end as d_from,
           case when s.value ->> 'to'   ~ '^\d{4}-\d{2}-\d{2}' then left(s.value ->> 'to',   10)::date end as d_to
    from field.setting s
    where s.key = 'payroll_lock' and jsonb_typeof(s.value) = 'object'
  )
  select coalesce((
    select l.enabled
       and p_work_date is not null
       and (l.d_from is not null or l.d_to is not null)
       and (l.d_from is null or p_work_date >= l.d_from)
       and (l.d_to   is null or p_work_date <= l.d_to)
    from l), false)
$$;

-- True when the lock blocks the current user: covered, not an admin, and a signed-in user.
create or replace function field.is_payroll_locked(p_work_date date)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select field.payroll_lock_covers(p_work_date)
     and not field.is_admin()
     and field.current_email() <> ''
$$;

revoke execute on function field.payroll_lock_covers(date) from public, anon;
revoke execute on function field.is_payroll_locked(date)   from public, anon;
grant  execute on function field.payroll_lock_covers(date) to authenticated, service_role;
grant  execute on function field.is_payroll_locked(date)   to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- can_edit_card: + payroll lock (covers time_card update and every card_* child-table policy)
-- ---------------------------------------------------------------------------------------------
create or replace function field.can_edit_card(p_card uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from field.time_card c
    where c.id = p_card
      and c.status <> 'sent_to_payroll'
      and not field.is_payroll_locked(c.work_date)
      and (
        field.is_office()
        or (c.foreman_email = field.current_email() and c.status in ('draft','rejected'))
      )
  ) and field.is_member()
$$;

-- ---------------------------------------------------------------------------------------------
-- _set_status: + payroll lock (submit_card, approve_card, reject_card, revise_card all call it)
-- ---------------------------------------------------------------------------------------------
create or replace function field._set_status(p_card uuid, p_status text, p_extra jsonb default '{}'::jsonb)
returns field.time_card
language plpgsql security definer
set search_path = ''
as $$
declare
  v_me text := field.current_email();
  v_card field.time_card;
  v_date date;
begin
  select c.work_date into v_date from field.time_card c where c.id = p_card;
  if field.is_payroll_locked(v_date) then
    raise exception 'This date is payroll-locked (Preferences)';
  end if;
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

-- ---------------------------------------------------------------------------------------------
-- guard_time_card: + no new card, and no move of a card, onto a locked date (existing rules kept)
-- ---------------------------------------------------------------------------------------------
create or replace function field.guard_time_card()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if field.is_payroll_locked(new.work_date) then
      raise exception 'This date is payroll-locked (Preferences)';
    end if;
    if coalesce(current_setting('field.workflow', true), '') <> 'on' then
      new.status := 'draft';
      new.submitted_at := null; new.submitted_by := null;
      new.approved_at := null;  new.approved_by := null;
      new.rejected_at := null;  new.rejected_by := null; new.reject_reason := null;
      new.payroll_batch_id := null; new.sent_to_payroll_at := null;
    end if;
    new.created_by := coalesce(nullif(field.current_email(), ''), new.created_by);
    return new;
  end if;

  if new.work_date is distinct from old.work_date and field.is_payroll_locked(new.work_date) then
    raise exception 'This date is payroll-locked (Preferences)';
  end if;

  if coalesce(current_setting('field.workflow', true), '') <> 'on' then
    if new.status is distinct from old.status
       or new.submitted_at is distinct from old.submitted_at
       or new.approved_at is distinct from old.approved_at
       or new.approved_by is distinct from old.approved_by
       or new.rejected_at is distinct from old.rejected_at
       or new.payroll_batch_id is distinct from old.payroll_batch_id
       or new.sent_to_payroll_at is distinct from old.sent_to_payroll_at then
      raise exception 'Card status can only be changed with Submit, Approve, Reject or Revise.';
    end if;
    if new.foreman_email is distinct from old.foreman_email and not field.is_office() then
      raise exception 'Only the office can reassign a card to another foreman.';
    end if;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------------------------
-- _payroll_rows_ext: the old rows (same columns, same order, same filter) plus
--   reg_hours, ot_hours, ot2_hours            from card_hours
--   earn_code, ot_earn_code, ot2_earn_code    from setting earn_code_map (hourly):
--       worked hours -> worked.hourly.{reg,ot,ot2}; hour-code hours -> codes[code].hourly.* when export is true
--   union_code                                pay_class.union_code, else setting pay_class_union[code]
--   department                                department.code of the employee
-- ---------------------------------------------------------------------------------------------
create or replace function field._payroll_rows_ext(p_from date, p_to date)
returns table(card_id uuid, employee_no text, employee_name text, pay_class text, job_number text,
              cost_code text, hour_code text, accounting_code text, work_date date, shift smallint,
              hours numeric, reg_hours numeric, ot_hours numeric, ot2_hours numeric,
              earn_code text, ot_earn_code text, ot2_earn_code text, union_code text, department text)
language sql stable security definer
set search_path = ''
as $$
  with cfg as (
    select (select s.value from field.setting s where s.key = 'earn_code_map')   as m,
           (select s.value from field.setting s where s.key = 'pay_class_union') as u
  ), base as (
    select c.id as card_id, e.employee_no, e.last_name || ', ' || e.first_name as employee_name,
           pc.code as pay_class, pc.union_code as pc_union, d.code as department, c.job_number,
           case when cc.hour_code_id is null then cc.code end as cost_code, cc.code as cc_code,
           hc.code as hour_code,
           coalesce(cost.accounting_code, pc.accounting_code) as accounting_code,
           c.work_date, c.shift,
           sum(h.hours) as hours, sum(h.ot_hours) as ot_hours, sum(h.ot2_hours) as ot2_hours
    from field.time_card c
    join field.card_hours h on h.card_id = c.id and h.card_employee_id is not null
    join field.card_employee ce on ce.id = h.card_employee_id
    join field.employee e on e.id = ce.employee_id
    left join field.pay_class pc on pc.id = coalesce(ce.pay_class_id, e.pay_class_id)
    left join field.department d on d.id = e.department_id
    join field.card_cost_code cc on cc.id = h.card_cost_code_id
    left join field.cost_code cost on cost.id = cc.cost_code_id
    left join field.hour_code hc on hc.id = cc.hour_code_id
    where c.status = 'approved' and c.payroll_batch_id is null
      and (p_from is null or c.work_date >= p_from)
      and (p_to is null or c.work_date <= p_to)
      and h.hours > 0
    group by c.id, e.employee_no, e.last_name, e.first_name, pc.code, pc.union_code, d.code, c.job_number,
             cc.hour_code_id, cc.code, hc.code, cost.accounting_code, pc.accounting_code, c.work_date, c.shift
  )
  select b.card_id, b.employee_no, b.employee_name, b.pay_class, b.job_number, b.cost_code, b.hour_code,
         b.accounting_code, b.work_date, b.shift,
         b.hours, b.hours - b.ot_hours - b.ot2_hours, b.ot_hours, b.ot2_hours,
         nullif(p.pay ->> 'reg', ''), nullif(p.pay ->> 'ot', ''), nullif(p.pay ->> 'ot2', ''),
         coalesce(nullif(b.pc_union, ''), nullif(cfg.u ->> b.pay_class, '')),
         b.department
  from base b
  cross join cfg
  cross join lateral (
    select case
             when b.hour_code is null then cfg.m -> 'worked' -> 'hourly'
             when cfg.m -> 'codes' -> b.hour_code ->> 'export' = 'true' then cfg.m -> 'codes' -> b.hour_code -> 'hourly'
           end as pay
  ) p
  order by b.work_date, b.employee_no, b.job_number, b.cc_code
$$;

revoke execute on function field._payroll_rows_ext(date, date) from public, anon, authenticated;
grant  execute on function field._payroll_rows_ext(date, date) to service_role;

-- preview_payroll / create_payroll_batch: same checks and output, rows from _payroll_rows_ext
-- (so payroll_format columns can now use earn_code, ot_earn_code, ot2_earn_code, reg_hours,
-- ot_hours, ot2_hours, union_code and department as fields).
create or replace function field.preview_payroll(p_from date default null::date, p_to date default null::date)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not field.is_office() then raise exception 'Only the office can export payroll.'; end if;
  return coalesce((select jsonb_agg(to_jsonb(r)) from field._payroll_rows_ext(p_from, p_to) r), '[]'::jsonb);
end $$;

create or replace function field.create_payroll_batch(p_from date default null::date, p_to date default null::date)
returns field.payroll_batch
language plpgsql security definer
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
  from field._payroll_rows_ext(p_from, p_to) x;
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

commit;
