import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultAuthorize } from '../../src/http/access.mjs';
import { defineRoute, STAGES } from '../../src/http/route.mjs';
import { as, call, makeLayer } from './helpers.mjs';

const nameBody = {
  type: 'object',
  additionalProperties: false,
  required: ['name'],
  properties: { name: { type: 'string', maxLength: 20 }, when: { type: 'string', format: 'date-time' } },
};
const pageQuery = {
  type: 'object',
  additionalProperties: false,
  properties: { page: { type: 'integer', minimum: 1 } },
};
const route = (o) =>
  defineRoute({
    method: 'POST',
    path: '/t/echo/:id',
    stages: STAGES,
    policy: { authenticated: true },
    idempotency: 'none',
    handler: async (ctx) => ({ body: { page: ctx.query.page ?? null, name: ctx.body?.name ?? null } }),
    ...o,
  });
const json = { 'content-type': 'application/json' };

test('input matrix: every bad input is bad_input with a rule and a request id', async () => {
  const { layer } = makeLayer([route({ schema: { body: nameBody, query: pageQuery } })]);
  const cases = [
    ['/t/echo/a', {}, /JSON body is required/, null],
    ['/t/echo/a', { rawBody: '{bad', headers: json }, /not valid UTF-8 JSON/, null],
    ['/t/echo/a', { rawBody: '{}', headers: { 'content-type': 'text/plain' } }, /Content-Type/, null],
    ['/t/echo/a', { body: { name: 'a', extra: 1 } }, /extra/, 'additionalProperties'],
    ['/t/echo/a', { body: { name: 5 } }, /name/, 'type'],
    ['/t/echo/a', { body: { name: 'a', when: 'nope' } }, /when/, 'format'],
    ['/t/echo/a', { rawBody: '{"name":"a","__proto__":{"x":1}}', headers: json }, /forbidden key/, null],
    ['/t/echo/a?page=2', { body: { name: 'a' } }, /page/, 'type'],
    [`/t/echo/${'a'.repeat(201)}`, { body: { name: 'a' } }, /id/, 'maxLength'],
  ];
  for (const [path, init, message, rule] of cases) {
    const r = await call(layer, 'POST', path, { ...init, headers: { ...as('staff'), ...init.headers } });
    assert.deepEqual([r.status, r.json.error.code, Boolean(r.json.error.request_id)], [400, 'bad_input', true], path);
    assert.match(r.json.error.message, message, path);
    if (rule) assert.equal(r.json.error.details.rule, rule, path);
  }
});

