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

test('every action is pinned to a full commit hash and the only secret is the read token', () => {
  for (const text of [ci, nightly]) {
    const uses = [...text.matchAll(/uses:\s*(\S+)/g)].map((match) => match[1]);
    assert.ok(uses.length >= 2);
    for (const item of uses) assert.match(item, /@[0-9a-f]{40}$/, item);
    for (const match of text.matchAll(/secrets\.([A-Z_]+)/g)) assert.equal(match[1], 'CROSS_REPO_READ_TOKEN');
  }
});

test('the nightly job checks the node:sqlite surface on both lines on a schedule', () => {
  assert.ok(nightly.includes('schedule:') && nightly.includes('"26"') && nightly.includes('"24"'));
  assert.ok(nightly.includes('tools/check-sqlite-api.mjs'));
});
