-- Removes the fake rows loaded by 20261208120300_field_test_data.sql.
-- Run once real data is loaded. Time cards on job TEST01 are removed first.
begin;
delete from field.time_card where job_number = 'TEST01';
delete from field.cost_code  where source = 'test';
delete from field.material   where source = 'test';
delete from field.vendor     where source = 'test';
delete from field.equipment  where source = 'test';
update field.app_user set employee_id = null
  where employee_id in (select id from field.employee where source = 'test');
delete from field.employee   where source = 'test';
delete from field.pay_class  where source = 'test';
commit;
