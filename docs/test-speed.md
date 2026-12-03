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

| file                                        | ms      | tests                  | databases created  |
| ------------------------------------------- | ------- | ---------------------- | ------------------ |
| test/conformance-pg.test.mjs (recorded)     | 1658851 | (in prior suite total) | (not counted here) |
| test/cutover/lag.test.mjs                   | 224945  | 1                      | 1                  |
| test/worker/tracer.test.mjs                 | 136810  | 1                      | 1                  |
| test/worker/follow.test.mjs                 | 59487   | 1                      | 1                  |
| test/worker/jobs.test.mjs                   | 52451   | 1                      | 1                  |
| test/database/migrate-pg.test.mjs           | 36895   | 11                     | 13                 |
| test/worker/consumers.test.mjs              | 36732   | 1                      | 1                  |
| test/worker/health.test.mjs                 | 36407   | 1                      | 1                  |
| test/worker/shutdown.test.mjs               | 36260   | 1                      | 1                  |
| test/ops/healthcheck-worker.test.mjs        | 36232   | 2                      | 1                  |
| test/ops/doctor-postgres.test.mjs           | 36163   | 2                      | 1                  |
| test/worker/housekeeping.test.mjs           | 36103   | 1                      | 1                  |
| test/kernel/boot-postgres.test.mjs          | 35938   | 1                      | 1                  |
| test/cutover/failures.test.mjs              | 14042   | 9                      | 7                  |
| test/cutover/tracer.test.mjs                | 11835   | 2                      | 9                  |
| test/data/pg-backend.test.mjs               | 11480   | 29                     | 28                 |
| test/setup/database-tracer.test.mjs         | 8622    | 1                      | 1                  |
| test/kernel/cutover-kernel.test.mjs         | 8522    | 3                      | 2                  |
| test/outbox/concurrency.test.mjs            | 5906    | 3                      | 4                  |
| test/cutover/refusals.test.mjs              | 4184    | 4                      | 4                  |
| test/outbox/tracer.test.mjs                 | 3660    | 5                      | 8                  |
| test/cutover/recovery.test.mjs              | 3558    | 5                      | 4                  |
| test/cutover/dry-run.test.mjs               | 2353    | 1                      | 1                  |
| test/cutover/scoped.test.mjs                | 2316    | 1                      | 1                  |
| test/database/contract.test.mjs             | 2146    | 18                     | 9                  |
| test/providers/queue.test.mjs               | 1935    | 3                      | 1                  |
| test/idempotency/tracer.test.mjs            | 1913    | 2                      | 4                  |
| test/database/provider-contract.test.mjs    | 1881    | 4                      | 2                  |
| test/numbers/concurrency.test.mjs           | 1775    | 2                      | 2                  |
| test/worker/refusals.test.mjs               | 1558    | 3                      | 0                  |
| test/tenancy/attacks.test.mjs               | 1545    | 1                      | 1                  |
| test/tenancy/rls.test.mjs                   | 1309    | 1                      | 1                  |
| test/database/tracer.test.mjs               | 1282    | 4                      | 2                  |
| test/setup/database-routes.test.mjs         | 1233    | 3                      | 0                  |
| test/setup/stage-commerce.test.mjs          | 1160    | 2                      | 1                  |
| test/loader/tables-postgres.test.mjs        | 1127    | 1                      | 1                  |
| test/gate/gated-store.test.mjs              | 1058    | 2                      | 1                  |
| test/providers/lock.test.mjs                | 996     | 4                      | 1                  |
| test/idempotency/inbound.test.mjs           | 984     | 2                      | 1                  |
| test/idempotency/semantics.test.mjs         | 961     | 5                      | 1                  |
| test/idempotency/reference-compare.test.mjs | 951     | 2                      | 1                  |
| test/data/pg-tracer.test.mjs                | 912     | 3                      | 2                  |
| test/providers/job-ticks.test.mjs           | 899     | 2                      | 1                  |
| test/tenancy/default-scope.test.mjs         | 879     | 3                      | 1                  |
| test/idempotency/concurrency.test.mjs       | 876     | 1                      | 1                  |
| test/providers/cache-shared.test.mjs        | 875     | 2                      | 1                  |
| test/tenancy/scoped-tx.test.mjs             | 812     | 2                      | 1                  |
| test/database/active.test.mjs               | 157     | 7                      | 0                  |

