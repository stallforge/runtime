import assert from 'node:assert/strict';
import test from 'node:test';
import { createRouteLayer } from '../../src/http/layer.mjs';
import { defineRoute, isRoute } from '../../src/http/route.mjs';
import { as, makeLayer } from './helpers.mjs';

const okHandler = async () => ({ body: { ok: true } });
const closed = { type: 'object', additionalProperties: false, properties: {} };

test('missing policy is null; the three forms are accepted', () => {
  assert.equal(defineRoute({ method: 'GET', path: '/a', stages: ['system'], handler: okHandler }).policy, null);
  assert.deepEqual(
    defineRoute({
      method: 'GET',
      path: '/b',
      stages: ['system'],
      policy: { permission: 'system:read' },
      handler: okHandler,
    }).policy,
    { permission: 'system:read' },
  );
  assert.deepEqual(
    defineRoute({
      method: 'GET',
      path: '/c',
      stages: ['system'],
      policy: { authenticated: true },
      handler: okHandler,
    }).policy,
    { authenticated: true },
  );
  assert.deepEqual(
    defineRoute({
      method: 'GET',
      path: '/d',
      stages: ['system'],
      policy: { public: true, reason: 'health: liveness probe' },
      handler: okHandler,
    }).policy,
    { public: true, reason: 'health: liveness probe' },
  );
});

test('fifteen or more malformed declarations throw TypeError', () => {
  const bad = [
    { method: 'TRACE', path: '/x', stages: ['system'], handler: okHandler },
    { method: 'GET', path: 'x', stages: ['system'], handler: okHandler },
    { method: 'GET', path: '/:Bad', stages: ['system'], handler: okHandler },
    { method: 'GET', path: '/:id/:id', stages: ['system'], handler: okHandler },
    { method: 'GET', path: '/x', stages: [], handler: okHandler },
    { method: 'GET', path: '/x', stages: ['nope'], handler: okHandler },
    { method: 'GET', path: '/x', stages: ['system', 'system'], handler: okHandler },
    { method: 'GET', path: '/x', stages: ['system'], handler: null },
    { method: 'GET', path: '/x', stages: ['system'], handler: okHandler, idempotency: 'required' },
    { method: 'POST', path: '/x', stages: ['system'], handler: okHandler, idempotency: 'maybe' },
    { method: 'GET', path: '/x', stages: ['system'], handler: okHandler, policy: { permission: 'Bad' } },
    { method: 'GET', path: '/x', stages: ['system'], handler: okHandler, policy: { authenticated: false } },
    { method: 'GET', path: '/x', stages: ['system'], handler: okHandler, policy: { public: true, reason: 'nope' } },
    {
      method: 'GET',
      path: '/x',
      stages: ['system'],
      handler: okHandler,
      schema: { body: { type: 'object' } },
    },
    {
      method: 'GET',
      path: '/x',
      stages: ['system'],
      handler: okHandler,
      schema: { body: { type: 'object', additionalProperties: true } },
    },
    {
      method: 'POST',
      path: '/x',
      stages: ['system'],
      handler: okHandler,
      schema: { params: { type: 'string', additionalProperties: false } },
    },
  ];
  assert.ok(bad.length >= 15);
  for (const def of bad) assert.throws(() => defineRoute(def), TypeError);
});

test('the layer throws without authorize or getStage; registration rules hold', async () => {
  assert.throws(() => createRouteLayer({ getStage: () => 'system' }), /authorize/);
  assert.throws(() => createRouteLayer({ authorize: () => true }), /getStage/);
  const route = defineRoute({
    method: 'GET',
    path: '/once',
    stages: ['system'],
    policy: { public: true, reason: 'health: once only' },
    handler: okHandler,
  });
  assert.equal(isRoute(route), true);
  const { layer } = makeLayer([route]);
  assert.throws(() => layer.register(route), /twice/);
  assert.throws(() => layer.register({ method: 'GET', path: '/x' }), TypeError);
  assert.throws(
    () =>
      makeLayer([
        defineRoute({
          method: 'POST',
          path: '/bad',
          stages: ['system'],
          policy: { authenticated: true },
          schema: { body: { type: 'object', additionalProperties: true, properties: { a: { type: 'string' } } } },
          handler: okHandler,
        }),
      ]),
    TypeError,
  );
  const listed = layer.routes();
  assert.deepEqual(
    listed.map((r) => [r.id, r.policy?.public]),
    [['GET /once', true]],
  );
  await layer.fetch(new Request('http://localhost/once'));
  assert.throws(
    () =>
      layer.register(
        defineRoute({
          method: 'GET',
          path: '/late',
          stages: ['system'],
          policy: { public: true, reason: 'health: too late' },
          handler: okHandler,
        }),
      ),
    /after the first request/,
  );
});
