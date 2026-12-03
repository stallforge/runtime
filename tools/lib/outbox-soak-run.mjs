import { prepareProviderStore } from '../../src/database/prepare.mjs';
import { createOutbox } from '../../src/outbox/outbox.mjs';
import { createRelay } from '../../src/outbox/relay.mjs';
import { openSlot, scratchDatabase } from '../../test/database/pg-slot.mjs';
import { analyze } from './outbox-analyze.mjs';

/** Keep ticking until `stop` is set; yield briefly when a tick claims nothing. */
async function pump(relay, stop) {
  while (!stop.done) {
    const totals = await relay.tick();
    if (totals.claimed === 0) await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

export async function runSoak({ seconds, writers, scopes, drainMs = undefined }) {
  const slot = await openSlot();
  const database = await scratchDatabase(slot);
  const { store } = await prepareProviderStore({
    call: (handler, input) => slot.call(handler, input),
    connection: database.connection,
  });
  const outbox = createOutbox({ store });
  const deliveries = [];
  const lags = [];
  const events = {
    deliver: async (envelope) => {
      const at = Date.now();
      deliveries.push({
        entity: envelope.payload.entity,
        version: envelope.payload.version,
        at,
      });
      if (typeof envelope.payload.committed_at === 'number') lags.push(at - envelope.payload.committed_at);
      return { delivered: ['soak'], failed: [] };
    },
  };
  const scopeList = Array.from({ length: scopes }, (_, i) => ({
    tenant: `tenant-${i}`,
    store: `store-${i}`,
  }));
  // Two relays (matches the store's open-transaction budget) with a larger claim batch.
  // Continuous pumps replace setInterval so a slow tick cannot drop the next one.
  const relays = [1, 2].map((n) =>
    createRelay({
      store,
      outbox,
      events,
      runnerId: `soak-${n}`,
      log: { warn() {} },
      scopes: async () => scopeList,
      batch: 100,
    }),
  );
  const stop = { done: false };
  const pumps = relays.map((relay) => pump(relay, stop));

  async function pendingTotal() {
    let pending = 0;
    for (const scope of scopeList) pending += (await outbox.counts(scope)).pending;
    return pending;
  }

  // Bound the backlog so relays can finish; still concurrent writers, no silent drops.
  const backlogCap = Math.max(500, writers * 200);

  let committed = 0;
  const started = Date.now();
  const jobs = [];
  for (let w = 0; w < writers; w += 1) {
    jobs.push(
      (async () => {
        let entity = 0;
        while (Date.now() - started < seconds * 1000) {
          while ((await pendingTotal()) > backlogCap) {
            await new Promise((resolve) => setTimeout(resolve, 25));
            if (Date.now() - started >= seconds * 1000) return;
          }
          const scope = scopeList[entity % scopeList.length];
          const id = `e${w}-${entity}`;
          for (let version = 1; version <= 3; version += 1) {
            const committed_at = Date.now();
            await outbox.append(null, {
              name: 'payment.status_changed',
              payload: { entity: id, version, session_id: id, status: 'captured', committed_at },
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

  // Drain until empty. Cap scales with write duration for any leftover backlog.
  const drainCap = drainMs ?? Math.max(120_000, seconds * 1_000);
  const drainUntil = Date.now() + drainCap;
  while (Date.now() < drainUntil) {
    if ((await pendingTotal()) === 0) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  stop.done = true;
  await Promise.all(pumps);

  const stats = analyze(deliveries);
  lags.sort((a, b) => a - b);
  const p95_lag_ms = lags.length === 0 ? 0 : lags[Math.min(lags.length - 1, Math.floor(lags.length * 0.95))];
  let dead = 0;
  for (const scope of scopeList) dead += (await outbox.counts(scope)).dead;
  const skipped = Math.max(0, committed - deliveries.length, stats.skipped);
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
    skipped,
    order_violations: stats.order_violations,
    p95_lag_ms,
    dead,
  };
}
