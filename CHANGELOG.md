# Changelog

## Unreleased

### Added

- Repository scaffold with configuration loader, JSON logger, and CI check scripts.
- System store on node:sqlite with a forward-only migration runner, portable SQL check, and boot record.

### Migration notes

- Fresh installs create `system.db` under the data directory and apply core migration `0001_boot_record`.

### Deprecated

- Nothing.
