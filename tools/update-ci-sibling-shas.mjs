#!/usr/bin/env node
/**
 * Writes or checks ci-sibling-shas.json from sibling working copies.
 * Usage:
 *   node tools/update-ci-sibling-shas.mjs          # write pins
 *   node tools/update-ci-sibling-shas.mjs --check  # warn on drift (exit 0)
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pinPath = path.join(root, 'ci-sibling-shas.json');
const NAMES = ['contracts', 'plugin-sdk', 'cli', 'database-postgres'];
const checkOnly = process.argv.includes('--check');

function git(cwd, args) {
  const result = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' });
  return result;
}

function siblingDir(name) {
  return path.resolve(root, '..', name);
}

function refuse(message) {
  console.error(message);
  process.exit(1);
}

function headSha(dir) {
  const result = git(dir, ['rev-parse', 'HEAD']);
  if (result.status !== 0) refuse(`cannot read HEAD in ${dir}: ${(result.stderr || '').trim()}`);
  const sha = result.stdout.trim();
  if (!/^[0-9a-f]{40}$/.test(sha)) refuse(`bad HEAD in ${dir}: ${sha}`);
  return sha;
}

function assertReady(name, dir) {
  if (!fs.existsSync(dir)) refuse(`sibling missing: ${dir}`);
  const branch = git(dir, ['branch', '--show-current']);
  if (branch.status !== 0 || branch.stdout.trim() !== 'active-dev') {
    refuse(`${name}: must be on active-dev (got ${branch.stdout.trim() || 'detached'})`);
  }
  // Tracked changes only — ignore untracked tooling files.
  const dirty = git(dir, ['status', '--porcelain', '--untracked-files=no']);
  if (dirty.status !== 0) refuse(`${name}: status failed`);
  if (dirty.stdout.trim()) refuse(`${name}: working copy has uncommitted changes`);
  const contains = git(dir, ['branch', '-r', '--contains', 'HEAD']);
  if (contains.status !== 0) refuse(`${name}: cannot check remote containment`);
  const remotes = contains.stdout
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (!remotes.some((line) => line === 'origin/active-dev' || line.endsWith('/active-dev'))) {
    refuse(`${name}: HEAD is not on origin/active-dev (push the sibling first)`);
  }
}

function readPins() {
  if (!fs.existsSync(pinPath)) refuse(`missing ${pinPath}`);
  const raw = JSON.parse(fs.readFileSync(pinPath, 'utf8'));
  for (const name of NAMES) {
    const sha = raw[name];
    if (typeof sha !== 'string' || !/^[0-9a-f]{40}$/.test(sha)) {
      refuse(`pin for ${name} must be a 40-character hex sha`);
    }
  }
  return raw;
}

function main() {
  if (checkOnly) {
    const pins = readPins();
    let drifted = 0;
    for (const name of NAMES) {
      const dir = siblingDir(name);
      if (!fs.existsSync(dir)) {
        console.warn(`siblings:check: ${name} not checked out at ${dir}`);
        continue;
      }
      const sha = headSha(dir);
      if (sha !== pins[name]) {
        drifted += 1;
        console.warn(`siblings:check: ${name} local ${sha} != pin ${pins[name]}`);
      }
    }
    if (drifted === 0) console.log('siblings:check: pins match local HEADs');
    else console.warn(`siblings:check: ${drifted} sibling(s) differ from pins`);
    process.exit(0);
  }

  const pins = {};
  for (const name of NAMES) {
    const dir = siblingDir(name);
    assertReady(name, dir);
    pins[name] = headSha(dir);
  }
  fs.writeFileSync(pinPath, `${JSON.stringify(pins, null, 2)}\n`);
  console.log(`wrote ${pinPath}`);
  for (const name of NAMES) console.log(`  ${name} ${pins[name]}`);
}

main();
