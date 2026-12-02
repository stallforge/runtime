// A real kernel over real HTTP with plugins placed in the image folder (official trust, so they are approved implicitly).

import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createKernelLoader } from '../../src/kernel/loader-adapter.mjs';
import { boot, tempDir, variable } from '../kernel/helpers.mjs';
import { writePlugin } from '../loader/helpers.mjs';

export const PROBE_CAPABILITIES = [
  'data:own',
  'settings:read',
  'crypto:use',
  'audit:write',
  'events:emit',
  'events:subscribe',
  'jobs:register',
  'network:fetch',
  'i18n:read',
];
export const probeManifest = (extra = {}) => ({
  type: 'example',
  capabilities: PROBE_CAPABILITIES,
  features: ['probe.demo'],
  network: { domains: ['127.0.0.1'] },
  settings: [
    { key: 'api_secret', type: 'secret', label: 'API secret' },
    { key: 'mode', type: 'enum', label: 'Mode', values: ['test', 'live'], default: 'test' },
  ],
  tables: [
    {
      name: 'payments',
      columns: [
        { name: 'order_id', type: 'text' },
        { name: 'event_id', type: 'text', nullable: true },
        { name: 'status', type: 'text' },
        { name: 'amount', type: 'money' },
      ],
      unique: [['event_id']],
      indexes: [{ columns: ['order_id'] }],
    },
  ],
  events: { emits: ['payment.status_changed', 'ping'], subscribes: ['ping'] },
  webhooks: [
    { name: 'inbound', handler: 'receive' },
    { name: 'broken', handler: 'brokenHook' },
  ],
  jobs: [{ id: 'tick', handler: 'tick', every_ms: 60000 }],
  policies: [{ resource: 'probe', operations: ['write'] }],
  routes: [{ method: 'POST', path: '/echo', handler: 'echo', policy: 'probe:write' }],
  ...extra,
});

export const PROBE_SOURCE = `
export const handlers = {
  insert: async (input, ctx) => ctx.sdk.data.insert(input),
  get: async (input, ctx) => ctx.sdk.data.get(input),
  list: async (input, ctx) => ctx.sdk.data.list(input),
  batch: async (input, ctx) => ctx.sdk.data.batch(input),
  setting: async (input, ctx) => ctx.sdk.settings.get(input.key),
  sign: async (input, ctx) => ctx.sdk.crypto.hmac(input),
  record: async (input, ctx) => ctx.sdk.audit.record(input),
  emit: async (input, ctx) => ctx.sdk.events.emit(input.name, input.payload),
  call: async (input, ctx) => ctx.sdk.network.fetch(input.url, input.init),
  say: async (input, ctx) => ctx.sdk.i18n.translate(input.key, input.options),
  echo: async (request) => ({ status: 200, body: { got: request.body } }),
  receive: async (input) => ({ status: 200, body_text: JSON.stringify({ headers: input.headers, text: input.body_text, b64: input.body_base64 }) }),
  brokenHook: async () => ({ status: 'x' }),
  tick: async () => ({ ticked: true }),
  onPing: async (payload, ctx) => {
    (globalThis.__pings ??= []).push(payload);
    if (payload && payload.again) await ctx.sdk.events.emit('ping', { again: true });
    return null;
  },
};
export default {
  async activate(ctx) { await ctx.sdk.events.on('ping', 'onPing'); },
  async dispose() {},
};
`;

/** Writes the plugins into an image folder and the plugin list into a fresh data folder, then boots a kernel on a free port. */
export async function bootWorld(
  t,
  plugins,
  { env = {}, network = { allowLoopback: true }, adapter = {}, dir = tempDir(t), imageDir = tempDir(t), ...rest } = {},
) {
  for (const key of ['__pings', '__envelopes', '__order', '__sink']) delete globalThis[key];
  fs.mkdirSync(path.join(dir, 'plugins'), { recursive: true });
  const list = plugins.map((plugin) => {
    writePlugin(imageDir, plugin.name, { manifest: plugin.manifest, source: plugin.source });
    return {
      name: plugin.name,
      dir: path.join(imageDir, plugin.name),
      enabled: true,
      trust: plugin.trust ?? 'official',
    };
  });
  fs.writeFileSync(path.join(dir, 'plugins.json'), JSON.stringify(list));
  // The data folder already holds the plugin list, so first-install key generation does not run; tests supply a master key.
  const masterKey = `ktest:${randomBytes(32).toString('base64')}`;
  return boot(t, {
    dir,
    env: { ...variable('MASTER_KEY', masterKey), ...env },
    imageDir,
    createLoader: (context) => createKernelLoader(context, { network, ...adapter }),
    ...rest,
  });
}
