import { createOutbox } from '../../src/outbox/outbox.mjs';
import { createRelay } from '../../src/outbox/relay.mjs';
import { prepareProviderStore } from '../../src/database/prepare.mjs';
import { openSlot, scratchDatabase } from '../../test/database/pg-slot.mjs';
import { analyze } from './outbox-analyze.mjs';

export async function runSoak({ seconds, writers, scopes }) {
  const slot = await openSlot();
  const database = await scratchDatabase(slot);
  const { store } = await prepareProviderStore({
    call: (handler, input) => slot.call(handler, input),
    connection: database.connection,
  });
  const outbox = createOutbox({ store });
  const deliveries = [];
  const events = {
    deliver: async (envelope) => {
      deliveries.push({
        entity: envelope.payload.entity,
        version: envelope.payload.version,
        at: Date.now(),
      });
      return { delivered: ['soak'], failed: [] };
    },
  };
  const scopeList = Array.from({ length: scopes }, (_, i) => ({
    tenant: `tenant-${i}`,
    store: `store-${i}`,
  }));
  const relays = [1, 2].map((n) =>
    createRelay({
      store,
      outbox,
      events,
      runnerId: `soak-${n}`,
      log: { warn() {} },
      scopes: async () => scopeList,
      batch: 50,
    }),
  );
  for (const relay of relays) relay.start(20);

  let committed = 0;
  const started = Date.now();
  const jobs = [];
  for (let w = 0; w < writers; w += 1) {
    jobs.push(
      (async () => {
        let entity = 0;
        while (Date.now() - started < seconds * 1000) {
          const scope = scopeList[entity % scopeList.length];
          const id = `e${w}-${entity}`;
          for (let version = 1; version <= 3; version += 1) {
            await outbox.append(null, {
              name: 'payment.status_changed',
              payload: { entity: id, version, session_id: id, status: 'captured' },
              source: 'soak',
              scope,
              entity: { type: 'pay', id, version },
            });
            committed += 1;
          }
          entity += 1;
        }
      })(),
    );
  }
  await Promise.all(jobs);
  await new Promise((resolve) => setTimeout(resolve, 1500));
  for (const relay of relays) await relay.stop();

  const stats = analyze(deliveries);
  await store.close();
  await slot.close();
  const cleaner = await openSlot();
  try {
    await cleaner.call('query', {
      connection: {
        runtime_url: process.env.PG_TEST_URL,
        owner_url: process.env.PG_TEST_URL,
        pooled: false,
        tls_mode: 'plain-local',
      },
      role: 'owner',
      sql: `DROP DATABASE IF EXISTS "${database.name}" WITH (FORCE)`,
      params: [],
      mode: 'run',
    });
  } finally {
    await cleaner.close();
  }
  return {
    seconds,
    writers,
    scopes,
    committed,
    delivered: stats.delivered,
    skipped: stats.skipped,
    order_violations: stats.order_violations,
    dead: 0,
  };
}
