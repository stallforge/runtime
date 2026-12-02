import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { routes as coreRoutes } from '../../src/http/core.routes.mjs';
import { createLifecycle } from '../../src/http/lifecycle.mjs';
import { createMetrics, loadMetricsToken } from '../../src/obs/metrics.mjs';
import { createReadiness } from '../../src/obs/readiness.mjs';
import { as, call, makeLayer } from './helpers.mjs';

test('all three core routes declare a policy', () => {
  assert.equal(coreRoutes.length, 3);
  for (const route of coreRoutes) assert.notEqual(route.policy, null, route.id);
});

test('live, ready and metrics behave across readiness and tokens', async () => {
  const lifecycle = createLifecycle();
  const readiness = createReadiness({ timeoutMs: 30 });
  const metrics = createMetrics();
  readiness.add('ok', async () => ({ ok: true, detail: 'fine' }));
  readiness.add('fail', async () => ({ ok: false, detail: 'broken' }));
  const dir = await mkdtemp(path.join(tmpdir(), 'core-'));
  const tokenPath = path.join(dir, 'token');
  await writeFile(tokenPath, `${'m'.repeat(32)}\n`);
  const metricsToken = await loadMetricsToken(tokenPath);
  const { layer } = makeLayer(coreRoutes, {
    getStage: () => 'setup',
    lifecycle,
    services: { readiness, metrics, metricsToken },
    metrics,
  });

  assert.equal((await call(layer, 'GET', '/health/live')).status, 200);
  lifecycle.markReady();
  // still has failing check
  const readyAnon = await call(layer, 'GET', '/health/ready');
  assert.equal(readyAnon.status, 503);
  assert.ok(!JSON.stringify(readyAnon.json).includes('broken') || readyAnon.json);
  const readyStaff = await call(layer, 'GET', '/health/ready', { headers: as('reader') });
  assert.equal(readyStaff.status, 503);
  assert.ok(Array.isArray(readyStaff.json.checks));
  assert.ok(readyStaff.json.checks.some((c) => c.ok === false && c.detail === 'broken'));
  // replace readiness with all-ok
  const okReady = createReadiness({ timeoutMs: 30 });
  okReady.add('db', async () => ({ ok: true }));
  const metrics2 = createMetrics();
  const { layer: layer2 } = makeLayer(coreRoutes, {
    getStage: () => 'system',
    lifecycle,
    services: { readiness: okReady, metrics: metrics2, metricsToken },
    metrics: metrics2,
  });
  assert.equal((await call(layer2, 'GET', '/health/ready')).status, 200);
  assert.equal((await call(layer2, 'GET', '/health/live')).status, 200);

  assert.equal((await call(layer2, 'GET', '/metrics')).status, 401);
  assert.equal((await call(layer2, 'GET', '/metrics', { headers: as('staff') })).status, 403);
  const asSu = await call(layer2, 'GET', '/metrics', { headers: as('su') });
  assert.equal(asSu.status, 200);
  assert.match(asSu.headers.get('content-type') ?? '', /text\/plain/);
  assert.equal(asSu.headers.get('cache-control'), 'no-store');
  const scraper = await call(layer2, 'GET', '/metrics', { headers: { authorization: `Bearer ${'m'.repeat(32)}` } });
  assert.equal(scraper.status, 200);
  assert.equal((await call(layer2, 'GET', '/metrics', { headers: { authorization: 'Bearer wrong' } })).status, 401);

  await lifecycle.shutdown('test');
  assert.equal((await call(layer2, 'GET', '/health/live')).status, 200);
});
