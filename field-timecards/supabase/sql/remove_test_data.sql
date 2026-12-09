-- Removes the fake rows loaded by 20261208120300_field_test_data.sql and
-- 20261211120100_field_test_tags_cards.sql. Run once real data is loaded.
-- Every statement touches field.* only, and only TEST01 / source = 'test' / TEST rows.
begin;
-- T&M tickets and office line costs on the TEST01 cards
delete from field.tm_ticket where job_number = 'TEST01';
delete from field.line_cost
 where (source_table = 'card_material' and source_id in (select m.id from field.card_material m join field.time_card c on c.id = m.card_id where c.job_number = 'TEST01'))
    or (source_table = 'card_sub'      and source_id in (select s.id from field.card_sub s      join field.time_card c on c.id = s.card_id where c.job_number = 'TEST01'));
-- Cards (their cost codes, hours, materials, subs and photos go with them), then the change order
delete from field.time_card    where job_number = 'TEST01';
delete from field.change_order where job_number = 'TEST01';
-- Tags (their cost code and job links go with them)
delete from field.tag where name in ('TEST Paving', 'TEST Milling', 'TEST District 7');
-- Rates
delete from field.tm_employee_rate  where source = 'test';
delete from field.tm_labor_rate     where source = 'test';
delete from field.tm_equipment_rate where source = 'test';
delete from field.tm_rate_sheet     where source = 'test';
delete from field.pay_class_rate    where source = 'test';
delete from field.material_rate     where source = 'test';
delete from field.equipment_rate    where source = 'test';
-- Lists
delete from field.cost_code  where source = 'test';
delete from field.material   where source = 'test';
delete from field.vendor     where source = 'test';
delete from field.equipment  where source = 'test';
update field.app_user set employee_id = null
  where employee_id in (select id from field.employee where source = 'test');
delete from field.employee   where source = 'test';
delete from field.pay_class  where source = 'test';
-- The inactive fake foreman sign-in
delete from field.app_user where email = 'test.foreman@example.invalid';
commit;
