// Unit tests for the list sync. Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSync, planSync } from '../engine.js';
import { createViewpointAdapter, mapViewpoint, makeMappers, normalizeSettings, settingsProblems, NotConfigured } from '../viewpoint.js';
import { fakeViewpointClient } from './fakeViewpoint.js';

// In-memory store with the same interface as the database store.
function memoryStore(seed = {}) {
  const tables = { department: [], pay_class: [], employee: [], equipment: [], vendor: [], ...structuredClone(seed) };
  const runs = [];
  let n = 0;
  const id = () => `id${++n}`;
  const writes = [];
  return {
    tables, runs, writes,
    async list(t) { return structuredClone(tables[t]); },
    async insert(t, rows) { writes.push(['insert', t, rows.length]); for (const r of rows) tables[t].push({ active: true, ...r, id: id() }); },
    async update(t, rid, patch) { writes.push(['update', t, rid]); Object.assign(tables[t].find((r) => r.id === rid), patch); },
    async touch(t, ids, patch) { writes.push(['touch', t, ids.length]); for (const r of tables[t]) if (ids.includes(r.id)) Object.assign(r, patch); },
    async startRun(run) { const r = { id: id(), ...run }; runs.push(r); return r.id; },
    async finishRun(rid, patch) { Object.assign(runs.find((r) => r.id === rid), patch); },
  };
}

const settings = { settings: { pr_companies: [1], em_companies: [1], vendor_groups: [1] } };
const fixed = () => new Date('2026-12-12T12:00:00Z');

test('maps Viewpoint records to field columns', () => {
  const e = mapViewpoint.employee({ PRCo: 1, Employee: 9002, FirstName: ' Lee ', LastName: 'Example', Email: '', Phone: '', CellPhone: '555-0101', ActiveYN: 'Y', Craft: 'LAB', Class: '2', PRDept: '20 ' });
  assert.deepEqual(e, {
    external_id: '1:9002', employee_no: '9002', first_name: 'Lee', last_name: 'Example', email: null,
    phone: '555-0101', active: true, pay_class_code: 'LAB-2', department_code: '20',
  });
  assert.equal(mapViewpoint.equipment({ EMCo: 1, Equipment: 'X', Description: 'd', Status: 'D' }).active, true);
  assert.equal(mapViewpoint.equipment({ EMCo: 1, Equipment: 'X', Description: 'd', Status: 'I' }).active, false);
  assert.equal(mapViewpoint.vendor({ VendorGroup: 1, Vendor: 5, Name: 'V', ActiveYN: 'N' }).active, false);
});

test('first sync adds every list, resolves lookups, skips EM components', async () => {
  const store = memoryStore();
  const client = fakeViewpointClient();
  const res = await runSync({ adapter: createViewpointAdapter({ client, ...settings }), store, now: fixed });
  assert.equal(res.status, 'ok');
  assert.deepEqual(res.counts.employee, { added: 3, changed: 0, unchanged: 0, deactivated: 0, skipped: 0 });
  assert.equal(res.counts.equipment.added, 3, 'component left out');
  assert.equal(store.tables.department.length, 2);
  const pat = store.tables.employee.find((e) => e.employee_no === '9001');
  const opr = store.tables.pay_class.find((p) => p.code === 'OPR-1');
  const d10 = store.tables.department.find((d) => d.code === '10');
  assert.equal(pat.pay_class_id, opr.id);
  assert.equal(pat.department_id, d10.id);
  assert.equal(pat.source, 'viewpoint');
  assert.equal(pat.synced_at, '2026-12-12T12:00:00.000Z');
  assert.equal(store.tables.employee.find((e) => e.employee_no === '9003').active, false);
  assert.equal(store.tables.equipment.find((e) => e.equipment_no === 'T-100').description, 'Test Roller');
  assert.deepEqual(client.calls.map((c) => c.resource), ['PRDP', 'PRCC', 'PREH', 'EMEM', 'APVM']);
  assert.equal(store.runs[0].status, 'ok');
});

