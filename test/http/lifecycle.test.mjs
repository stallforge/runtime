import assert from 'node:assert/strict';
import test from 'node:test';
import { createLifecycle } from '../../src/http/lifecycle.mjs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('readiness flag, in-flight tracking and ordered shutdown hooks', async () => {
  const order = [];
  const life = createLifecycle({ drainMs: 50, hookTimeoutMs: 30 });
  assert.equal(life.isReady(), false);
  assert.equal(life.state(), 'starting');
  life.markReady();
  assert.equal(life.isReady(), true);
  assert.equal(life.state(), 'ready');

  const done = life.track();
  assert.equal(life.inFlight(), 1);
  done();
  assert.equal(life.inFlight(), 0);

  life.addShutdownHook('first', async () => {
    order.push('first');
  });
  life.addShutdownHook('second', async () => {
    order.push('second');
  });
  life.addShutdownHook(
    'slow',
    async () => {
      await wait(5);
      order.push('slow');
    },
    { timeoutMs: 100 },
  );

  const shutting = life.shutdown('test');
  assert.equal(life.isShuttingDown(), true);
  await shutting;
  assert.deepEqual(order, ['slow', 'second', 'first']);
  assert.equal(life.state(), 'stopped');
  assert.equal(life.isReady(), false);

  // hooks run reverse order; a hanging hook is abandoned after timeout
  const life2 = createLifecycle({ drainMs: 10, hookTimeoutMs: 20 });
  life2.markReady();
  let finished = false;
  life2.addShutdownHook('hang', () => new Promise(() => {}), { timeoutMs: 15 });
  life2.addShutdownHook('after', async () => {
    finished = true;
  });
  await life2.shutdown('hang-test');
  assert.equal(finished, true);
});

test('shutdown runs once; drain waits then gives up; double release is harmless', async () => {
  const life = createLifecycle({ drainMs: 30, hookTimeoutMs: 20 });
  life.markReady();
  const release = life.track();
  const first = life.shutdown('once');
  const second = life.shutdown('again');
  assert.equal(first, second);
  await wait(5);
  release();
  release();
  const result = await first;
  assert.equal(life.state(), 'stopped');
  assert.ok(result);

  const stuck = createLifecycle({ drainMs: 20, hookTimeoutMs: 10 });
  stuck.markReady();
  stuck.track();
  const drained = await stuck.shutdown('stuck');
  assert.equal(drained.ok, false);
});

test('layer drains an in-flight request; real server closes and runs hooks in reverse', async () => {
  const { defineRoute, STAGES } = await import('../../src/http/route.mjs');
  const { createRouteLayer } = await import('../../src/http/layer.mjs');
  const { startServer } = await import('../../src/http/server.mjs');
  const { defaultAuthorize } = await import('../../src/http/access.mjs');
  const life = createLifecycle({ drainMs: 200, hookTimeoutMs: 50 });
  const order = [];
  life.addShutdownHook('a', async () => order.push('a'));
  life.addShutdownHook('b', async () => order.push('b'));
  const route = defineRoute({
    method: 'GET',
    path: '/slow',
    stages: STAGES,
    policy: { public: true, reason: 'health: shutdown drain fixture' },
    handler: async () => {
      await wait(40);
      return { body: { ok: true } };
    },
  });
  const layer = createRouteLayer({
    getStage: () => 'system',
    authorize: defaultAuthorize,
    lifecycle: life,
  });
  layer.register(route);
  life.markReady();
  const pending = layer.fetch(new Request('http://localhost/slow'));
  await wait(5);
  const shut = life.shutdown('drain');
  const response = await pending;
  assert.equal(response.status, 200);
  await shut;
  assert.deepEqual(order, ['b', 'a']);

  const life2 = createLifecycle({ drainMs: 50, hookTimeoutMs: 30 });
  const order2 = [];
  life2.addShutdownHook('x', async () => order2.push('x'));
  life2.addShutdownHook('y', async () => order2.push('y'));
  const layer2 = createRouteLayer({
    getStage: () => 'system',
    authorize: defaultAuthorize,
    lifecycle: life2,
  });
  layer2.register(
    defineRoute({
      method: 'GET',
      path: '/live',
      stages: STAGES,
      policy: { public: true, reason: 'health: listener fixture' },
      handler: async () => ({ body: { ok: true } }),
    }),
  );
  life2.markReady();
  const { server, port } = await startServer({ layer: layer2, port: 0, lifecycle: life2 });
  assert.equal((await fetch(`http://127.0.0.1:${port}/live`)).status, 200);
  await life2.shutdown('close');
  assert.deepEqual(order2, ['y', 'x']);
  await new Promise((resolve) => server.close(resolve));
});