test('access decisions, route-level authentication and path variants', async () => {
  const seen = [];
  const denials = [];
  let reached = 0;
  const get = (path, o) => route({ method: 'GET', path, ...o });
  const perm = {
    type: 'object',
    additionalProperties: false,
    properties: { store: { type: 'string', maxLength: 20 } },
  };
  const { layer } = makeLayer(
    [
      get('/t/public', { policy: { public: true, reason: 'webhook: fixture endpoint for tests' } }),
      get('/t/authed', {}),
      get('/t/perm', {
        policy: { permission: 'orders:read' },
        schema: { query: perm },
        scope: ({ query }) => ({ store_id: query.store ?? null }),
      }),
      route({ path: '/t/none', policy: undefined, schema: { body: nameBody } }),
      get('/t/special', {
        policy: { permission: 'special:read' },
        authenticate: async (i) =>
          i.headers['x-special'] === 'fixture'
            ? { id: 'svc', type: 'service', grants: ['special:read'] }
            : i.fallback(),
      }),
      get('/t/ping', {
        handler: async () => {
          reached += 1;
          return { body: {} };
        },
      }),
    ],
    {
      authorize: async (actor, name, info) => {
        seen.push([actor.id, name, info.scope]);
        return defaultAuthorize(actor, name);
      },
      onDenied: (r) => denials.push([r.route, r.reason, r.actorId]),
    },
  );
  const status = async (method, path, init) => (await call(layer, method, path, init)).status;
  assert.deepEqual(
    [
      await status('GET', '/t/public'),
      await status('GET', '/t/authed'),
      await status('GET', '/t/authed', { headers: as('staff') }),
      await status('GET', '/t/perm?store=s1'),
    ],
    [200, 401, 200, 401],
  );
  const denied = await call(layer, 'GET', '/t/perm?store=s1', { headers: as('staff') });
  assert.deepEqual(
    [denied.status, denied.json.error.code, await status('GET', '/t/perm?store=s1', { headers: as('su') })],
    [403, 'forbidden', 200],
  );
  assert.deepEqual(seen[0], ['staff-1', 'orders:read', { store_id: 's1' }]);
  for (const who of [{}, as('staff'), as('reader')])
    assert.equal(await status('POST', '/t/none', { headers: who, body: { name: 'a' } }), 403);
  assert.equal(await status('POST', '/t/none', { headers: as('su'), body: { name: 'a' } }), 200);
  assert.equal(
    await status('POST', '/t/none', { headers: as('staff'), rawBody: '{bad' }),
    403,
    'no policy decides before parsing',
  );
  assert.deepEqual(
    [
      await status('GET', '/t/special', { headers: { 'x-special': 'fixture' } }),
      await status('GET', '/t/special'),
      await status('GET', '/t/special', { headers: as('su') }),
    ],
    [200, 401, 200],
  );
  assert.deepEqual(denials[0], ['GET /t/authed', 'unauthenticated', null]);
  assert.ok(denials.some(([id, reason]) => id === 'POST /t/none' && reason === 'no_policy'));
  for (const path of ['/T/ping', '/t/ping/', '/t//ping', '/t/ping%2f', '/t/ping;x=1', '/t/%70ing/..'])
    assert.notEqual(await status('GET', path), 200, path);
  assert.equal(reached, 0);
  assert.equal(await status('GET', '/t/ping', { headers: as('staff') }), 200);
});

test('coercion and body cap', async () => {
  const plain = route({
    schema: { body: nameBody, query: pageQuery },
    coerceQuery: false,
  });
  const coerced = route({
    path: '/t/coerce/:id',
    schema: { body: nameBody, query: pageQuery },
    coerceQuery: true,
  });
  const capped = route({
    path: '/t/cap/:id',
    schema: { body: nameBody },
    maxBodyBytes: 20,
  });
  const { layer } = makeLayer([plain, coerced, capped]);
  const noCoerce = await call(layer, 'POST', '/t/echo/a?page=2', { headers: as('staff'), body: { name: 'a' } });
  assert.equal(noCoerce.status, 400);
  const yes = await call(layer, 'POST', '/t/coerce/a?page=2', { headers: as('staff'), body: { name: 'a' } });
  assert.deepEqual([yes.status, yes.json.page], [200, 2]);
  // Body without schema:
  const noBodySchema = defineRoute({
    method: 'POST',
    path: '/t/nobody',
    stages: STAGES,
    policy: { authenticated: true },
    idempotency: 'none',
    handler: async () => ({ body: { ok: true } }),
  });
  const { layer: layer2 } = makeLayer([noBodySchema, capped]);
  const unexpected = await call(layer2, 'POST', '/t/nobody', { headers: as('staff'), body: { name: 'a' } });
  assert.equal(unexpected.status, 400);
  // 20 byte cap: {"name":"ab"} is 13 bytes; a longer name overflows.
  const fitting = JSON.stringify({ name: 'ab' });
  assert.ok(Buffer.byteLength(fitting) <= 20);
  const okCap = await call(layer2, 'POST', '/t/cap/a', {
    headers: { ...as('staff'), 'content-type': 'application/json' },
    rawBody: fitting,
  });
  assert.equal(okCap.status, 200);
  const over = JSON.stringify({ name: 'abcdefghijkl' });
  assert.ok(Buffer.byteLength(over) > 20);
  const tooBig = await call(layer2, 'POST', '/t/cap/a', {
    headers: { ...as('staff'), 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(over)) },
    rawBody: over,
  });
  assert.equal(tooBig.status, 413);
  const declared = await call(layer2, 'POST', '/t/cap/a', {
    headers: { ...as('staff'), 'content-type': 'application/json', 'content-length': '9999' },
    rawBody: fitting,
  });
  assert.equal(declared.status, 413);
  const badLen = await call(layer2, 'POST', '/t/cap/a', {
    headers: { ...as('staff'), 'content-type': 'application/json', 'content-length': 'nope' },
    rawBody: fitting,
  });
  assert.equal(badLen.status, 400);
});

