-- Field time cards: more FAKE test data, so the tag, cost, change order and T&M ticket
-- screens can be checked. Everything is on the made-up job TEST01, uses the TEST lists
-- from 20261208120300_field_test_data.sql, and is named TEST or marked source = 'test'.
-- Remove it all with supabase/sql/remove_test_data.sql.

-- A sign-in for the fake foreman. Inactive and on a reserved domain, so nobody can use it.
insert into field.app_user (email, display_name, role, active)
values ('test.foreman@example.invalid', 'TEST Foreman-A', 'foreman', false)
on conflict (email) do nothing;

-- Tags: two on cost codes, one on the job.
insert into field.tag (name, applies_to, color, description) values
  ('TEST Paving',     'cost_code', '#1f6f43', 'Fake test tag on the TEST01 base and surface cost codes.'),
  ('TEST Milling',    'cost_code', '#8a4b00', 'Fake test tag on the TEST01 milling cost code.'),
  ('TEST District 7', 'job',       '#2b5b8a', 'Fake test tag on job TEST01.')
on conflict (name) do nothing;

insert into field.cost_code_tag (cost_code_id, tag_id)
select k.id, t.id
from (values ('3010', 'TEST Paving'), ('3020', 'TEST Paving'), ('2010', 'TEST Milling')) as v(code, tag)
join field.cost_code k on k.job_number = 'TEST01' and k.code = v.code and k.source = 'test'
join field.tag t on t.name = v.tag
on conflict do nothing;

insert into field.job_tag (job_number, tag_id)
select 'TEST01', id from field.tag where name = 'TEST District 7'
on conflict do nothing;

-- Fake cost rates for the TEST pay classes and materials.
insert into field.pay_class_rate (pay_class_id, hourly_rate, effective_from, source, external_id)
select pc.id, v.rate, date '2026-01-01', 'test', 'TEST|' || v.code
from (values ('T-FORE', 42.00), ('T-OPR', 36.00), ('T-LAB', 28.00), ('T-DRV', 31.00)) as v(code, rate)
join field.pay_class pc on pc.code = v.code and pc.source = 'test'
on conflict do nothing;

insert into field.material_rate (material_id, unit_cost, effective_from, source, external_id)
select m.id, v.cost, date '2026-01-01', 'test', 'TEST|' || v.code
from (values ('TM-DGA', 18.50), ('TM-TACK', 3.25), ('TM-MIX', 72.00)) as v(code, cost)
join field.material m on m.code = v.code and m.source = 'test'
on conflict do nothing;

-- A fake T&M rate sheet (not the default) with markups, pay class rates and one employee rate.
insert into field.tm_rate_sheet (name, labor_markup_pct, equipment_markup_pct, material_markup_pct, sub_markup_pct, is_default, note, source, external_id)
values ('TEST T&M rates', 15, 15, 10, 5, false, 'Fake test sheet.', 'test', 'TEST-SHEET')
on conflict do nothing;

insert into field.tm_labor_rate (sheet_id, pay_class_id, hourly_rate, source, external_id)
select s.id, pc.id, v.rate, 'test', 'TEST|' || v.code
from (values ('T-FORE', 68.00), ('T-OPR', 58.00), ('T-LAB', 46.00), ('T-DRV', 50.00)) as v(code, rate)
join field.pay_class pc on pc.code = v.code and pc.source = 'test'
join field.tm_rate_sheet s on s.external_id = 'TEST-SHEET' and s.source = 'test'
on conflict do nothing;

insert into field.tm_employee_rate (sheet_id, employee_id, hourly_rate, note, source, external_id)
select s.id, e.id, 64.00, 'Fake override: senior operator rate.', 'test', 'TEST|T0002'
from field.tm_rate_sheet s, field.employee e
where s.external_id = 'TEST-SHEET' and s.source = 'test' and e.employee_no = 'T0002' and e.source = 'test'
on conflict do nothing;

-- A fake open change order on TEST01 that uses the sheet.
insert into field.change_order (job_number, co_number, title, description, status, tm_sheet_id, created_by)
select 'TEST01', 'TEST-CO1', 'TEST Extra driveway paving', 'Fake change order for testing.', 'open', s.id, 'test data'
from field.tm_rate_sheet s where s.external_id = 'TEST-SHEET' and s.source = 'test'
on conflict do nothing;

