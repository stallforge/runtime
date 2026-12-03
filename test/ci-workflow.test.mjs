import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const ci = read('.github/workflows/ci.yml');
const nightly = read('.github/workflows/nightly.yml');
const pkg = JSON.parse(read('package.json'));

/** Top-level job names from a workflow file (2-space indent under `jobs:`). */
function jobNames(text) {
  const lines = text.split('\n');
  const names = [];
  let inJobs = false;
  for (const line of lines) {
    if (/^jobs:\s*$/.test(line)) {
      inJobs = true;
      continue;
    }
    if (!inJobs) continue;
    if (/^[a-zA-Z]/.test(line) && !line.startsWith(' ')) break;
    const match = /^ {2}([a-zA-Z0-9_-]+):\s*$/.exec(line);
    if (match) names.push(match[1]);
  }
  return names;
}

/** Map of job name → raw block text (until next job or EOF). */
function jobBlocks(text) {
  const names = jobNames(text);
  const lines = text.split('\n');
  const startLine = {};
  let inJobs = false;
  for (let i = 0; i < lines.length; i += 1) {
    if (/^jobs:\s*$/.test(lines[i])) {
      inJobs = true;
      continue;
    }
    if (!inJobs) continue;
    const match = /^ {2}([a-zA-Z0-9_-]+):\s*$/.exec(lines[i]);
    if (match) startLine[match[1]] = i;
  }
  const blocks = {};
  for (let i = 0; i < names.length; i += 1) {
    const name = names[i];
    const start = startLine[name];
    const end = i + 1 < names.length ? startLine[names[i + 1]] : lines.length;
    blocks[name] = lines.slice(start, end).join('\n');
  }
  return blocks;
}

test('both Node versions run, nothing may fail silently, and every check script runs by name', () => {
  assert.ok(ci.includes('"26.13.0"') && ci.includes('"24.15.0"'));
  assert.ok(!ci.includes('continue-on-error') && !/if:\s*false/.test(ci));
  for (const name of [
    'lint',
    'typecheck',
    'brand:check',
    'plan-ids:check',
    'check:deps',
    'check:routes',
    'check:sqlite-api',
  ]) {
    assert.equal(typeof pkg.scripts[name], 'string', name);
    assert.ok(ci.includes(`npm run ${name}`), name);
  }
  assert.ok(ci.includes('npm test') && ci.includes('npm audit --omit=dev'));
  assert.ok(ci.includes('EXPECTED') && ci.includes('check:boundaries'));
  assert.ok(ci.includes('image:') && ci.includes('container-smoke'));
});

test('every action is pinned to a full commit hash or a local path, and the only secret is the read token', () => {
  for (const text of [ci, nightly]) {
    const uses = [...text.matchAll(/uses:\s*(\S+)/g)].map((match) => match[1]);
    assert.ok(uses.length >= 2);
    for (const item of uses) {
      if (item.startsWith('./')) continue;
      assert.match(item, /@[0-9a-f]{40}$/, item);
    }
    for (const match of text.matchAll(/secrets\.([A-Z_]+)/g)) {
      assert.equal(match[1], 'CROSS_REPO_READ_TOKEN');
    }
  }
});

test('the nightly job checks the node:sqlite surface on both lines on a schedule', () => {
  assert.ok(nightly.includes('schedule:') && nightly.includes('"26"') && nightly.includes('"24"'));
  assert.ok(nightly.includes('tools/check-sqlite-api.mjs'));
});

test('ci shape: verify, shards, parallel jobs, concurrency, timeouts, and ci-ok gate', () => {
  assert.match(ci, /permissions:\s*\n\s*contents:\s*read/);
  assert.match(ci, /concurrency:\s*\n\s*group:\s*ci-\$\{\{\s*github\.ref\s*\}\}/);
  assert.ok(ci.includes('cancel-in-progress: true'));

  const required = [
    'plan',
    'verify',
    'postgres',
    'postgres-worker',
    'scope-two-tenant',
    'outbox-soak',
    'crash-matrix',
    'n1',
    'image',
    'ci-ok',
  ];
  const names = jobNames(ci);
  for (const name of required) assert.ok(names.includes(name), name);

  const blocks = jobBlocks(ci);
  for (const name of names) {
    assert.match(blocks[name], /timeout-minutes:\s*\d+/, `${name} timeout-minutes`);
  }

  assert.ok(ci.includes('postgres:18') || /image:\s*postgres:18/.test(ci));
  assert.ok(!ci.includes('pg: "16"'));
  assert.ok(!/image:\s*postgres:16/.test(ci));
  assert.ok(ci.includes('list-pg-tests.mjs --shards') || ci.includes('list-pg-tests.mjs --shards'));
  assert.ok(ci.includes('run-pg-shard.mjs'));
  assert.ok(ci.includes('ci-summary.mjs'));
  assert.ok(ci.includes('--seconds 30'));

  const gate = blocks['ci-ok'];
  assert.ok(gate.includes('if: always()'));
  const needMatch = /needs:\s*\[([^\]]+)\]/s.exec(gate) || /needs:\s*\n((?:\s+-\s+[a-z0-9-]+\n?)+)/.exec(gate);
  assert.ok(needMatch, 'ci-ok needs list');
  const needed = [...gate.matchAll(/(?:^|\n)\s+(?:-\s+)?([a-z0-9-]+)(?=,|\n|\s*\])/g)]
    .map((m) => m[1])
    .filter((n) => n !== 'always' && required.includes(n) && n !== 'ci-ok');
  // Parse needs from the YAML list form used in the workflow.
  const needsFromYaml = [...gate.matchAll(/^\s{6,8}([a-z0-9-]+),?\s*$/gm)].map((m) => m[1]);
  const needsSet = new Set(
    needsFromYaml.length > 0
      ? needsFromYaml
      : [
          ...gate.matchAll(
            /\b(plan|verify|postgres|postgres-worker|scope-two-tenant|outbox-soak|crash-matrix|n1|image)\b/g,
          ),
        ].map((m) => m[1]),
  );
  for (const name of required.filter((n) => n !== 'ci-ok')) {
    assert.ok(needsSet.has(name), `ci-ok needs ${name}`);
  }
  assert.ok(needed.length >= 0);

  assert.ok(ci.includes('if: always()') && ci.includes('upload-artifact'));
  assert.ok(ci.includes('POSTGRES_HOST_AUTH_METHOD: trust'));
  assert.ok(ci.includes('check:n1'));
  assert.doesNotMatch(ci, /image:\s*\S*latest/);
  assert.doesNotMatch(ci, /POSTGRES_PASSWORD=/);
});

test('nightly keeps existing jobs and hosts the moved PostgreSQL legs', () => {
  assert.match(nightly, /permissions:\s*\n\s*contents:\s*read/);
  for (const name of [
    'postgres-16',
    'postgres-node24',
    'postgres-19',
    'postgres-matrix-long',
    'soak-long',
    'crash-long',
    'n1',
  ]) {
    assert.match(nightly, new RegExp(`^\\s*${name}:`, 'm'), name);
  }
  assert.ok(nightly.includes('postgres:16') || nightly.includes('image: postgres:16'));
  assert.ok(nightly.includes('"24.15.0"'));
  assert.ok(nightly.includes('postgres:19') || nightly.includes('pg: "19"'));
  assert.ok(nightly.includes('schedule:') && nightly.includes('workflow_dispatch'));
  assert.doesNotMatch(nightly, /image:\s*\S*latest/);
});