test('takes over a CSV row by natural key and leaves app-only columns alone', async () => {
  const store = memoryStore({
    employee: [
      { id: 'csv1', employee_no: '9001', first_name: 'Patricia', last_name: 'Sample', email: null, phone: null, active: true, is_foreman: true, source: 'csv', external_id: '9001', pay_class_id: null, department_id: null },
      { id: 'tst1', employee_no: 'T0001', first_name: 'Test', last_name: 'Only', active: true, source: 'test', external_id: 'T0001' },
    ],
  });
  const res = await runSync({ adapter: createViewpointAdapter({ client: fakeViewpointClient(), ...settings }), store, lists: ['department', 'pay_class', 'employee'], now: fixed });
  assert.equal(res.counts.employee.added, 2);
  assert.equal(res.counts.employee.changed, 1);
  const row = store.tables.employee.find((e) => e.id === 'csv1');
  assert.equal(row.source, 'viewpoint');
  assert.equal(row.external_id, '1:9001');
  assert.equal(row.first_name, 'Pat');
  assert.equal(row.is_foreman, true, 'is_foreman is app-only');
  assert.equal(store.tables.employee.find((e) => e.id === 'tst1').active, true, 'other sources never deactivated');
});

test('second sync with no changes only confirms rows; a dropped row is deactivated', async () => {
  const store = memoryStore();
  const client = fakeViewpointClient();
  const adapter = createViewpointAdapter({ client, ...settings });
  await runSync({ adapter, store, now: fixed });

  const again = await runSync({ adapter, store, now: () => new Date('2026-12-13T12:00:00Z') });
  for (const c of Object.values(again.counts)) assert.equal(c.added + c.changed + c.deactivated, 0);
  assert.equal(store.tables.vendor[0].synced_at, '2026-12-13T12:00:00.000Z');

  client.data.APVM = client.data.APVM.filter((v) => v.Vendor !== 50002);
  client.data.APVM[0].Name = 'Test Stone Supply Inc';
  const third = await runSync({ adapter, store, lists: ['vendor'], now: fixed });
  assert.deepEqual(third.counts.vendor, { added: 0, changed: 1, unchanged: 0, deactivated: 1, skipped: 0 });
  assert.equal(store.tables.vendor.find((v) => v.vendor_no === '50002').active, false);
  assert.equal(store.tables.vendor.length, 2, 'nothing deleted');
});

test('dry run plans but writes nothing to the lists', async () => {
  const store = memoryStore();
  const res = await runSync({ adapter: createViewpointAdapter({ client: fakeViewpointClient(), ...settings }), store, dryRun: true });
  assert.equal(res.counts.vendor.added, 2);
  assert.equal(store.writes.length, 0);
  assert.equal(store.tables.vendor.length, 0);
  assert.equal(store.runs[0].dry_run, true);
});

test('bad rows are reported and skipped; the rest still apply', () => {
  const existing = [{ id: 'a', employee_no: '7', source: 'viewpoint', external_id: '1:7', active: true, pay_class_id: 'pc0' }];
  const plan = planSync('employee', existing, [
    { external_id: '1:1', employee_no: '1', first_name: 'A', last_name: 'B', active: true },
    { external_id: '1:1', employee_no: '2', first_name: 'A', last_name: 'B', active: true },
    { external_id: '', employee_no: '3', first_name: 'A', last_name: 'B', active: true },
    { external_id: '1:99', employee_no: '7', first_name: 'A', last_name: 'B', active: true },
    { external_id: '1:7', employee_no: '7', first_name: 'A', last_name: 'B', active: true, pay_class_code: 'NOPE' },
  ], { source: 'viewpoint', refIds: { pay_class: {} } });
  assert.equal(plan.inserts.length, 1);
  assert.equal(plan.updates.length, 1);
  assert.ok(!('pay_class_id' in plan.updates[0].patch), 'unknown lookup leaves the current value');
  assert.deepEqual(plan.issues.map((i) => i.skipped), [true, true, true, false]);
});

test('an adapter without a connection fails cleanly and logs the run', async () => {
  const store = memoryStore();
  const adapter = createViewpointAdapter(settings);
  assert.equal(adapter.configured, false);
  await assert.rejects(adapter.fetchList('employee'), NotConfigured);
  const res = await runSync({ adapter, store });
  assert.equal(res.status, 'failed');
  assert.match(res.error, /not set up/);
  assert.equal(store.runs[0].status, 'failed');
  assert.equal(store.writes.length, 0);
});