Measured files (47, excluding recorded conformance): sum of per-file walls **870 125 ms**, **166** tests, **129** databases created, **0** clones. Budgets in `test/pg-budgets.json` are `ceil(ms * 1.5 / 1000) * 1000` per measured file, plus the recorded conformance entry.

## Groups

| file                                     | markers found                                                 | group    | reason                                             |
| ---------------------------------------- | ------------------------------------------------------------- | -------- | -------------------------------------------------- |
| test/database/provider-contract.test.mjs | deletes/sets `PG_PLUGIN_BUNDLE`, `PG_TEST_URL`, `PG_REQUIRED` | serial   | shared process env mutation                        |
| test/conformance-pg.test.mjs             | deletes/sets PG_* env; ~27.6 min recorded; many connections   | serial   | env mutation and dominates wall time               |
| all other main list files (37)           | scratch DBs with random/pid suffix; advisory locks DB-scoped  | parallel | no cluster-wide or shared-env markers              |
| worker list (9)                          | real processes and freePort()                                 | worker   | run via `test:pg:worker`, concurrency 1 by default |

## Test-only Postgres settings

Used by the `postgres-test` compose profile (`docker compose --profile postgres-test up`) and by the CI Postgres / Postgres-worker jobs. **Never for production.**

| setting            | value             | why safe for tests                                              |
| ------------------ | ----------------- | --------------------------------------------------------------- |
| fsync              | off               | scratch databases are thrown away; a crash only loses test data |
| synchronous_commit | off               | same                                                            |
| full_page_writes   | off               | same                                                            |
| max_connections    | 300               | parallel files need headroom                                    |
| shared_buffers     | 256MB             | keeps the small test working set in memory                      |
| data directory     | tmpfs / in-memory | test service only; production `postgres` volume untouched       |

## After

Measured 2026-12-04 on the same machine. Main files timed with `--concurrency 4` (so some per-file walls rose under shared Postgres load); worker files concurrency 1. Conformance still skipped here (recorded Before row unchanged).

