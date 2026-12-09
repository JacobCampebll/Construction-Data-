-- Field time cards: FAKE test data so the screens can be tried before the real feed lands.
-- Every row has source = 'test'. Names, numbers and the job are made up.
-- Remove it all with supabase/sql/remove_test_data.sql.

insert into field.pay_class (code, description, accounting_code, source, external_id) values
  ('T-FORE', 'TEST Foreman',        'TEST-5010', 'test', 'T-FORE'),
  ('T-OPR',  'TEST Operator',       'TEST-5020', 'test', 'T-OPR'),
  ('T-LAB',  'TEST Laborer',        'TEST-5030', 'test', 'T-LAB'),
  ('T-DRV',  'TEST Truck Driver',   'TEST-5040', 'test', 'T-DRV')
on conflict (code) do nothing;

insert into field.employee (employee_no, first_name, last_name, pay_class_id, is_foreman, source, external_id)
select v.no, v.fn, v.ln, (select id from field.pay_class where code = v.pc), v.fore, 'test', v.no
from (values
  ('T0001', 'Test', 'Foreman-A',  'T-FORE', true),
  ('T0002', 'Test', 'Operator-A', 'T-OPR',  false),
  ('T0003', 'Test', 'Operator-B', 'T-OPR',  false),
  ('T0004', 'Test', 'Laborer-A',  'T-LAB',  false),
  ('T0005', 'Test', 'Laborer-B',  'T-LAB',  false),
  ('T0006', 'Test', 'Driver-A',   'T-DRV',  false)
) as v(no, fn, ln, pc, fore)
on conflict (employee_no) do nothing;

insert into field.equipment (equipment_no, description, category, hourly_rate, default_operator_id, source, external_id)
select v.no, v.d, v.cat, v.rate, (select id from field.employee where employee_no = v.op), 'test', v.no
from (values
  ('TEQ-01', 'TEST Paver',          'Paving',  100.00, 'T0002'),
  ('TEQ-02', 'TEST Steel Roller',   'Rolling',  60.00, 'T0003'),
  ('TEQ-03', 'TEST Skid Steer',     'Support',  40.00, null),
  ('TEQ-04', 'TEST Tack Truck',     'Support',  45.00, 'T0006')
) as v(no, d, cat, rate, op)
on conflict (equipment_no) do nothing;

insert into field.vendor (vendor_no, name, source, external_id) values
  ('TV-01', 'TEST Stone Supply',   'test', 'TV-01'),
  ('TV-02', 'TEST Liquid Asphalt', 'test', 'TV-02')
on conflict (vendor_no) do nothing;

insert into field.material (code, description, unit, cost_type, default_vendor_id, source, external_id)
select v.code, v.d, v.u, v.ct, (select id from field.vendor where vendor_no = v.vn), 'test', v.code
from (values
  ('TM-DGA',  'TEST Dense graded aggregate', 'TON', 'Material', 'TV-01'),
  ('TM-TACK', 'TEST Tack coat',              'GAL', 'Material', 'TV-02'),
  ('TM-MIX',  'TEST Asphalt mix',            'TON', 'Material', null)
) as v(code, d, u, ct, vn)
on conflict (code) do nothing;

insert into field.cost_code (job_number, code, description, unit, budget_qty, budget_hours, accounting_code, source, external_id) values
  ('TEST01', '1000', 'TEST Mobilization',      'LS',  1,     16,  'TEST-1000', 'test', 'TEST01|1000'),
  ('TEST01', '2010', 'TEST Milling',           'SY',  12000, 120, 'TEST-2010', 'test', 'TEST01|2010'),
  ('TEST01', '3010', 'TEST Base course',       'TON', 2500,  200, 'TEST-3010', 'test', 'TEST01|3010'),
  ('TEST01', '3020', 'TEST Surface course',    'TON', 1800,  160, 'TEST-3020', 'test', 'TEST01|3020'),
  ('TEST01', '4010', 'TEST Traffic control',   'DAY', 20,    160, 'TEST-4010', 'test', 'TEST01|4010')
on conflict (job_number, code) do nothing;
