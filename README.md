# Runtime

The kernel and the container image for the commerce platform. Not published to npm.

Clone the sibling `contracts` and `plugin-sdk` repositories next to this one before installing.

See [docs/configuration.md](docs/configuration.md) for environment settings, [docs/first-run.md](docs/first-run.md) for the first administrator, [docs/host-areas.md](docs/host-areas.md) for the plugin host surface, and [docs/testing-postgres.md](docs/testing-postgres.md) for local Postgres suites and cleanup.

## Checks

- `npm test`
- `npm run lint`
- `npm run format`
- `npm run typecheck`
- `npm run brand:check`
- `npm run plan-ids:check`
- `npm run check:deps`
- `npm run check:routes`
- `npm run check:sqlite-api`
- `npm run test:pg` / `npm run test:pg:logged` / `npm run test:pg:worker` (needs `PG_TEST_URL` and `PG_PLUGIN_BUNDLE`)
- `npm run cleanup:test`
