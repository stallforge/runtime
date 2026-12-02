# Runtime

The kernel and the container image for the commerce platform. Not published to npm.

Clone the sibling `contracts` and `plugin-sdk` repositories next to this one before installing.

See [docs/configuration.md](docs/configuration.md) for environment settings, [docs/first-run.md](docs/first-run.md) for the first administrator, and [docs/host-areas.md](docs/host-areas.md) for the plugin host surface.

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