| file                                        | before ms | after ms | change | tests before | tests after | created before | created after |
| ------------------------------------------- | --------- | -------- | ------ | ------------ | ----------- | -------------- | ------------- |
| test/cutover/lag.test.mjs                   | 224945    | 210167   | -7%    | 1            | 1           | 1              | 1             |
| test/database/migrate-pg.test.mjs           | 36895     | 50680    | 37%    | 11           | 11          | 13             | 13            |
| test/worker/consumers.test.mjs              | 36732     | 35145    | -4%    | 1            | 1           | 1              | 1             |
| test/worker/follow.test.mjs                 | 59487     | 34819    | -41%   | 1            | 1           | 1              | 1             |
| test/data/pg-backend.test.mjs               | 11480     | 27536    | 140%   | 29           | 29          | 28             | 1             |
| test/worker/jobs.test.mjs                   | 52451     | 26924    | -49%   | 1            | 1           | 1              | 1             |
| test/cutover/failures.test.mjs              | 14042     | 23024    | 64%    | 9            | 9           | 7              | 7             |
| test/worker/shutdown.test.mjs               | 36260     | 18439    | -49%   | 1            | 1           | 1              | 1             |
| test/ops/doctor-postgres.test.mjs           | 36163     | 17712    | -51%   | 2            | 2           | 1              | 1             |
| test/worker/housekeeping.test.mjs           | 36103     | 17296    | -52%   | 1            | 1           | 1              | 1             |
| test/kernel/boot-postgres.test.mjs          | 35938     | 16717    | -53%   | 1            | 1           | 1              | 1             |
| test/worker/health.test.mjs                 | 36407     | 16354    | -55%   | 1            | 1           | 1              | 1             |
| test/ops/healthcheck-worker.test.mjs        | 36232     | 16006    | -56%   | 2            | 2           | 1              | 1             |
| test/worker/tracer.test.mjs                 | 136810    | 15876    | -88%   | 1            | 1           | 1              | 1             |
| test/cutover/tracer.test.mjs                | 11835     | 13906    | 17%    | 2            | 2           | 9              | 9             |
| test/cutover/refusals.test.mjs              | 4184      | 12435    | 197%   | 4            | 4           | 4              | 4             |
| test/setup/database-tracer.test.mjs         | 8622      | 10695    | 24%    | 1            | 1           | 1              | 1             |
| test/outbox/concurrency.test.mjs            | 5906      | 10145    | 72%    | 3            | 3           | 4              | 4             |
| test/kernel/cutover-kernel.test.mjs         | 8522      | 9733     | 14%    | 3            | 3           | 2              | 2             |
| test/cutover/recovery.test.mjs              | 3558      | 8819     | 148%   | 5            | 5           | 4              | 4             |
| test/database/contract.test.mjs             | 2146      | 7767     | 262%   | 18           | 18          | 9              | 9             |
| test/outbox/tracer.test.mjs                 | 3660      | 6965     | 90%    | 5            | 5           | 8              | 8             |
| test/idempotency/tracer.test.mjs            | 1913      | 4684     | 145%   | 2            | 2           | 4              | 4             |
| test/cutover/scoped.test.mjs                | 2316      | 4504     | 94%    | 1            | 1           | 1              | 1             |
| test/tenancy/attacks.test.mjs               | 1545      | 4173     | 170%   | 1            | 1           | 1              | 1             |
| test/cutover/dry-run.test.mjs               | 2353      | 3082     | 31%    | 1            | 1           | 1              | 1             |
| test/numbers/concurrency.test.mjs           | 1775      | 2669     | 50%    | 2            | 2           | 2              | 2             |
| test/data/pg-tracer.test.mjs                | 912       | 2462     | 170%   | 3            | 3           | 2              | 2             |
| test/database/tracer.test.mjs               | 1282      | 2386     | 86%    | 4            | 4           | 2              | 2             |
| test/database/provider-contract.test.mjs    | 1881      | 2341     | 24%    | 4            | 4           | 2              | 2             |
| test/providers/queue.test.mjs               | 1935      | 2195     | 13%    | 3            | 3           | 1              | 1             |
| test/idempotency/semantics.test.mjs         | 961       | 2090     | 117%   | 5            | 5           | 1              | 1             |
| test/tenancy/rls.test.mjs                   | 1309      | 2024     | 55%    | 1            | 1           | 1              | 1             |
| test/setup/database-routes.test.mjs         | 1233      | 1930     | 57%    | 3            | 3           | 0              | 0             |
| test/setup/stage-commerce.test.mjs          | 1160      | 1901     | 64%    | 2            | 2           | 1              | 1             |
| test/loader/tables-postgres.test.mjs        | 1127      | 1818     | 61%    | 1            | 1           | 1              | 1             |
| test/gate/gated-store.test.mjs              | 1058      | 1764     | 67%    | 2            | 2           | 1              | 1             |
| test/idempotency/inbound.test.mjs           | 984       | 1734     | 76%    | 2            | 2           | 1              | 1             |
| test/tenancy/default-scope.test.mjs         | 879       | 1716     | 95%    | 3            | 3           | 1              | 1             |
| test/idempotency/concurrency.test.mjs       | 876       | 1605     | 83%    | 1            | 1           | 1              | 1             |
| test/idempotency/reference-compare.test.mjs | 951       | 1596     | 68%    | 2            | 2           | 1              | 1             |
| test/tenancy/scoped-tx.test.mjs             | 812       | 1568     | 93%    | 2            | 2           | 1              | 1             |
| test/worker/refusals.test.mjs               | 1558      | 1534     | -2%    | 3            | 3           | 0              | 0             |
| test/providers/lock.test.mjs                | 996       | 1449     | 45%    | 4            | 4           | 1              | 1             |
| test/providers/cache-shared.test.mjs        | 875       | 1438     | 64%    | 2            | 2           | 1              | 1             |
| test/providers/job-ticks.test.mjs           | 899       | 1428     | 59%    | 2            | 2           | 1              | 1             |
| test/database/active.test.mjs               | 157       | 292      | 86%    | 7            | 7           | 0              | 0             |
| TOTAL (measured files)                      | 870125    | 661543   | -24%   | 166          | 166         | 129            | 102           |

Timing-tool wall (main concurrency 4 + worker concurrency 1, conformance skipped): **434 941 ms**. Clones appear where the template harness is used (`created` down, `cloned` up on data-backend).

Developer walls (parallel group + `provider-contract` only; conformance not run):

| run                                           | wall ms                                                                       | exit |
| --------------------------------------------- | ----------------------------------------------------------------------------- | ---- |
| 1 (concurrency 4)                             | 220332                                                                        | 0    |
| 2 (concurrency 4)                             | 196479                                                                        | 0    |
| 3 (concurrency 2)                             | 191370                                                                        | 0    |
| `npm run test:pg:worker`                      | 173241                                                                        | 0    |
| full `npm run test:pg` (includes conformance) | NOT RUN for After (still ~recorded 32.1 min until the conformance speed work) |      |
| CI runner                                     | NOT RUN                                                                       |      |

