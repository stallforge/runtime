// Cutover marker tables on the PostgreSQL target (owner role).
const LEDGER = `CREATE TABLE IF NOT EXISTS cutover_ledger (
  migration_id TEXT PRIMARY KEY,
  state TEXT NOT NULL,
  generation INTEGER,
  source_checksum TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (state IN ('preparing', 'pending', 'active'))
)`;
const GENERATION = `CREATE TABLE IF NOT EXISTS system_generation (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  generation INTEGER NOT NULL,
  migration_id TEXT NOT NULL,
  updated_at TEXT NOT NULL
)`;

const now = () => new Date().toISOString();

export async function bootstrapMarker(ownerCall, { migrationId }) {
  const at = now();
  await ownerCall('query', {
    role: 'owner',
    sql: LEDGER,
    params: [],
    mode: 'run',
  });
  await ownerCall('query', {
    role: 'owner',
    sql: GENERATION,
    params: [],
    mode: 'run',
  });
  await ownerCall('query', {
    role: 'owner',
    sql: `INSERT INTO cutover_ledger (migration_id, state, generation, source_checksum, created_at, updated_at)
          VALUES (?, 'preparing', NULL, NULL, ?, ?)
          ON CONFLICT (migration_id) DO NOTHING`,
    params: [migrationId, at, at],
    mode: 'run',
  });
}

export async function markPending(ownerCall, { migrationId, generation, checksum }) {
  const at = now();
  await ownerCall('query', {
    role: 'owner',
    sql: `UPDATE cutover_ledger SET state = 'pending', generation = ?, source_checksum = ?, updated_at = ? WHERE migration_id = ?`,
    params: [generation, checksum, at, migrationId],
    mode: 'run',
  });
  await ownerCall('query', {
    role: 'owner',
    sql: `INSERT INTO system_generation (id, generation, migration_id, updated_at) VALUES (1, ?, ?, ?)
          ON CONFLICT (id) DO UPDATE SET generation = excluded.generation, migration_id = excluded.migration_id, updated_at = excluded.updated_at`,
    params: [generation, migrationId, at],
    mode: 'run',
  });
}

export async function promoteMarker(ownerCall, { migrationId }) {
  await ownerCall('query', {
    role: 'owner',
    sql: `UPDATE cutover_ledger SET state = 'active', updated_at = ? WHERE migration_id = ?`,
    params: [now(), migrationId],
    mode: 'run',
  });
}

/**
 * @param {any} ownerCall
 * @param {string | { migrationId?: string }} [migrationIdOrOpts]
 */
export async function readMarker(ownerCall, migrationIdOrOpts) {
  const migrationId = typeof migrationIdOrOpts === 'string' ? migrationIdOrOpts : migrationIdOrOpts?.migrationId;
  try {
    const sql =
      migrationId === undefined
        ? `SELECT migration_id, state, generation, source_checksum, created_at, updated_at FROM cutover_ledger ORDER BY created_at DESC LIMIT 1`
        : `SELECT migration_id, state, generation, source_checksum, created_at, updated_at FROM cutover_ledger WHERE migration_id = ?`;
    const result = await ownerCall('query', {
      role: 'owner',
      sql,
      params: migrationId === undefined ? [] : [migrationId],
      mode: 'one',
    });
    const row = result.rows?.[0];
    if (!row) return null;
    return {
      migrationId: row.migration_id,
      state: row.state,
      generation: row.generation,
      sourceChecksum: row.source_checksum,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  } catch {
    return null;
  }
}

/**
 * @param {any} ownerCall
 * @param {{ migrationId?: string, onTableDropped?: (name: string) => Promise<void> | void }} [options]
 */
export async function dropTarget(ownerCall, { migrationId, onTableDropped = async () => {} } = {}) {
  const marker = await readMarker(ownerCall, { migrationId });
  if (marker === null || !['preparing', 'pending'].includes(marker.state)) {
    const error = /** @type {Error & { code?: string }} */ (
      new Error('target may only be dropped while the marker is preparing or pending')
    );
    error.code = 'precondition';
    throw error;
  }
  const tables = await ownerCall('query', {
    role: 'owner',
    sql: `SELECT table_name AS name FROM information_schema.tables
          WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'
            AND table_name NOT IN ('cutover_ledger', 'system_generation')
          ORDER BY table_name`,
    params: [],
    mode: 'all',
  });
  for (const row of tables.rows ?? []) {
    await ownerCall('query', {
      role: 'owner',
      sql: `DROP TABLE IF EXISTS "${row.name}" CASCADE`,
      params: [],
      mode: 'run',
    });
    await onTableDropped(row.name);
  }
  await ownerCall('query', {
    role: 'owner',
    sql: `DO $$ DECLARE r record; BEGIN
      FOR r IN SELECT p.oid::regprocedure AS sig FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = current_schema() AND p.prokind = 'f'
          AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
      LOOP EXECUTE 'DROP FUNCTION IF EXISTS ' || r.sig || ' CASCADE'; END LOOP; END $$`,
    params: [],
    mode: 'run',
  });
  await ownerCall('query', {
    role: 'owner',
    sql: 'DROP TABLE IF EXISTS system_generation CASCADE',
    params: [],
    mode: 'run',
  });
  await ownerCall('query', {
    role: 'owner',
    sql: 'DROP TABLE IF EXISTS cutover_ledger CASCADE',
    params: [],
    mode: 'run',
  });
}

export const MARKER_SQL = { ledger: LEDGER, generation: GENERATION };
