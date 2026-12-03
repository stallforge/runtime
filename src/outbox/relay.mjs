// Relay: claims due events scope by scope and hands each to the subscribers that have not handled it yet.
import { nowIso } from '../store/normalize.mjs';
import { listScopes } from '../tenancy/default-scope.mjs';
import { runScoped } from '../tenancy/scope.mjs';

export function createRelay({
  store,
  outbox,
  events,
  runnerId,
  log,
  clock = () => new Date(),
  scopes = () => listScopes(store),
  batch,
}) {
  /** @type {ReturnType<typeof setInterval> | null} */
  let timer = null;
  let busy = false;

  async function handled(scope, id) {
    const rows = await runScoped(store, scope, (tx) =>
      tx.all('SELECT subscriber FROM processed_events WHERE event_id = ?', [id]),
    );
    return new Set(rows.map((row) => row.subscriber));
  }

  async function remember(scope, id, subscribers) {
    try {
      await runScoped(store, scope, async (tx) => {
        for (const subscriber of subscribers) {
          const known = await tx.get('SELECT 1 AS one FROM processed_events WHERE subscriber = ? AND event_id = ?', [
            subscriber,
            id,
          ]);
          if (known === null)
            await tx.run(
              'INSERT INTO processed_events (tenant_id, store_id, subscriber, event_id, processed_at) VALUES (?, ?, ?, ?, ?)',
              [scope.tenant, scope.store, subscriber, id, nowIso(clock())],
            );
        }
      });
    } catch (error) {
      if (/** @type {{ code?: string }} */ (error)?.code !== 'store_unique') throw error;
    }
  }

  async function deliverOne(scope, row) {
    const skip = await handled(scope, row.id);
    const envelope = {
      name: row.name,
      payload: JSON.parse(row.payload_json),
      source: row.source,
      emitted_at: row.created_at,
    };
    const result = await events.deliver(envelope, { skip });
    if (result.delivered.length > 0) await remember(scope, row.id, result.delivered);
    if (result.failed.length === 0) {
      await outbox.complete(scope, row.id);
      return 'done';
    }
    const { dead } = await outbox.fail(scope, row, result.failed[0].code);
    return dead ? 'dead' : 'retry';
  }

  async function tick() {
    const totals = { claimed: 0, done: 0, retry: 0, dead: 0, errors: 0 };
    for (const scope of await scopes()) {
      const rows = await outbox.claim(scope, runnerId, batch);
      totals.claimed += rows.length;
      for (const row of rows) {
        try {
          totals[await deliverOne(scope, row)] += 1;
        } catch (error) {
          totals.errors += 1;
          log.warn('outbox_relay_failed', {
            event: row.name,
            code: /** @type {{ code?: string }} */ (error)?.code ?? 'relay_error',
          });
          await outbox.fail(scope, row, 'relay_error').catch(() => undefined);
        }
      }
    }
    return totals;
  }

  function start(intervalMs = 500) {
    if (timer !== null) return;
    timer = setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        await tick();
      } catch (error) {
        log.warn('outbox_tick_failed', {
          code: /** @type {{ code?: string }} */ (error)?.code ?? 'tick_error',
        });
      } finally {
        busy = false;
      }
    }, intervalMs);
    timer.unref?.();
  }

  async function stop() {
    if (timer !== null) clearInterval(timer);
    timer = null;
    while (busy) await new Promise((resolve) => setTimeout(resolve, 10));
  }

  return { tick, start, stop };
}