test('stages, version headers and handler header rules', async () => {
  const sunset = new Date('2027-01-01T00:00:00Z').toUTCString();
  const r = defineRoute({
    method: 'GET',
    path: '/t/stage',
    stages: ['system'],
    policy: { public: true, reason: 'health: stage check' },
    handler: async () => ({
      headers: {
        'x-content-type-options': 'wrong',
        'cache-control': 'public, max-age=9',
        'set-cookie': ['a=1', 'b=2'],
        'api-version': '99',
      },
      body: { ok: true },
    }),
  });
  const { layer } = makeLayer([r], {
    getStage: () => 'setup',
    versions: { supported: [0, 1], deprecated: { 0: sunset } },
  });
  assert.equal((await call(layer, 'GET', '/t/stage')).status, 404);
  const { layer: live } = makeLayer([r], {
    getStage: () => 'system',
    versions: { supported: [0, 1], deprecated: { 0: sunset } },
  });
  const def = await call(live, 'GET', '/t/stage');
  assert.equal(def.status, 200);
  assert.equal(def.headers.get('api-version'), '1');
  assert.equal(def.headers.get('deprecation'), null);
  assert.equal(def.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(def.headers.get('cache-control'), 'public, max-age=9');
  assert.deepEqual(
    def.headers.getSetCookie?.() ?? [...def.headers].filter(([k]) => k === 'set-cookie').map(([, v]) => v),
    ['a=1', 'b=2'],
  );
  const old = await call(live, 'GET', '/t/stage', { headers: { 'api-version': '0' } });
  assert.equal(old.headers.get('deprecation'), 'true');
  assert.equal(old.headers.get('sunset'), sunset);
  const bad = await call(live, 'GET', '/t/stage', { headers: { 'api-version': '7' } });
  assert.equal(bad.status, 400);
  assert.ok(bad.json.error.details.supported);
});

test('error envelope, request id and shutdown', async () => {
  const { HttpError } = await import('../../src/http/errors.mjs');
  const errorCodes = (await import('#contracts/error-codes.json', { with: { type: 'json' } })).default;
  for (const entry of errorCodes.codes) {
    const err = new HttpError(entry.code, 'x');
    assert.equal(err.status, entry.status);
  }
  assert.throws(() => new HttpError('not_a_real_code', 'x'), TypeError);
  const { layer, log } = makeLayer([
    route({
      path: '/t/err/:id',
      schema: { body: nameBody },
      handler: async (ctx) => {
        if (ctx.body.name === 'listed') throw new HttpError('forbidden', 'nope', { details: { why: 1 } });
        if (ctx.body.name === 'domain') {
          const e = new Error('mapped');
          e.code = 'conflict';
          throw e;
        }
        if (ctx.body.name === 'boom') throw new Error('secret stack');
        if (ctx.body.name === 'badstatus') return { status: 99, body: {} };
        return { body: { ok: true } };
      },
    }),
  ]);
  const listed = await call(layer, 'POST', '/t/err/a', { headers: as('staff'), body: { name: 'listed' } });
  assert.deepEqual([listed.status, listed.json.error.code, listed.json.error.details.why], [403, 'forbidden', 1]);
  const domain = await call(layer, 'POST', '/t/err/a', { headers: as('staff'), body: { name: 'domain' } });
  assert.equal(domain.json.error.code, 'conflict');
  const boom = await call(layer, 'POST', '/t/err/a', { headers: as('staff'), body: { name: 'boom' } });
  assert.equal(boom.status, 500);
  assert.equal(boom.json.error.code, 'internal_error');
  assert.ok(!boom.text.includes('secret stack'));
  assert.ok(log.records().some((r) => r.event === 'request_failed'));
  const badstatus = await call(layer, 'POST', '/t/err/a', { headers: as('staff'), body: { name: 'badstatus' } });
  assert.equal(badstatus.status, 500);
  const keep = await call(layer, 'POST', '/t/err/a', {
    headers: { ...as('staff'), 'x-request-id': 'keep-this-id' },
    body: { name: 'a' },
  });
  assert.equal(keep.headers.get('x-request-id'), 'keep-this-id');
  const replace = await call(layer, 'POST', '/t/err/a', {
    headers: { ...as('staff'), 'x-request-id': 'bad id' },
    body: { name: 'a' },
  });
  assert.notEqual(replace.headers.get('x-request-id'), 'bad id');
  const { layer: down } = makeLayer([route({ path: '/t/down/:id', schema: { body: nameBody } })], {
    lifecycle: { isShuttingDown: () => true },
  });
  const unavailable = await call(down, 'POST', '/t/down/a', { headers: as('staff'), body: { name: 'a' } });
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.headers.get('retry-after'), '5');
});

