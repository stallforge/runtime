-- Scope columns on lock leases. Defaults keep older readers working; name stays the primary key.
ALTER TABLE lock_leases ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'platform';
ALTER TABLE lock_leases ADD COLUMN store_id TEXT NOT NULL DEFAULT 'platform';
