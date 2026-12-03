#!/usr/bin/env node
/**
 * Lists test files for `npm run test:pg`.
 *
 * Whitelist only suites that need a live PostgreSQL server. The previous
 * "run everything" approach overloaded one shared CI service (FORCE drops +
 * process pools → 57P01) after a long conformance pass. Suites already covered
 * by dedicated jobs (soak, crash, two-tenant) stay out. Worker suites run via
 * `test:pg:worker` so they get a short, isolated process on CI.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

/** Ordered: data-plane first, heavy conformance last. */
const FILES = [
  'test/data/pg-backend.test.mjs',
  'test/data/pg-tracer.test.mjs',
  'test/database/active.test.mjs',
  'test/database/contract.test.mjs',
  'test/database/migrate-pg.test.mjs',
  'test/database/provider-contract.test.mjs',
  'test/database/tracer.test.mjs',
  'test/tenancy/attacks.test.mjs',
  'test/tenancy/default-scope.test.mjs',
  'test/tenancy/rls.test.mjs',
  'test/tenancy/scoped-tx.test.mjs',
  'test/gate/gated-store.test.mjs',
  'test/idempotency/concurrency.test.mjs',
  'test/idempotency/inbound.test.mjs',
  'test/idempotency/reference-compare.test.mjs',
  'test/idempotency/semantics.test.mjs',
  'test/idempotency/tracer.test.mjs',
  'test/numbers/concurrency.test.mjs',
  'test/outbox/concurrency.test.mjs',
  'test/outbox/tracer.test.mjs',
  'test/providers/cache-shared.test.mjs',
  'test/providers/job-ticks.test.mjs',
  'test/providers/lock.test.mjs',
  'test/providers/queue.test.mjs',
  'test/setup/database-routes.test.mjs',
  'test/setup/database-tracer.test.mjs',
  'test/setup/stage-commerce.test.mjs',
  'test/loader/tables-postgres.test.mjs',
  'test/ops/doctor-postgres.test.mjs',
  'test/cutover/dry-run.test.mjs',
  'test/cutover/failures.test.mjs',
  'test/cutover/lag.test.mjs',
  'test/cutover/recovery.test.mjs',
  'test/cutover/refusals.test.mjs',
  'test/cutover/scoped.test.mjs',
  'test/cutover/tracer.test.mjs',
  'test/kernel/boot-postgres.test.mjs',
  'test/kernel/cutover-kernel.test.mjs',
  'test/conformance-pg.test.mjs',
];

const WORKER_FILES = [
  'test/ops/healthcheck-worker.test.mjs',
  'test/worker/consumers.test.mjs',
  'test/worker/follow.test.mjs',
  'test/worker/health.test.mjs',
  'test/worker/housekeeping.test.mjs',
  'test/worker/jobs.test.mjs',
  'test/worker/refusals.test.mjs',
  'test/worker/shutdown.test.mjs',
  'test/worker/tracer.test.mjs',
];

const mode = process.argv.includes('--worker') ? 'worker' : 'main';
const list = mode === 'worker' ? WORKER_FILES : FILES;
const missing = list.filter((file) => !existsSync(join(process.cwd(), file)));
if (missing.length > 0) {
  console.error(`list-pg-tests: missing ${missing.join(', ')}`);
  process.exit(1);
}
process.stdout.write(list.join(' '));
