// Shared PostgreSQL data-backend harness: scratch DB, runtime role, kitchen-sink declare.
import { randomBytes } from 'node:crypto';
import kitchenSink from '#contracts/fixtures/plugins/kitchen-sink/plugin.json' with { type: 'json' };
import { createPostgresDataBackend } from '../../src/data/postgres-backend.mjs';
import { openSlot, pgAvailable, scratchDatabase } from '../database/pg-slot.mjs';

export { pooledAvailable, skipPooled } from '../database/pg-slot.mjs';

const PLUGIN = 'shop';
const adminUrl = () => process.env.PG_TEST_URL ?? '';
const runtimeUrlEnv = () => process.env.PG_TEST_RUNTIME_URL ?? '';

export const pgDataAvailable = (() => {
  if (!pgAvailable.ok) return { ok: false, reason: pgAvailable.reason };
  return { ok: true, reason: '' };
})();
export const skipPg = pgDataAvailable.ok ? false : `not run: ${pgDataAvailable.reason}`;

const withUser = (url, user, password) => {
  const next = new URL(url);
  next.username = user;
  next.password = password;
  return next.toString();
};

const withDatabase = (url, name) => {
  const next = new URL(url);
  next.pathname = `/${name}`;
  return next.toString();
};

/**
 * Opens a Postgres data backend on a scratch database. Closes, drops the role and DB when the test ends.
 * @param {import('node:test').TestContext} t
 * @param {{ rowLevelSecurity?: boolean }} [options]
 */
export async function openPgBackend(t, { rowLevelSecurity = true } = {}) {
  if (!pgDataAvailable.ok) throw new Error(pgDataAvailable.reason);

  const slot = await openSlot();
  const database = await scratchDatabase(slot);
  const admin = {
    runtime_url: adminUrl(),
    owner_url: adminUrl(),
    pooled: false,
    tls_mode: 'plain-local',
    local: true,
  };
  const adminSql = (sql, params = []) =>
    slot.call('query', { connection: admin, role: 'owner', sql, params, mode: 'run' });

  let runtimeRole = null;
  let runtimePassword = null;
  let runtimeUrl = runtimeUrlEnv();
  let createdRole = false;

  if (runtimeUrl === '') {
    runtimeRole = `rt_${randomBytes(6).toString('hex')}`;
    runtimePassword = randomBytes(18).toString('base64url');
    await adminSql(`CREATE ROLE "${runtimeRole}" LOGIN PASSWORD '${runtimePassword.replace(/'/g, "''")}'`);
    await adminSql(`GRANT CONNECT ON DATABASE "${database.name}" TO "${runtimeRole}"`);
    createdRole = true;
    runtimeUrl = withUser(withDatabase(adminUrl(), database.name), runtimeRole, runtimePassword);
  } else {
    runtimeUrl = withDatabase(runtimeUrl, database.name);
  }

  const ownerUrl = withDatabase(adminUrl(), database.name);
  const connection = {
    runtime_url: runtimeUrl,
    owner_url: ownerUrl,
    pooled: false,
    tls_mode: 'plain-local',
    local: true,
  };

  const call = (handler, input) => slot.call(handler, { role: 'runtime', ...input, connection });
  const ownerCall = (handler, input) => {
    const role = handler === 'query' || handler === 'begin' || handler === 'migrate' ? 'owner' : 'runtime';
    return slot.call(handler, { ...input, connection, role });
  };

  // Ensure the runtime role can use the schema once tables exist; migrate also grants per-table.
  await adminSql(`GRANT USAGE ON SCHEMA public TO "${runtimeRole ?? 'PUBLIC'}"`).catch(() => undefined);

  const backend = createPostgresDataBackend({ call, ownerCall, rowLevelSecurity });
  await backend.declare(PLUGIN, kitchenSink.tables);

  if (createdRole && runtimeRole) {
    await ownerCall('query', {
      sql: `SELECT 1 FROM grant_runtime_role(?) AS granted`,
      params: [runtimeRole],
      mode: 'one',
    }).catch(async () => {
      // grant_runtime_role may not exist until the postgres migration step; grant tables directly.
      await adminSql(
        `DO $$ DECLARE r record; BEGIN FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = current_schema() LOOP EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO %I', r.tablename, '${runtimeRole}'); END LOOP; END $$`,
      );
    });
  }

  const cleanup = async () => {
    await backend.close().catch(() => {});
    await slot.close().catch(() => {});
    const cleaner = await openSlot();
    try {
      if (createdRole && runtimeRole) {
        await cleaner
          .call('query', {
            connection: admin,
            role: 'owner',
            sql: `DROP ROLE IF EXISTS "${runtimeRole}"`,
            params: [],
            mode: 'run',
          })
          .catch(() => {});
      }
      await cleaner.call('query', {
        connection: admin,
        role: 'owner',
        sql: `DROP DATABASE IF EXISTS "${database.name}" WITH (FORCE)`,
        params: [],
        mode: 'run',
      });
    } finally {
      await cleaner.close();
    }
  };
  t.after(cleanup);

  return {
    backend,
    A: { tenant: 'tenant-a', store: 'store-a' },
    B: { tenant: 'tenant-b', store: 'store-b' },
    nullScope: { tenant: null, store: null },
    prepare: async (plugin, tables) => backend.declare(plugin, tables),
    plugin: PLUGIN,
    tables: kitchenSink.tables,
    call,
    ownerCall,
    connection,
    runtimeRole,
    adminCall: (handler, input) => slot.call(handler, { ...input, connection: admin, role: 'owner' }),
    cleanup,
  };
}
