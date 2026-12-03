# PostgreSQL test speed

Baseline and later measurements for `npm run test:pg` and `npm run test:pg:worker`.
Settings that turn off durability on the test server are test-only and must never apply to production compose services.

## Machine (baseline)

- Date: 2026-12-03
- Node: v26.13.0
- CPUs / memory: 12 / 14 Gi
- PostgreSQL: 18.7 (Debian 18.7-1.pgdg13+5)
- Concurrency: 1 (one file at a time)
- Method: `node tools/pg-timing.mjs --skip test/conformance-pg.test.mjs` then `--worker`, with pin-sensitive files remeasured after the image pin matched the built `database-postgres` bundle

## Before

Recorded prior full suite (owner-approved, not re-run here): `npm run test:pg` wall **1 927 805 ms** (~32.1 minutes), **167** tests, exit 0. Of that, `test/conformance-pg.test.mjs` was about **1 658 851 ms** (~27.6 minutes). That file is listed below as recorded only; the next speed work owns its measurement and change. Every other file was measured with the timing tool.

| file | ms | tests | databases created |
|------|----|-------|-------------------|
| test/conformance-pg.test.mjs (recorded) | 1658851 | (in prior suite total) | (not counted here) |
| test/cutover/lag.test.mjs | 224945 | 1 | 1 |
| test/worker/tracer.test.mjs | 136810 | 1 | 1 |
| test/worker/follow.test.mjs | 59487 | 1 | 1 |
| test/worker/jobs.test.mjs | 52451 | 1 | 1 |
| test/database/migrate-pg.test.mjs | 36895 | 11 | 13 |
| test/worker/consumers.test.mjs | 36732 | 1 | 1 |
| test/worker/health.test.mjs | 36407 | 1 | 1 |
| test/worker/shutdown.test.mjs | 36260 | 1 | 1 |
| test/ops/healthcheck-worker.test.mjs | 36232 | 2 | 1 |
| test/ops/doctor-postgres.test.mjs | 36163 | 2 | 1 |
| test/worker/housekeeping.test.mjs | 36103 | 1 | 1 |
| test/kernel/boot-postgres.test.mjs | 35938 | 1 | 1 |
| test/cutover/failures.test.mjs | 14042 | 9 | 7 |
| test/cutover/tracer.test.mjs | 11835 | 2 | 9 |
| test/data/pg-backend.test.mjs | 11480 | 29 | 28 |
| test/setup/database-tracer.test.mjs | 8622 | 1 | 1 |
| test/kernel/cutover-kernel.test.mjs | 8522 | 3 | 2 |
| test/outbox/concurrency.test.mjs | 5906 | 3 | 4 |
| test/cutover/refusals.test.mjs | 4184 | 4 | 4 |
| test/outbox/tracer.test.mjs | 3660 | 5 | 8 |
| test/cutover/recovery.test.mjs | 3558 | 5 | 4 |
| test/cutover/dry-run.test.mjs | 2353 | 1 | 1 |
| test/cutover/scoped.test.mjs | 2316 | 1 | 1 |
| test/database/contract.test.mjs | 2146 | 18 | 9 |
| test/providers/queue.test.mjs | 1935 | 3 | 1 |
| test/idempotency/tracer.test.mjs | 1913 | 2 | 4 |
| test/database/provider-contract.test.mjs | 1881 | 4 | 2 |
| test/numbers/concurrency.test.mjs | 1775 | 2 | 2 |
| test/worker/refusals.test.mjs | 1558 | 3 | 0 |
| test/tenancy/attacks.test.mjs | 1545 | 1 | 1 |
| test/tenancy/rls.test.mjs | 1309 | 1 | 1 |
| test/database/tracer.test.mjs | 1282 | 4 | 2 |
| test/setup/database-routes.test.mjs | 1233 | 3 | 0 |
| test/setup/stage-commerce.test.mjs | 1160 | 2 | 1 |
| test/loader/tables-postgres.test.mjs | 1127 | 1 | 1 |
| test/gate/gated-store.test.mjs | 1058 | 2 | 1 |
| test/providers/lock.test.mjs | 996 | 4 | 1 |
| test/idempotency/inbound.test.mjs | 984 | 2 | 1 |
| test/idempotency/semantics.test.mjs | 961 | 5 | 1 |
| test/idempotency/reference-compare.test.mjs | 951 | 2 | 1 |
| test/data/pg-tracer.test.mjs | 912 | 3 | 2 |
| test/providers/job-ticks.test.mjs | 899 | 2 | 1 |
| test/tenancy/default-scope.test.mjs | 879 | 3 | 1 |
| test/idempotency/concurrency.test.mjs | 876 | 1 | 1 |
| test/providers/cache-shared.test.mjs | 875 | 2 | 1 |
| test/tenancy/scoped-tx.test.mjs | 812 | 2 | 1 |
| test/database/active.test.mjs | 157 | 7 | 0 |

Measured files (47, excluding recorded conformance): sum of per-file walls **870 125 ms**, **166** tests, **129** databases created, **0** clones. Budgets in `test/pg-budgets.json` are `ceil(ms * 1.5 / 1000) * 1000` per measured file, plus the recorded conformance entry.

## Groups

| file | markers found | group | reason |
|------|---------------|-------|--------|
| test/database/provider-contract.test.mjs | deletes/sets `PG_PLUGIN_BUNDLE`, `PG_TEST_URL`, `PG_REQUIRED` | serial | shared process env mutation |
| test/conformance-pg.test.mjs | deletes/sets PG_* env; ~27.6 min recorded; many connections | serial | env mutation and dominates wall time |
| all other main list files (37) | scratch DBs with random/pid suffix; advisory locks DB-scoped | parallel | no cluster-wide or shared-env markers |
| worker list (9) | real processes and freePort() | worker | run via `test:pg:worker`, concurrency 1 by default |

## Test-only Postgres settings

Used by the `postgres-test` compose profile (`docker compose --profile postgres-test up`) and by the CI Postgres / Postgres-worker jobs. **Never for production.**

| setting | value | why safe for tests |
|---------|-------|--------------------|
| fsync | off | scratch databases are thrown away; a crash only loses test data |
| synchronous_commit | off | same |
| full_page_writes | off | same |
| max_connections | 300 | parallel files need headroom |
| shared_buffers | 256MB | keeps the small test working set in memory |
| data directory | tmpfs / in-memory | test service only; production `postgres` volume untouched |

## After

Filled when the speed work finishes.

## Acceptance

`npm run test:pg` wall time at most 10 minutes (goal 5), every file under its budget in `test/pg-budgets.json`, and the total test count equal to or higher than the Before total.
