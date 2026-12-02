// Fails when the runtime dependency tree holds anything the allow-list does not record. The whole lock file tree is
// checked, transitive packages included; development packages are ignored. Usage: node tools/check-deps.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brand } from '#contracts/brand';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REGISTRY = 'https://registry.npmjs.org/';

function packageName(key, entry) {
  const marker = 'node_modules/';
  const at = key.lastIndexOf(marker);
  return at >= 0 ? key.slice(at + marker.length) : (entry.name ?? null);
}

export function listRuntimePackages(lock) {
  const out = [];
  for (const [key, entry] of Object.entries(lock.packages ?? {})) {
    if (key === '' || entry.dev === true || entry.devOptional === true) continue;
    out.push({ key, name: packageName(key, entry), version: entry.version ?? null, entry });
  }
  return out;
}

export function checkDependencies({ lock, pkg, allowlist, scope = brand.packageScope }) {
  const problems = [];
  const internal = new Set((allowlist.internal ?? []).map((name) => `${scope}/${name}`));
  const allowed = new Map((allowlist.packages ?? []).map((rule) => [rule.name, rule]));
  const seen = new Set();
  for (const item of listRuntimePackages(lock)) {
    if (item.name === null) {
      problems.push(`${item.key}: the package name could not be read`);
      continue;
    }
    if (internal.has(item.name)) continue;
    const rule = allowed.get(item.name);
    if (!rule) {
      problems.push(
        `${item.name}${item.version ? `@${item.version}` : ''} (${item.key}) is not in the dependency allow-list`,
      );
      continue;
    }
    seen.add(item.name);
    if (item.version && rule.version !== item.version) {
      problems.push(`${item.name}: the lock file has ${item.version} but the allow-list records ${rule.version}`);
    }
    if (item.entry.hasInstallScript === true && !(allowlist.installScripts ?? []).includes(item.name)) {
      problems.push(`${item.name} runs an install script and is not allowed to`);
    }
    if (typeof item.entry.resolved === 'string' && !item.entry.resolved.startsWith(REGISTRY)) {
      problems.push(`${item.name}: resolved from ${item.entry.resolved}, not from the npm registry`);
    }
    if (item.key.includes('node_modules/') && !item.entry.integrity) {
      problems.push(`${item.name}: the lock file has no integrity hash`);
    }
  }
  for (const section of ['optionalDependencies', 'peerDependencies']) {
    if (Object.keys(pkg[section] ?? {}).length > 0)
      problems.push(`package.json has ${section}; the runtime allows none`);
  }
  for (const [name, spec] of Object.entries(pkg.dependencies ?? {})) {
    if (internal.has(name)) continue;
    const rule = allowed.get(name);
    if (rule?.direct !== true)
      problems.push(`${name} is a direct dependency that the allow-list does not record as direct`);
    else if (rule.declared !== spec)
      problems.push(`${name}: package.json declares ${spec} but the allow-list records ${rule.declared}`);
  }
  for (const rule of allowlist.packages ?? []) {
    if (rule.direct === true && !(rule.name in (pkg.dependencies ?? {}))) {
      problems.push(`${rule.name} is recorded as direct but package.json does not list it`);
    }
    if (!seen.has(rule.name)) problems.push(`allow-list entry ${rule.name} is not in the dependency tree; remove it`);
  }
  return problems;
}

function main() {
  const read = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
  const allowlist = read('dependency-allowlist.json');
  const problems = checkDependencies({ lock: read('package-lock.json'), pkg: read('package.json'), allowlist });
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) return 1;
  console.log(`dependency check passed: ${allowlist.packages.length} recorded packages`);
  return 0;
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) process.exitCode = main();
