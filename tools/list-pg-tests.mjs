#!/usr/bin/env node
/**
 * Lists test files for `npm run test:pg`.
 * Skips suites that already have dedicated CI jobs (soak, crash, two-tenant)
 * so the shared postgres service is not overloaded.
 */
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../test/', import.meta.url));
const skip = new Set([
  'outbox/soak.test.mjs',
  'cutover/crash.test.mjs',
  'tenancy/two-tenant.test.mjs',
]);

function walk(dir, base = '') {
  /** @type {string[]} */
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const rel = base ? `${base}/${name}` : name;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      out.push(...walk(full, rel));
      continue;
    }
    if (!name.endsWith('.test.mjs')) continue;
    if (skip.has(rel)) continue;
    out.push(join('test', rel));
  }
  return out;
}

process.stdout.write(walk(root).join(' '));
