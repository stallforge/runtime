import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { dataBackendCases, TABLES } from '#contracts/src/data-api/conformance-cases.mjs';
import { createReferenceStore } from '#contracts/src/data-api/reference-store.mjs';
import { assertDataBackend } from '../../src/data/backend.mjs';
import { createSqliteDataBackend } from '../../src/data/sqlite-backend.mjs';
import { applyTables, physicalTable } from '../../src/loader/tables.mjs';
import { prepareSystemStore } from '../../src/store/index.mjs';
import { localDataCases } from './local-cases.mjs';

const A = { tenant: 't1', store: 's1' };
const B = { tenant: 't1', store: 's2' };
const cases = [...dataBackendCases, ...localDataCases];

async function sqliteHarness() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'data-backend-'));
  const { store } = await prepareSystemStore({ dataDir: dir });
  const backend = createSqliteDataBackend({ store });
  const prepare = async (plugin, tables) => {
    await applyTables({ store, manifest: { name: plugin, version: '1.0.0', tables } });
    await backend.declare(plugin, tables);
  };
  await prepare('shop', TABLES);
  return {
    backend,
    store,
    A,
    B,
    prepare,
    nullScope: true,
    close: async () => {
      await store.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

function referenceHarness() {
  const store = createReferenceStore();
  const backend = {
    name: 'reference',
    declare: async (plugin, tables) => store.declare(plugin, tables),
    execute: async (scope, plugin, op, input) => store.execute(scope, plugin, op, input),
    rowCount: async (scope, plugin, table) => store.rowCount(scope, plugin, table),
    close: async () => {},
  };
  store.declare('shop', TABLES);
  return {
    backend,
    A,
    B,
    prepare: async (plugin, tables) => store.declare(plugin, tables),
    nullScope: false,
    close: async () => {},
  };
}

for (const [name, make] of [
  ['sqlite', sqliteHarness],
  ['reference', async () => referenceHarness()],
]) {
  for (const { id, run } of cases) {
    test(`${name} backend: ${id}`, async (t) => {
      const h = await make();
      t.after(() => h.close());
      await run(h);
    });
  }
}

test('the sqlite backend satisfies the backend seam and refuses a table that was not created', async (t) => {
  const h = await sqliteHarness();
  t.after(() => h.close());
  assertDataBackend(h.backend);
  assert.equal(h.backend.name, 'sqlite');
  assert.throws(() => assertDataBackend({ name: 'x', declare() {}, execute() {} }), /rowCount/);
  await assert.rejects(
    h.backend.declare('shop', [{ name: 'ghost', columns: [{ name: 'a', type: 'text' }] }]),
    /does not exist/,
  );
  await assert.rejects(h.backend.declare('Bad Name', TABLES), TypeError);
});

test('the host writes the scope columns and a platform scope is stored as null columns', async (t) => {
  const h = await sqliteHarness();
  t.after(() => h.close());
  const table = physicalTable('shop', 'payments');
  const row = { order_id: 'o1', event_id: 'e1', status: 'created', amount: '5', attempts: 0, settled: false };
  await h.backend.execute(A, 'shop', 'insert', { table: 'payments', row });
  await h.backend.execute({ tenant: 't1', store: null }, 'shop', 'insert', { table: 'payments', row });
  await h.backend.execute({ tenant: null, store: null }, 'shop', 'insert', { table: 'payments', row });
  const stored = await h.store.all(`SELECT scope_key, tenant_id, store_id FROM ${table} ORDER BY scope_key`);
  assert.deepEqual(stored, [
    { scope_key: 'platform', tenant_id: null, store_id: null },
    { scope_key: 'tenant:t1', tenant_id: 't1', store_id: null },
    { scope_key: 'tenant:t1/store:s1', tenant_id: 't1', store_id: 's1' },
  ]);
  await assert.rejects(
    h.backend.execute({ tenant: null, store: 's1' }, 'shop', 'list', { table: 'payments' }),
    (e) => e.code === 'internal_error',
  );
  await assert.rejects(
    h.backend.execute(undefined, 'shop', 'list', { table: 'payments' }),
    (e) => e.code === 'internal_error',
  );
});

test('parallel inserts of one unique key leave exactly one row and one refusal per extra call', async (t) => {
  const h = await sqliteHarness();
  t.after(() => h.close());
  const row = { order_id: 'o1', event_id: 'same', status: 'created', amount: '5', attempts: 0, settled: false };
  const results = await Promise.allSettled(
    Array.from({ length: 8 }, () => h.backend.execute(A, 'shop', 'insert', { table: 'payments', row })),
  );
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.ok(results.filter((r) => r.status === 'rejected').every((r) => r.reason.code === 'conflict'));
  assert.equal(await h.backend.rowCount(A, 'shop', 'payments'), 1);
});

test('wide amounts sort and compare as numbers, not as text', async (t) => {
  const h = await sqliteHarness();
  t.after(() => h.close());
  const tables = [{ name: 'ledger', columns: [{ name: 'amount', type: 'money' }], indexes: [{ columns: ['amount'] }] }];
  await h.prepare('books', tables);
  for (const amount of ['9', '10', '100', '9223372036854775807', '99'])
    await h.backend.execute(A, 'books', 'insert', { table: 'ledger', row: { amount } });
  const list = await h.backend.execute(A, 'books', 'list', { table: 'ledger', order_by: { column: 'amount' } });
  assert.deepEqual(
    list.items.map((r) => r.amount),
    ['9', '10', '99', '100', '9223372036854775807'],
  );
  const big = await h.backend.execute(A, 'books', 'list', { table: 'ledger', where: { amount: { gt: '100' } } });
  assert.deepEqual(
    big.items.map((r) => r.amount),
    ['9223372036854775807'],
  );
});
