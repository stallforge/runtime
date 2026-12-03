// Builds a Docker build context that keeps the sibling layout of a development checkout (runtime next to the packages it links),
// so `npm ci` in the image uses the committed lock file unchanged. Excludes everything that is not source.
// Usage: node tools/image-context.mjs --out <folder> [--build <tag>]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SKIP = new Set(['node_modules', '.git', '.github', '.husky', '.cursor', '.local', '.image-context', '.env']);
const RUNTIME_ITEMS = ['package.json', 'package-lock.json', 'image-plugins.json', 'src', 'migrations', 'plugins'];
const copyTree = (from, to) =>
  fs.cpSync(from, to, { recursive: true, filter: (source) => !SKIP.has(path.basename(source)) });

export function linkedSiblings(root) {
  const found = new Map();
  const queue = [root];
  while (queue.length > 0) {
    const dir = queue.shift();
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    for (const spec of Object.values(pkg.dependencies ?? {})) {
      if (typeof spec !== 'string' || !spec.startsWith('file:../')) continue;
      const target = path.resolve(dir, spec.slice('file:'.length));
      if (!found.has(target)) {
        found.set(target, true);
        queue.push(target);
      }
    }
  }
  return [...found.keys()];
}

export function buildContext({ root, out }) {
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(path.join(out, 'runtime'), { recursive: true });
  for (const item of RUNTIME_ITEMS) {
    const from = path.join(root, item);
    if (fs.existsSync(from)) copyTree(from, path.join(out, 'runtime', item));
  }
  const siblings = linkedSiblings(root);
  for (const dir of siblings) copyTree(dir, path.join(out, path.basename(dir)));
  fs.copyFileSync(path.join(root, 'Dockerfile'), path.join(out, 'Dockerfile'));
  fs.writeFileSync(path.join(out, '.dockerignore'), '**/node_modules\n**/.git\n');
  return { siblings: siblings.map((dir) => path.basename(dir)) };
}

const flag = (argv, name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const out = path.resolve(flag(process.argv, '--out') ?? path.join(root, '.image-context'));
  const { siblings } = buildContext({ root, out });
  console.log(
    `context written to ${out} with the runtime and ${siblings.length ? siblings.join(', ') : 'no linked packages'}`,
  );
  const tag = flag(process.argv, '--build');
  if (tag !== undefined) process.exit(spawnSync('docker', ['build', '-t', tag, out], { stdio: 'inherit' }).status ?? 1);
}
