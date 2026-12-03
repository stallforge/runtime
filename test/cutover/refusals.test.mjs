import assert from 'node:assert/strict';
import test from 'node:test';
import { CutoverError, createCutover } from '../../src/cutover/engine.mjs';
import { readConnection } from '../../src/store/boot-connection.mjs';
import { flipBootRecord, readBootRecord } from '../../src/store/boot-record.mjs';
import { freshTarget, openSeededCutover, skipPg } from './helpers.mjs';

test('refusals leave no candidate and no marker', { skip: skipPg }, async (t) => {
  const { anchor, keyring, gate, raw } = await openSeededCutover(t, { audit: 5 });
  const targetEnv = await freshTarget(t);
  const cutover = createCutover({
    anchor,
    gate,
    keyring,
    openTarget: targetEnv.openTarget,
  });

  await raw.exec(`CREATE TABLE p_demo (id TEXT PRIMARY KEY, scope_key TEXT NOT NULL)`);
  await raw.run(`INSERT INTO p_demo (id, scope_key) VALUES ('1', 'x')`);
  await assert.rejects(
    () => cutover.run({ connection: targetEnv.connection, plugin: targetEnv.plugin }),
    (error) => error instanceof CutoverError && error.code === 'plugin_data_present',
  );
  assert.equal(await readConnection(anchor, 'candidate'), null);
  await raw.run(`DELETE FROM p_demo`);

  /** @type {Array<() => void>} */
  const unlocks = [];
  const busy = createCutover({
    anchor,
    gate,
    keyring,
    openTarget: async () => {
      await new Promise((resolve) => {
        unlocks.push(resolve);
      });
      throw new Error('stop after busy was observed');
    },
  });
  const first = busy.run({ connection: targetEnv.connection, plugin: targetEnv.plugin });
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(busy.busy(), true);
  await assert.rejects(
    () => busy.run({ connection: targetEnv.connection, plugin: targetEnv.plugin }),
    (error) => error instanceof CutoverError && error.code === 'busy',
  );
  for (const unlock of unlocks) unlock();
  await assert.rejects(
    () => first,
    (error) => error instanceof CutoverError && error.code === 'copy_failed',
  );

  await anchor.transaction(async (tx) => {
    const now = await readBootRecord(tx);
    await flipBootRecord(tx, { expectedGeneration: now.generation, state: 'migrating', migrationId: 'x' });
  });
  await assert.rejects(
    () => cutover.run({ connection: targetEnv.connection, plugin: targetEnv.plugin }),
    (error) => error instanceof CutoverError && error.code === 'not_ready',
  );
});
