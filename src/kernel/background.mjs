// Background work for the kernel: relay, cache poller and housekeeping timers.
export function jobsMode(config) {
  return config.jobs ?? 'inline';
}

/**
 * @param {{
 *   services: any,
 *   store: any,
 *   config: any,
 *   gate: { isHeld: (reason?: string) => boolean },
 *   logger?: any,
 * }} options
 */
export function createBackground({ services, store, config, gate, logger = null }) {
  let started = false;
  let forced = false;
  /** @type {ReturnType<typeof setInterval>[]} */
  const timers = [];
  let inFlight = Promise.resolve();

  function enabled() {
    const mode = jobsMode(config);
    if (mode === 'inline') return true;
    if (mode === 'worker') return forced;
    return mode === 'inline';
  }

  function allowRun() {
    return enabled() && !gate.isHeld();
  }

  async function tick() {
    if (!allowRun()) return;
    const work = async () => {
      try {
        await services.relay.tick?.();
      } catch (error) {
        logger?.warn?.('background_relay_failed', { error });
      }
      for (const [name, fn] of Object.entries(services.housekeeping ?? {})) {
        try {
          await fn();
        } catch (error) {
          logger?.warn?.('background_housekeeping_failed', { name, error });
        }
      }
    };
    inFlight = inFlight.then(work, work);
    await inFlight;
  }

  function start({ force = false } = {}) {
    if (force) forced = true;
    if (!enabled()) return;
    if (started) return;
    started = true;
    services.relay.start?.();
    if (store.kind === 'postgres') services.sharedCache.start?.();
    const timer = setInterval(() => {
      tick().catch(() => undefined);
    }, config.backgroundMs ?? 1000);
    timer.unref?.();
    timers.push(timer);
  }

  async function stop() {
    for (const timer of timers) clearInterval(timer);
    timers.length = 0;
    started = false;
    forced = false;
    await services.relay.stop?.();
    await services.sharedCache.stop?.();
    await inFlight;
  }

  return { start, stop, enabled, forced: () => forced, allowRun };
}
