# Local PostgreSQL testing

How to run the Postgres-backed suites on a developer machine, what they cover, and how to clean up leftovers.

## Prerequisites

- `PG_TEST_URL` — superuser URL where tests may create and drop scratch databases (for example `postgres://postgres@127.0.0.1:5432/postgres`)
- `PG_PLUGIN_BUNDLE` — path to the built official plugin bundle (`…/database-postgres/dist/database-postgres-0.1.0/index.mjs`)
- Optional: `PG_TEST_POOLED_URL` for transaction-mode pooler cases

Build the plugin first: `npm --prefix ../database-postgres ci && npm --prefix ../database-postgres run build`.

## Commands

| Script                   | What it runs                                                                                                            |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `npm run test:pg`        | Whitelisted data-plane and cutover suites, one file at a time (`tools/list-pg-tests.mjs`)                               |
| `npm run test:pg:worker` | Worker suites on an isolated process (same list tool with `--worker`)                                                   |
| `npm run test:pg:logged` | Same as `test:pg`, but one file per child with `START` / `PASS` / `FAIL` timing lines (`tools/run-pg-tests-logged.mjs`) |
| `npm run test:crash`     | Cutover crash matrix                                                                                                    |
| `npm run cleanup:test`   | Forwards to the workspace cleanup for this repo’s temp prefixes                                                         |

Dedicated CI jobs already cover soak, crash, two-tenant scope, and N+1. They are **not** part of `test:pg`.

## What `conformance-pg` is

`test/conformance-pg.test.mjs` proves the host conformance suite against a Postgres-active commerce kernel:

1. A short `pgEnv` check.
2. One-group tracer (`load-and-refuse` only) — typically a few minutes.
3. Full compare: all ten conformance groups on SQLite, then again on Postgres, asserting the same case ids and outcomes. Each Postgres case boots via cutover into a scratch database, so this file dominates wall time (on the order of 20–30 minutes locally).
4. A negative control that expects a broken audit adapter to fail.

Use `npm run test:pg:logged` (or `--from conformance-pg`) when you need per-file timing; the stock Node reporter buffers multi-file output and looks idle during long cases.

## Cleanup

Scratch databases and roles use names like `rt_*`, `db_*`, and `own_*`. Temp dirs use prefixes such as `kernel-`, `cutover-`, and `plugin-`.

From the workspace (sibling checkout):

```bash
npm run cleanup:test -- --dry-run
npm run cleanup:test -- --min-age-minutes 0 --postgres --force --docker --force
```

From this repository: `npm run cleanup:test -- --postgres --force` (same flags). Do not force-drop Postgres while a suite is still running.

## CI shape

The `postgres` job runs `test:pg` on a matrix of Postgres and Node versions. Worker suites run in a separate `postgres-worker` job so a long data-plane pass cannot FORCE-drop databases still held by worker processes. Soak, crash, two-tenant, and N+1 stay as their own jobs.
