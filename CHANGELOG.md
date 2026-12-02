# Changelog

## Unreleased

### Added

- Password hashing, token hashing and signing, the master keyring and secret vault, secret import from the environment, the audit writer, and a settings repository.
- HTTP route layer with deny-by-default policy, Ajv validation, health and metrics routes, and route/boundary CI checks.
- Repository scaffold with configuration loader, JSON logger, and CI check scripts.
- System store on node:sqlite with a forward-only migration runner, portable SQL check, and boot record.

### Migration notes

- Fresh installs create `system.db` under the data directory and apply core migration `0001_boot_record`.

### Deprecated

- Nothing.
