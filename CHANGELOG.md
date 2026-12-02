# Changelog

## Unreleased

### Added

- Plugin loader: configured list at boot, bundle hash and scan, dependency order, dormancy, approval, exclusive slots, settings, derived tables, policies, routes, live instances and lifecycle.

- Access control: roles with resource:operation policies, four actor types with scoped assignments, API keys, a deny-by-default authorizer, generation-based permission cache, bounded in-process cache and a write buffer for low-value data.

- Identity and sign-in: separate identity, credential and session tables; Argon2id with scrypt verification and rehash; hashed sessions with absolute and idle life; host-prefixed cookie or bearer mode; one-time reset and verification links through the notification outbox.

- Password hashing, token hashing and signing, the master keyring and secret vault, secret import from the environment, the audit writer, and a settings repository.
- HTTP route layer with deny-by-default policy, Ajv validation, health and metrics routes, and route/boundary CI checks.
- Repository scaffold with configuration loader, JSON logger, and CI check scripts.
- System store on node:sqlite with a forward-only migration runner, portable SQL check, and boot record.

### Migration notes

- Fresh installs create `system.db` under the data directory and apply core migration `0001_boot_record`.

### Deprecated

- Nothing.