-- Three fake cards on TEST01: last Friday, Monday and Tuesday of this week.
do $$
declare
  v_foreman text := 'test.foreman@example.invalid';
  v_co uuid := (select id from field.change_order where job_number = 'TEST01' and co_number = 'TEST-CO1');
  v_card uuid; v_cc uuid; v_cc2 uuid; v_co_cc uuid;
  e_fore uuid; e_op1 uuid; e_op2 uuid; e_lab1 uuid; e_lab2 uuid; e_drv uuid;
  q_paver uuid; q_roller uuid; q_skid uuid; q_tack uuid;
  d date;
begin
  if exists (select 1 from field.time_card where job_number = 'TEST01') then
    return; -- already loaded
  end if;

  select ce.id into e_fore from field.employee ce where employee_no = 'T0001' and source = 'test';
  if e_fore is null then return; end if; -- base test lists not loaded

  for d in select unnest(array[date '2026-12-04', date '2026-12-07', date '2026-12-08']) loop
    insert into field.time_card (job_number, job_name, work_date, foreman_email, foreman_name, diary, created_by)
    values ('TEST01', 'TEST JOB (fake data)', d, v_foreman, 'TEST Foreman-A', 'Fake card for testing.', v_foreman)
    returning id into v_card;

    insert into field.card_employee (card_id, employee_id, pay_class_id, sort)
    select v_card, e.id, e.pay_class_id, row_number() over (order by e.employee_no)
    from field.employee e where e.source = 'test' and e.employee_no in ('T0001','T0002','T0003','T0004','T0005','T0006');
    select id into e_fore from field.card_employee where card_id = v_card and employee_id = (select id from field.employee where employee_no = 'T0001');
    select id into e_op1  from field.card_employee where card_id = v_card and employee_id = (select id from field.employee where employee_no = 'T0002');
    select id into e_op2  from field.card_employee where card_id = v_card and employee_id = (select id from field.employee where employee_no = 'T0003');
    select id into e_lab1 from field.card_employee where card_id = v_card and employee_id = (select id from field.employee where employee_no = 'T0004');
    select id into e_lab2 from field.card_employee where card_id = v_card and employee_id = (select id from field.employee where employee_no = 'T0005');
    select id into e_drv  from field.card_employee where card_id = v_card and employee_id = (select id from field.employee where employee_no = 'T0006');

    insert into field.card_equipment (card_id, equipment_id, sort)
    select v_card, q.id, row_number() over (order by q.equipment_no)
    from field.equipment q where q.source = 'test';
    select id into q_paver  from field.card_equipment where card_id = v_card and equipment_id = (select id from field.equipment where equipment_no = 'TEQ-01');
    select id into q_roller from field.card_equipment where card_id = v_card and equipment_id = (select id from field.equipment where equipment_no = 'TEQ-02');
    select id into q_skid   from field.card_equipment where card_id = v_card and equipment_id = (select id from field.equipment where equipment_no = 'TEQ-03');
    select id into q_tack   from field.card_equipment where card_id = v_card and equipment_id = (select id from field.equipment where equipment_no = 'TEQ-04');

    if d = date '2026-12-04' then
      -- milling day
      insert into field.card_cost_code (card_id, cost_code_id, code, description, unit, quantity, sort)
      select v_card, id, code, description, unit, 5200, 1 from field.cost_code where job_number = 'TEST01' and code = '2010' returning id into v_cc;
      insert into field.card_cost_code (card_id, cost_code_id, code, description, unit, quantity, sort)
      select v_card, id, code, description, unit, 1, 2 from field.cost_code where job_number = 'TEST01' and code = '4010' returning id into v_cc2;
      insert into field.card_hours (card_id, card_cost_code_id, card_employee_id, hours) values
        (v_card, v_cc, e_fore, 8), (v_card, v_cc, e_op1, 9), (v_card, v_cc, e_lab1, 9), (v_card, v_cc, e_drv, 8),
        (v_card, v_cc2, e_lab2, 9), (v_card, v_cc2, e_op2, 4);
      insert into field.card_hours (card_id, card_cost_code_id, card_equipment_id, hours) values
        (v_card, v_cc, q_skid, 6), (v_card, v_cc2, q_tack, 2);
    else
      -- paving days
      insert into field.card_cost_code (card_id, cost_code_id, code, description, unit, quantity, sort)
      select v_card, id, code, description, unit, case when d = date '2026-12-07' then 420 end, 1
      from field.cost_code where job_number = 'TEST01' and code = '3010' returning id into v_cc;
      insert into field.card_cost_code (card_id, cost_code_id, code, description, unit, quantity, sort)
      select v_card, id, code, description, unit, case when d = date '2026-12-07' then null else 380 end, 2
      from field.cost_code where job_number = 'TEST01' and code = '3020' returning id into v_cc2;
      insert into field.card_hours (card_id, card_cost_code_id, card_employee_id, hours) values
        (v_card, v_cc, e_fore, 5), (v_card, v_cc2, e_fore, 3),
        (v_card, v_cc, e_op1, 5), (v_card, v_cc2, e_op1, 3),
        (v_card, v_cc, e_op2, 5), (v_card, v_cc2, e_op2, 3),
        (v_card, v_cc, e_lab1, 8), (v_card, v_cc2, e_lab2, 8), (v_card, v_cc, e_drv, 8);
      insert into field.card_hours (card_id, card_cost_code_id, card_equipment_id, hours) values
        (v_card, v_cc, q_paver, 5), (v_card, v_cc2, q_paver, 3),
        (v_card, v_cc, q_roller, 5), (v_card, v_cc2, q_roller, 3), (v_card, v_cc2, q_tack, 4);
      insert into field.card_material (card_id, material_id, item, quantity, unit, received_installed, card_cost_code_id, vendor_id, ticket_number, sort)
      select v_card, m.id, m.description, v.qty, m.unit, 'installed', case when m.code = 'TM-DGA' then v_cc else v_cc2 end, m.default_vendor_id, 'TEST-' || v.tk, v.s
      from (values ('TM-MIX', 380, 'MX1', 1), ('TM-TACK', 240, 'TK1', 2), ('TM-DGA', 425, 'DG1', 3)) as v(code, qty, tk, s)
      join field.material m on m.code = v.code and m.source = 'test';
      insert into field.card_sub (card_id, vendor_id, sub_name, description, card_cost_code_id, quantity, unit, workers, hours, ticket_number, sort)
      values (v_card, null, 'TEST Striping Co', 'Temporary striping', v_cc2, 1800, 'LF', 2, 4, 'TEST-ST1', 1);

      if d = date '2026-12-08' and v_co is not null then
        -- extra driveway paving charged to the change order
        insert into field.card_cost_code (card_id, cost_code_id, code, description, unit, quantity, sort, change_order_id)
        select v_card, id, code, description, unit, 45, 3, v_co
        from field.cost_code where job_number = 'TEST01' and code = '3020' returning id into v_co_cc;
        insert into field.card_hours (card_id, card_cost_code_id, card_employee_id, hours) values
          (v_card, v_co_cc, e_op1, 2), (v_card, v_co_cc, e_lab1, 2), (v_card, v_co_cc, e_lab2, 2);
        insert into field.card_hours (card_id, card_cost_code_id, card_equipment_id, hours) values
          (v_card, v_co_cc, q_skid, 2);
        insert into field.card_material (card_id, material_id, item, quantity, unit, received_installed, card_cost_code_id, ticket_number, sort, change_order_id)
        select v_card, m.id, m.description, 45, m.unit, 'installed', v_co_cc, 'TEST-MX2', 4, v_co
        from field.material m where m.code = 'TM-MIX' and m.source = 'test';
      end if;
    end if;
  end loop;

  -- Approve the fake cards (only these: job TEST01, fake foreman).
  perform set_config('field.workflow', 'on', true);
  update field.time_card
     set status = 'approved', submitted_at = now(), submitted_by = v_foreman, approved_at = now(), approved_by = 'test data'
   where job_number = 'TEST01' and foreman_email = v_foreman;
  perform set_config('field.workflow', '', true);
end $$;
