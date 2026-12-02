import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { trace } from '@opentelemetry/api';
import { defineRoute, STAGES } from '../../src/http/route.mjs';
import { createMetrics, loadMetricsToken } from '../../src/obs/metrics.mjs';
import { as, call, makeLayer } from '../http/helpers.mjs';

const spans = [];
const provider = {
  getTracer() {
    return {
      startActiveSpan(name, options, fn) {
        const span = {
          name,
          kind: options.kind,
          attributes: { ...options.attributes },
          status: null,
          setAttribute(k, v) {
            this.attributes[k] = v;
          },
          setStatus(status) {
            this.status = status;
          },
          end() {
            spans.push({ name: this.name, kind: this.kind, attributes: { ...this.attributes }, status: this.status });
          },
        };
        return fn(span);
      },
    };
  },
};
trace.setGlobalTracerProvider(provider);

test('counters and gauges render; refuse negatives; overflow labels; metrics token', async () => {
  const metrics = createMetrics();
  const c = metrics.counter('demo_total', 'help "quoted"\nline', ['route']);
  c.inc({ route: 'a"b' }, 2);
  assert.throws(() => c.inc({}, -1), RangeError);
  assert.throws(() => metrics.counter('demo_total', 'again'), /twice/);
  const g = metrics.gauge('demo_gauge', 'g', ['x']);
  g.set({ x: '1' }, 3);
  const text = metrics.render();
  assert.match(text, /demo_total/);
  assert.match(text, /route="a\\"b"/);
  const many = createMetrics();
  const overflow = many.counter('overflow_total', 'o', ['n']);
  for (let i = 0; i < 501; i += 1) overflow.inc({ n: String(i) });
  assert.match(many.render(), /n="overflow"/);
  assert.equal(await loadMetricsToken(undefined), null);
  const dir = await mkdtemp(path.join(tmpdir(), 'metrics-'));
  await assert.rejects(loadMetricsToken(path.join(dir, 'missing')), /ENOENT|no such file/i);
  const short = path.join(dir, 'short');
  await writeFile(short, 'too-short');
  await assert.rejects(loadMetricsToken(short), /32/);
  const tokenPath = path.join(dir, 'token');
  const token = 'a'.repeat(32);
  await writeFile(tokenPath, `${token}\n`);
  const loaded = await loadMetricsToken(tokenPath);
  assert.equal(typeof loaded.matches, 'function');
  assert.equal(loaded.matches(token), true);
  assert.equal(loaded.matches('wrong'), false);
});

test('layer counts requests by template and records server spans', async () => {
  spans.length = 0;
  const metrics = createMetrics();
  const route = defineRoute({
    method: 'GET',
    path: '/items/:id',
    stages: STAGES,
    policy: { authenticated: true },
    handler: async (ctx) => {
      if (ctx.params.id === 'boom') throw new Error('nope');
      return { body: { id: ctx.params.id } };
    },
  });
  const { layer } = makeLayer([route], { metrics });
  assert.equal((await call(layer, 'GET', '/items/1', { headers: as('staff') })).status, 200);
  assert.equal((await call(layer, 'GET', '/items/boom', { headers: as('staff') })).status, 500);
  assert.equal((await call(layer, 'GET', '/nope')).status, 404);
  const rendered = metrics.render();
  assert.match(rendered, /route="\/items\/:id"/);
  assert.ok(!rendered.includes('/items/1'));
  assert.match(rendered, /route="unmatched"/);
  assert.match(rendered, /http_requests_in_flight/);
  assert.ok(spans.some((s) => s.name === 'GET /items/:id' && s.attributes['http.route'] === '/items/:id'));
  assert.ok(spans.some((s) => s.name === 'GET /items/:id'));
});
