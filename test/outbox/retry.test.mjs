import assert from 'node:assert/strict';
import test from 'node:test';
import { silentLogger } from '../../src/obs/log.mjs';
import { backoffMs, createOutbox } from '../../src/outbox/outbox.mjs';
import { createRelay } from '../../src/outbox/relay.mjs';
import { openSqliteStore } from './helpers.mjs';

const scope = { tenant: 'tenant-a', store: 'store-a' };

test('backoffMs doubles until the cap', () => {
  assert.equal(backoffMs(1), 2000);
  assert.equal(backoffMs(2), 4000);
  assert.equal(backoffMs(20), 600_000);
});

test('failures retry with backoff then park as dead; requeue resumes later versions', async (t) => {
  let now = Date.parse('2026-01-01T00:00:00.000Z');
  const clock = () => new Date(now);
  const store = await openSqliteStore(t);
  const outbox = createOutbox({
    store,
    clock,
    options: { maxAttempts: 3, baseBackoffMs: 1000, maxBackoffMs: 10_000, leaseMs: 1000 },
  });
  await outbox.append(null, {
    name: 'payment.status_changed',
    payload: { v: 1 },
    source: 'core',
    scope,
    entity: { type: 'pay', id: 'p1', version: 1 },
  });
  await outbox.append(null, {
    name: 'payment.status_changed',
    payload: { v: 2 },
    source: 'core',
    scope,
    entity: { type: 'pay', id: 'p1', version: 2 },
  });

  let _fails = 0;
  const events = {
    deliver: async () => {
      _fails += 1;
      return { delivered: [], failed: [{ plugin: 'watcher', code: 'handler_failed' }] };
    },
  };
  const relay = createRelay({
    store,
    outbox,
    events,
    runnerId: 'r1',
    log: silentLogger,
    clock,
    scopes: async () => [scope],
  });

  for (let i = 0; i < 3; i += 1) {
    await relay.tick();
    now += 60_000;
  }
  const counts = await outbox.counts(scope);
  assert.equal(counts.dead, 1);
  assert.equal(counts.pending, 1);
  const blocked = await outbox.claim(scope, 'r2');
  assert.equal(blocked.length, 0);

  await outbox.requeue(scope, (await store.all('SELECT id FROM event_outbox WHERE status = ?', ['dead']))[0].id);
  events.deliver = async () => ({ delivered: ['watcher'], failed: [] });
  const flow = [];
  events.deliver = async (envelope) => {
    flow.push(envelope.payload.v);
    return { delivered: ['watcher'], failed: [] };
  };
  await relay.tick();
  await relay.tick();
  assert.deepEqual(flow, [1, 2]);
});

test('per-subscriber dedupe skips already successful subscribers on retry', async (t) => {
  let now = Date.parse('2026-01-01T00:00:00.000Z');
  const clock = () => new Date(now);
  const store = await openSqliteStore(t);
  const outbox = createOutbox({
    store,
    clock,
    options: { maxAttempts: 5, baseBackoffMs: 1000, leaseMs: 500 },
  });
  await outbox.append(null, {
    name: 'payment.status_changed',
    payload: { n: 1 },
    source: 'core',
    scope,
  });
  const hits = { a: 0, b: 0 };
  let failB = true;
  const events = {
    deliver: async (_envelope, { skip }) => {
      const delivered = [];
      const failed = [];
      if (!skip.has('a')) {
        hits.a += 1;
        delivered.push('a');
      }
      if (!skip.has('b')) {
        hits.b += 1;
        if (failB) failed.push({ plugin: 'b', code: 'handler_failed' });
        else delivered.push('b');
      }
      return { delivered, failed };
    },
  };
  const relay = createRelay({
    store,
    outbox,
    events,
    runnerId: 'r1',
    log: silentLogger,
    clock,
    scopes: async () => [scope],
  });
  await relay.tick();
  failB = false;
  now += 60_000;
  await relay.tick();
  assert.equal(hits.a, 1);
  assert.equal(hits.b, 2);
});
