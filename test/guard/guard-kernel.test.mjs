// A real kernel over real HTTP with real plugins that misbehave. Limits are lowered through the kernel environment.
import assert from 'node:assert/strict';
import test from 'node:test';
import { envName } from '../../src/config/index.mjs';
import { conformanceAuditView } from '../../src/guard/audit-view.mjs';
import { adminSession, entries } from '../kernel/helpers.mjs';
import { bootMixed, codeOf, until } from '../plugins/world.mjs';

const FAST = { [envName('PLUGIN_TIMEOUT_MS')]: '100', [envName('PLUGIN_BLOCK_LIMIT_MS')]: '40' };
const SOURCE = `
export const handlers = {
  go: () => { if (globalThis.__break !== false) throw new Error('boom'); return { ok: true }; },
  hang: () => new Promise(() => {}),
  block: () => { const end = Date.now() + 300; while (Date.now() < end); return null; },
  late: async (input, ctx) => { await ctx.sdk.settings.get('mode'); const end = Date.now() + 400; while (Date.now() < end); return null; },
  domain: async () => { throw Object.assign(new Error('taken'), { code: 'conflict' }); },
  fine: async () => ({ status: 200, body: { ok: true } }),
  denied: async (input, ctx) => { const area = 'events'; return ctx.sdk[area].emit('x', null); },
};
export default { async activate() {}, async dispose() { (globalThis.__order ??= []).push('down'); } };
`;
const guarded = (name = 'guarded') => ({
  name,
  manifest: {
    type: 'example',
    capabilities: ['settings:read'],
    settings: [{ key: 'mode', type: 'string', label: 'Mode', default: 'a' }],
    policies: [{ resource: name, operations: ['read'] }],
    routes: [{ method: 'GET', path: '/fine', handler: 'fine', policy: `${name}:read` }],
  },
  source: SOURCE,
});
const callOf =
  (h, name = 'guarded') =>
  (handler) =>
    h.kernel.loader.core.callHandler(name, handler, null);
const stateOf = (h, name = 'guarded') => h.kernel.loader.core.get(name)?.state;
const trip = async (h, handler, times = 5) => {
  for (let i = 0; i < times; i += 1) await codeOf(callOf(h)(handler));
  await until(() => stateOf(h) === 'deactivated');
};

test('tracer: five synchronous throws deactivate the plugin, the dispose is awaited, the audit rows exist, the route answers 503 and the kernel stays live and ready', async (t) => {
  const h = await bootMixed(t, { image: [guarded()], env: FAST });
  const admin = await adminSession(h);
  assert.equal((await h.call('GET', '/plugins/guarded/fine', { token: admin.token })).status, 200);
  await trip(h, 'go');
  const core = h.kernel.loader.core;
  assert.deepEqual([core.get('guarded').state, core.get('guarded').reason], ['deactivated', 'breaker']);
  assert.ok(globalThis.__order.includes('down'));
  assert.equal(await codeOf(callOf(h)('fine')), 'unavailable');
  assert.equal((await h.call('GET', '/plugins/guarded/fine', { token: admin.token })).status, 503);
  assert.equal((await h.call('GET', '/health/live')).status, 200);
  assert.equal((await h.call('GET', '/health/ready')).status, 200);
  const breaker = h.kernel.loader.states().find((s) => s.name === 'guarded');
  assert.deepEqual([breaker.state, breaker.breaker.state, breaker.breaker.reason], ['deactivated', 'open', 'throw']);
  const rows = await h.kernel.audit.list({ limit: 200 });
  assert.equal(rows.filter((e) => e.action === 'plugin.breaker_open').length, 1);
  assert.ok(
    conformanceAuditView(rows).some(
      (e) => e.plugin === 'guarded' && e.action === 'plugin_deactivated' && e.outcome === 'deactivated',
    ),
  );
  assert.deepEqual(h.kernel.loader.states().find((s) => s.name === 'guarded').breaker.state, 'open');
});