test('pay class code format comes from the setting', async () => {
  const rec = { PRCo: 1, Employee: 1, FirstName: 'A', LastName: 'B', ActiveYN: 'Y', Craft: 'OPR ', Class: '1', PRDept: '10' };
  assert.equal(makeMappers({ pay_class_code: 'class' }).employee(rec).pay_class_code, '1');
  assert.equal(makeMappers({ pay_class_code: 'craft' }).employee(rec).pay_class_code, 'OPR');
  assert.equal(makeMappers({ pay_class_separator: '.' }).employee(rec).pay_class_code, 'OPR.1');
  assert.equal(makeMappers({ pay_class_code: 'nonsense' }).employee(rec).pay_class_code, 'OPR-1', 'unknown format falls back to craft-class');

  // employees still find their pay class when the format changes
  const store = memoryStore();
  const st = { ...settings.settings, pay_class_code: 'class' };
  await runSync({ adapter: createViewpointAdapter({ client: fakeViewpointClient(), settings: st }), store, lists: ['department', 'pay_class', 'employee'] });
  const lee = store.tables.employee.find((e) => e.employee_no === '9002');
  assert.equal(store.tables.pay_class.find((p) => p.id === lee.pay_class_id).code, '2');

  // switching format later renames the same rows in place (matched by source id)
  const ids = store.tables.pay_class.map((p) => p.id).sort();
  const res = await runSync({ adapter: createViewpointAdapter({ client: fakeViewpointClient(), settings: settings.settings }), store, lists: ['pay_class'] });
  assert.equal(res.counts.pay_class.changed, 2);
  assert.deepEqual(store.tables.pay_class.map((p) => p.id).sort(), ids);
  assert.deepEqual(store.tables.pay_class.map((p) => p.code).sort(), ['LAB-2', 'OPR-1']);
});

test('reads every company in the setting; a key shared by two companies is reported', async () => {
  const client = fakeViewpointClient();
  client.data.PREH.push(
    { PRCo: 2, Employee: 7001, FirstName: 'Kim', LastName: 'Second', ActiveYN: 'Y', Craft: 'OPR', Class: '1', PRDept: '10' },
    { PRCo: 2, Employee: 9001, FirstName: 'Other', LastName: 'Person', ActiveYN: 'Y', Craft: 'OPR', Class: '1', PRDept: '10' },
  );
  client.data.EMEM.push({ EMCo: 5, Equipment: 'T-500', Description: 'Test Mill', Category: 'MILL', Status: 'A', Type: 'E' });
  const store = memoryStore();
  const st = { pr_companies: '1, 2', em_companies: [1, 5], vendor_groups: ['1'] };
  const res = await runSync({ adapter: createViewpointAdapter({ client, settings: st }), store });
  assert.deepEqual(client.calls.filter((c) => c.resource === 'PREH').map((c) => c.params.company), ['1', '2']);
  assert.equal(res.counts.employee.added, 4);
  assert.equal(res.counts.employee.skipped, 1);
  assert.match(res.issues.find((i) => i.list === 'employee').problem, /9001 appears twice/);
  assert.equal(store.tables.employee.find((e) => e.employee_no === '9001').external_id, '1:9001', 'first company wins');
  assert.equal(store.tables.employee.find((e) => e.employee_no === '7001').external_id, '2:7001');
  assert.equal(res.counts.equipment.added, 4);
});

test('settings are cleaned up and missing companies are named', async () => {
  assert.deepEqual(normalizeSettings({ pr_companies: ' 1,2 ;2', em_companies: null, extra: 1 }), {
    pay_class_code: 'craft-class', pay_class_separator: '-', pr_companies: ['1', '2'], em_companies: [], vendor_groups: [],
  });
  assert.deepEqual(settingsProblems({ pr_companies: [1] }), ['Set at least one EM company.', 'Set at least one AP vendor group.']);
  assert.deepEqual(settingsProblems(settings.settings), []);
  const adapter = createViewpointAdapter({ client: fakeViewpointClient(), settings: { pr_companies: [1] } });
  await assert.rejects(adapter.fetchList('equipment'), /No Viewpoint company is set for equipment/);
});