test('idempotency hook sees key, template, actor and canonical body hash', async () => {
  const { canonicalBodyHash } = await import('../../src/http/body.mjs');
  const calls = [];
  const { layer } = makeLayer(
    [
      route({
        path: '/t/idemp/:id',
        schema: { body: nameBody },
        idempotency: 'required',
        handler: async (ctx) => {
          if (ctx.body.name === 'fail') return { status: 503, body: { ok: false } };
          return { body: { ok: true } };
        },
      }),
      route({
        path: '/t/ignore/:id',
        schema: { body: nameBody },
        idempotency: 'none',
        handler: async () => ({ body: { ok: true } }),
      }),
    ],
    {
      idempotency: {
        begin: async (args) => {
          calls.push(args);
          if (args.key === 'replay')
            return { replay: { status: 200, headers: {}, body: { replayed: true } }, complete() {}, release() {} };
          return {
            complete: async () => {
              calls.push(['complete', args.key]);
            },
            release: async () => {
              calls.push(['release', args.key]);
            },
          };
        },
      },
    },
  );
  const missing = await call(layer, 'POST', '/t/idemp/a', { headers: as('staff'), body: { name: 'a' } });
  assert.equal(missing.json.error.code, 'idempotency_key_missing');
  const spaced = await call(layer, 'POST', '/t/idemp/a', {
    headers: { ...as('staff'), 'idempotency-key': 'has space' },
    body: { name: 'a' },
  });
  assert.equal(spaced.status, 400);
  const ok = await call(layer, 'POST', '/t/idemp/a', {
    headers: { ...as('staff'), 'idempotency-key': 'k1' },
    body: { name: 'a' },
  });
  assert.equal(ok.status, 200);
  assert.equal(calls[0].route, '/t/idemp/:id');
  assert.equal(calls[0].actor.id, 'staff-1');
  assert.equal(calls[0].bodyHash, canonicalBodyHash({ name: 'a' }));
  assert.ok(calls.some((c) => Array.isArray(c) && c[0] === 'complete'));
  const replay = await call(layer, 'POST', '/t/idemp/a', {
    headers: { ...as('staff'), 'idempotency-key': 'replay' },
    body: { name: 'a' },
  });
  assert.equal(replay.headers.get('idempotent-replayed'), 'true');
  assert.equal(replay.json.replayed, true);
  const fail = await call(layer, 'POST', '/t/idemp/a', {
    headers: { ...as('staff'), 'idempotency-key': 'k2' },
    body: { name: 'fail' },
  });
  assert.equal(fail.status, 503);
  assert.ok(calls.some((c) => Array.isArray(c) && c[0] === 'release' && c[1] === 'k2'));
  const ignored = await call(layer, 'POST', '/t/ignore/a', {
    headers: { ...as('staff'), 'idempotency-key': 'whatever' },
    body: { name: 'a' },
  });
  assert.equal(ignored.status, 200);
});