Files still above 60 s after: `test/cutover/lag.test.mjs` (~210 s; large seeded cutover).

## Per-case phase profile, before

Taken with `CONFORMANCE_TIMING=1` on the `parity: load-and-refuse` group (6 cases) before any snapshot or close-wait change. Numbers are mean milliseconds per case across those 6 creates/closes; share is of the sum of phase means (~15.9 s).

| phase     | mean ms | share |
| --------- | ------- | ----- |
| boot1     | 49      | 0.3%  |
| admin     | 138     | 0.9%  |
| activate  | 2045    | 12.9% |
| cutover   | 2348    | 14.8% |
| imageCopy | 10      | 0.1%  |
| boot2     | 557     | 3.5%  |
| signIn    | 105     | 0.7%  |
| close     | 10612   | 66.9% |

Group wall: sqlite 1481 ms, postgres 99300 ms. Close (fixed sleeps + drop) dominates; activate and cutover are the next costs. Snapshot restore and pool-end waits target close, activate, and cutover.

## Per-case phase profile, after

Restored cases (load-and-refuse cases 2–6 after the first full cutover). Mean ms; boot1/admin/activate/cutover/imageCopy are absent.

| phase  | mean ms |
| ------ | ------- |
| boot2  | 232     |
| signIn | 53      |
| close  | 52      |

First case still pays cutover (~0.9–2 s activate/cutover). Close dropped from ~10.6 s to ~50 ms with pool-end waits. Whole load-and-refuse group ~7 s in-process after snapshots.

## Conformance groups Before and After

Before values are the recorded per-group postgres ms from the prior speed work. After is summed case `ms` from the parallel slot run; wall for all 10 groups together was **78 671 ms** (4 workers, dedicated slots).

| group               | cases | before ms |  after ms |
| ------------------- | ----: | --------: | --------: |
| load-and-refuse     |     6 |    201873 |     16278 |
| slots               |     4 |    136477 |     16469 |
| capabilities        |     4 |    134795 |     13885 |
| plain-data          |     2 |     67336 |     10196 |
| lifecycle           |     3 |    202659 |      7554 |
| webhooks            |     3 |    101099 |     24669 |
| routes              |     2 |     67430 |     22232 |
| events-and-jobs     |     3 |    101293 |     23412 |
| data                |     3 |    101273 |     21535 |
| guard               |     6 |    202924 |      7985 |
| **wall (parallel)** |       | ~27.6 min | **78671** |

## Acceptance

`npm run test:pg` wall time at most 10 minutes (goal 5), every file under its budget in `test/pg-budgets.json`, and the total test count equal to or higher than the Before total.

Status now: conformance wall **78 671 ms** (under 6 min). Full `npm run test:pg` wall **227 s** (~3.8 min, under 10). Test count **168** (pass 167, fail 0; was 166). Skipped list empty on the conformance merge.

## CI shape (local projection)

- Date: 2026-12-04
- Node: v26.13.0 · CPUs: 12
- Push workflow: `verify` (Node 26 + 24) ∥ `plan` → `postgres` shards (`["1","serial"]` from timing) ∥ worker / crash / n1 / scope / 30 s soak / image → `ci-ok`
- Projected critical path: verify (~lint+typecheck+sqlite) + longest shard + gate; local shard plan is one parallel shard plus serial (conformance groups + serial files)
- 30 s soak (writers 4, scopes 2): committed 4794, delivered 4794, pending 0, lost 0, drained true, max_backlog_seen 879 (cap 800), wall ~34 s
- 300 s soak (writers 4, scopes 2): committed 36930, delivered 36930, pending 0, lost 0, drained true, max_backlog_seen 903 (cap 800), ok true
- Sibling pins: `ci-sibling-shas.json` (update with `node tools/update-ci-sibling-shas.mjs` after sibling pushes)
- First green run: https://github.com/stallforge/runtime/actions/runs/47204837029 , ~3.3 minutes wall (push `7b464a5`, all jobs including `ci-ok` success)
- Branch protection: `ci-ok` is the only required status check on `main` (PR + 1 review) and `active-dev`
