import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createKernelLoader } from '../../src/kernel/loader-adapter.mjs';
import { boot } from '../kernel/helpers.mjs';
import { adminSession, bootWithDatabase, freshTarget, skipPg, variable } from '../setup/helpers.mjs';

export { skipPg, variable };

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MAIN = path.join(root, 'src/main.mjs');

export async function makeCommerceInstance(t) {
  const h = await bootWithDatabase(t, { dbEnabled: false });
  const admin = await adminSession(h);
  assertOk(await h.call('POST', '/api/plugins/database-postgres/activate', { token: admin.token }));
  const target = await freshTarget(t);
  const body = {
    owner_url: target.connection.owner_url,
    runtime_url: target.connection.runtime_url,
    tls_mode: 'plain-local',
  };
  assertOk(await h.call('POST', '/api/setup/database/migrate', { token: admin.token, body }), 202);
  let final = null;
  for (let i = 0; i < 400; i += 1) {
    final = await (await h.call('GET', '/api/setup/database/status', { token: admin.token })).json();
    if (final.state === 'done' || final.state === 'failed') break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  if (final?.state !== 'done') throw new Error(`cutover failed: ${JSON.stringify(final)}`);
  await h.stop();
  return {
    dataDir: h.dir,
    imageDir: h.imageDir,
    masterKey: h.masterKey,
    env: {
      ...variable('MASTER_KEY', h.masterKey),
      ...variable('DATA_DIR', h.dir),
      ...variable('JOBS', 'worker'),
      ...variable('CACHE_POLL_MS', '1000'),
      ...variable('WORKER_HEALTH_PORT', '0'),
      ...variable('HOST', '127.0.0.1'),
      ...variable('PORT', '0'),
      ...variable('GATE_DRAIN_MS', '5000'),
      PG_PLUGIN_BUNDLE: process.env.PG_PLUGIN_BUNDLE ?? '',
    },
    stop: async () => undefined,
  };
}

function assertOk(response, status = 200) {
  if (response.status !== status) throw new Error(`expected ${status}, got ${response.status}`);
}

export function spawnRuntime(t, command, env) {
  const child = spawn(process.execPath, [MAIN, command], {
    cwd: root,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const lines = [];
  const push = (buf, stream) => {
    for (const line of String(buf).split(/\r?\n/)) {
      if (!line) continue;
      try {
        lines.push({ stream, ...JSON.parse(line) });
      } catch {
        lines.push({ stream, text: line });
      }
    }
  };
  child.stdout.on('data', (buf) => push(buf, 'stdout'));
  child.stderr.on('data', (buf) => push(buf, 'stderr'));
  t.after(() => {
    if (!child.killed) child.kill('SIGTERM');
  });
  return {
    child,
    lines,
    waitExit: () =>
      new Promise((resolve) => {
        child.once('exit', (code, signal) => resolve({ code, signal }));
      }),
  };
}

export async function waitFor(fn, ms = 10_000) {
  const started = Date.now();
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() - started > ms) throw new Error('waitFor timed out');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

export async function bootApi(t, { dataDir, imageDir, masterKey, jobs = 'worker' }) {
  return boot(t, {
    dir: dataDir,
    env: {
      ...variable('MASTER_KEY', masterKey),
      ...variable('JOBS', jobs),
      ...variable('CACHE_POLL_MS', '1000'),
      ...variable('GATE_DRAIN_MS', '5000'),
    },
    imageDir,
    createLoader: (context) =>
      createKernelLoader(context, {
        network: { allowLoopback: true },
        backend: context.backend,
        hostOptions: context.hostOptions,
        scope: context.scope,
      }),
  });
}
