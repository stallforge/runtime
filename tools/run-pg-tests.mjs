#!/usr/bin/env node
/**
 * Runs Postgres test groups: parallel (concurrency N) then serial (concurrency 1).
 * With --worker, runs the worker list (concurrency from PG_TEST_CONCURRENCY or 1).
 */
import { spawn, spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const worker = args.includes('--worker');

function listJson() {
  const result = spawnSync(process.execPath, ['tools/list-pg-tests.mjs', '--json'], {
    cwd: root,
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    process.stderr.write(result.stderr || result.stdout);
    process.exit(result.status ?? 1);
  }
  return JSON.parse(result.stdout);
}

function concurrency(defaultValue) {
  const fromEnv = Number(process.env.PG_TEST_CONCURRENCY);
  if (Number.isFinite(fromEnv) && fromEnv >= 1) return Math.floor(fromEnv);
  return defaultValue;
}

function runGroup(label, files, n) {
  if (files.length === 0) return Promise.resolve(0);
  console.error(`pg-tests ${label}: ${files.length} files concurrency=${n}`);
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--test', `--test-concurrency=${n}`, ...files], {
      cwd: root,
      env: { ...process.env, PG_REQUIRED: '1' },
      stdio: 'inherit',
    });
    child.on('exit', (code) => resolve(code ?? 1));
  });
}

async function sweepTemplates() {
  const url = process.env.PG_TEST_URL;
  if (!url) return;
  // Best-effort: drop process templates whose pid is not alive.
  const psql = spawnSync('psql', [url, '-Atc', `SELECT datname FROM pg_database WHERE datname LIKE 'rt_tpl_%'`], {
    encoding: 'utf8',
  });
  if (psql.status !== 0) return;
  const names = psql.stdout
    .trim()
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const name of names) {
    const match = /^rt_tpl_(\d+)_/.exec(name);
    if (!match) continue;
    const pid = Number(match[1]);
    try {
      process.kill(pid, 0);
      continue; // still alive
    } catch {
      // gone
    }
    spawnSync('psql', [url, '-c', `DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`], {
      encoding: 'utf8',
    });
  }
}

async function main() {
  const lists = listJson();
  let failed = false;
  if (worker) {
    const n = concurrency(1);
    const code = await runGroup('worker', lists.worker, n);
    if (code !== 0) {
      console.error('pg-tests: worker group failed');
      failed = true;
    }
  } else {
    const parallelN = concurrency(Math.min(4, os.availableParallelism?.() ?? os.cpus().length));
    const parallelCode = await runGroup('parallel', lists.parallel, parallelN);
    if (parallelCode !== 0) {
      console.error('pg-tests: parallel group failed');
      failed = true;
    }
    const serialCode = await runGroup('serial', lists.serial, 1);
    if (serialCode !== 0) {
      console.error('pg-tests: serial group failed');
      failed = true;
    }
  }
  await sweepTemplates().catch(() => {});
  process.exit(failed ? 1 : 0);
}

main();
