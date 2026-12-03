import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sibling = path.resolve(root, '..', 'contracts');
const read = (rel, base = root) => fs.readFileSync(path.join(base, rel), 'utf8');
const pkg = JSON.parse(read('package.json'));
const noSibling = fs.existsSync(sibling) ? false : 'not run: the contracts folder is not next to this one';
const COPIED = [
  '.cursor/rules/common-branches-and-releases.mdc',
  '.cursor/rules/common-git-commits.mdc',
  '.cursor/rules/common-testing.mdc',
  '.cursor/rules/common-working-agreement.mdc',
  '.cursor/rules/project-commerce-os-context.mdc',
  '.husky/commit-msg',
  'commitlint.config.cjs',
  'DCO',
  'biome.json',
];

test('shared rules, hook and tool config are byte-for-byte copies and the dev tool pins equal those of contracts', {
  skip: noSibling,
}, () => {
  for (const file of COPIED) assert.equal(read(file), read(file, sibling), file);
  const other = JSON.parse(read('package.json', sibling));
  for (const name of Object.keys(pkg.devDependencies))
    assert.equal(pkg.devDependencies[name], other.devDependencies[name], name);
});

test('the package is private, an ES module at 0.2.0 for Node 24.15 or later, with exact pins except the links and one recorded range', () => {
  assert.deepEqual([pkg.private, pkg.type, pkg.version, pkg.engines.node], [true, 'module', '0.2.0', '>=24.15.0']);
  for (const [name, spec] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies })) {
    if (spec.startsWith('file:../')) continue;
    assert.match(spec, name === '@opentelemetry/api' ? /^\^1\.10\.\d+$/ : /^\d+\.\d+\.\d+$/, name);
  }
});

test('aliases, scripts, ignore lines, hook and readme are in place', {
  skip: process.platform === 'win32' ? 'not run: windows' : false,
}, () => {
  for (const key of ['#contracts/*', '#sdk', '#sdk/*']) assert.equal(typeof pkg.imports[key], 'string', key);
  for (const name of [
    'test',
    'lint',
    'format',
    'typecheck',
    'brand:check',
    'plan-ids:check',
    'check:deps',
    'check:routes',
    'check:sqlite-api',
  ]) {
    assert.equal(typeof pkg.scripts[name], 'string', name);
  }
  const lines = read('.gitignore').split('\n');
  for (const line of ['/data/', '*.db', 'master.key', '.local/']) assert.ok(lines.includes(line), line);
  assert.ok((fs.statSync(path.join(root, '.husky/commit-msg')).mode & 0o111) !== 0);
  assert.match(read('README.md'), /## Checks/);
});
