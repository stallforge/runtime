# Changelog

## 0.2.0

### Added

- PostgreSQL data layer, outbox worker path, and hot activation against the published `database-postgres@0.1.0` plugin.
- Image pin file `image-plugins.json` for the official database plugin bundle hash.
- Dependencies pinned to `@stallforge/contracts@0.3.0` and `@stallforge/plugin-sdk@0.3.0`.

### Migration notes

- Fresh Postgres installs need the `database-postgres` plugin bundle whose sha256 matches `image-plugins.json`.
- Platform packages must be at 0.3.0 before this runtime tag.

## Unreleased

### Added

- Write gate, maintenance mode, and hot plugin activation behind a stable fetch handler: swaps rebuild and warm a new application while reads continue, refuse writes with `503` and a clear reason, drain in-flight work and jobs, cache Ajv compiles across rebuilds, and recommend a restart after ten loaded plugin versions (`GATE_DRAIN_MS`, `ACTIVATION`).
- Bundle hash and load-key audit plus an application-builder boundary check (`createRouteLayer` / `startServer`).
- Provider store over the database slot, retargetable active store, shared store contract suite, PostgreSQL transaction-lock migration runner (`pg-xact`), `postgres` migration namespace, and image pin check (`image-plugins.json` + `tools/pin-image-plugins.mjs`) for official image database plugins.
- Container image and compose file: Node 26 slim pinned by digest, non-root read-only root, health check, `image:build` and `smoke:container`, and an image CI job.
- Doctor command: offline checks for configuration, store, ledger, plugins, secrets, clock and data folder; reports Node version and disabled features.
- Host conformance on the real kernel through the kernel adapter, alongside the testkit host.
- Configuration setting `<PREFIX>_ALLOW_UNREVIEWED_PLUGINS` (default false); doctor fails when it is true because the child-process path is not built.

- Kernel guard and containment: timeouts, circuit breaker without half-open, loop and timer watches, deactivation with awaited dispose and audit while health stays green; trust rules (unreviewed refused, database provider official); boundary checks for core and core plugins; docs/trust-and-containment.md stating this is a guardrail, not a sandbox.
- Plugin approval: operators confirm exact capabilities and domains by route or `plugin approve` command, audited; slot contract suite required when replacing a required plugin; reactivation for switched-off plugins.
- Feature registry: authenticated `GET /api/features` lists features from active plugins only.

- Host areas and SQLite data backend: nineteen SDK methods enforced on the host, scoped plugin tables, secrets write-only for plugins, outbound http with declared domains, events, jobs, inbound webhooks, and the kernel loader adapter.
- Setup mode: one-time setup token, atomic first administrator (HTTP or headless environment), stage-gated routes, and permanent 404 on setup endpoints after completion.
- Kernel assembly: wires store, keyring, vault, audit, RBAC, identity, setup, route layer, health, readiness, metrics, structured logs and ordered shutdown behind a loader factory; process entry `node src/main.mjs serve` (`npm start`) with signal handling.
- Plugin loader: configured list at boot, bundle hash and scan, dependency order, dormancy, approval, exclusive slots, settings, derived tables, policies, routes, live instances and lifecycle.

- Access control: roles with resource:operation policies, four actor types with scoped assignments, API keys, a deny-by-default authorizer, generation-based permission cache, bounded in-process cache and a write buffer for low-value data.

- Identity and sign-in: separate identity, credential and session tables; Argon2id with scrypt verification and rehash; hashed sessions with absolute and idle life; host-prefixed cookie or bearer mode; one-time reset and verification links through the notification outbox.

- Password hashing, token hashing and signing, the master keyring and secret vault, secret import from the environment, the audit writer, and a settings repository.
- HTTP route layer with deny-by-default policy, Ajv validation, health and metrics routes, and route/boundary CI checks.
- Repository scaffold with configuration loader, JSON logger, and CI check scripts.
- System store on node:sqlite with a forward-only migration runner, portable SQL check, and boot record.

### Migration notes

- Fresh installs create `system.db` under the data directory and apply core migration `0001_boot_record`.
- Core migration `0050_setup` adds `setup_token` and `instance_stage` (empty until first boot).

### Deprecated

- Nothing.
