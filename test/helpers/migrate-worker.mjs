// Test helper (not a test): one instance that migrates a shared data folder and prints the steps it applied.
import { runMigrations } from '../../src/store/migrate.mjs';
import { openSystemStore } from '../../src/store/sqlite-store.mjs';

const [dataDir, count] = process.argv.slice(2);
const steps = Array.from({ length: Number(count) }, (_, index) => {
  const id = String(index + 1).padStart(4, '0');
  return { id, name: `race_${id}`, sql: `CREATE TABLE race_${id} (\n  id TEXT PRIMARY KEY\n);\n` };
});

async function openWithRetry(dir) {
  let last = null;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      return await openSystemStore({ dataDir: dir, busyTimeoutMs: 30_000 });
    } catch (error) {
      last = error;
      if (error?.code !== 'store_busy') throw error;
      await new Promise((resolve) => setTimeout(resolve, 25 + attempt * 25));
    }
  }
  throw last;
}

const store = await openWithRetry(dataDir);
try {
  const { applied } = await runMigrations(store, { sources: [{ namespace: 'plugin:race', steps }] });
  console.log(JSON.stringify({ applied: applied.map((item) => item.id) }));
} finally {
  await store.close();
}
