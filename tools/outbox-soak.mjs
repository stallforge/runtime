#!/usr/bin/env node
// Short soak for the domain event outbox. Prints JSON and exits 1 on skips or order violations.
import { pathToFileURL } from 'node:url';
import { analyze } from './lib/outbox-analyze.mjs';

export { analyze };

async function main() {
  const args = process.argv.slice(2);
  const seconds = Number(args.includes('--seconds') ? args[args.indexOf('--seconds') + 1] : 5);
  const writers = Number(args.includes('--writers') ? args[args.indexOf('--writers') + 1] : 4);
  const scopes = Number(args.includes('--scopes') ? args[args.indexOf('--scopes') + 1] : 2);
  if (!process.env.PG_PLUGIN_BUNDLE || !process.env.PG_TEST_URL) {
    console.error('PG_PLUGIN_BUNDLE and PG_TEST_URL are required');
    process.exit(2);
  }
  const { runSoak } = await import('./lib/outbox-soak-run.mjs');
  const result = await runSoak({ seconds, writers, scopes });
  console.log(JSON.stringify(result));
  process.exit(result.skipped > 0 || result.order_violations > 0 ? 1 : 0);
}

const entry = process.argv[1] && pathToFileURL(process.argv[1]).href;
if (import.meta.url === entry) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
