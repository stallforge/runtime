// Readiness flag, in-flight tracking and ordered shutdown: stop accepting, mark not ready, drain in-flight requests,
import { silentLogger } from '../obs/log.mjs';

function withTimeout(promise, ms, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms} ms`)), ms);
    timer.unref();
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/**
 * @param {{ logger?: { info: Function, warn: Function, error: Function }, drainMs?: number, hookTimeoutMs?: number }} [options]
 */
export function createLifecycle({ logger = silentLogger, drainMs = 25_000, hookTimeoutMs = 10_000 } = {}) {
  let state = 'starting';
  let inFlight = 0;
  /** @type {import('node:http').Server | null} */
  let server = null;
  /** @type {Promise<{ ok: boolean }> | null} */
  let shutdownPromise = null;
  const idleWaiters = new Set();
  const hooks = [];

  const waitIdle = (ms) =>
    new Promise((resolve) => {
      if (inFlight === 0) {
        resolve(true);
        return;
      }
      let timer;
      const onIdle = () => {
        clearTimeout(timer);
        resolve(true);
      };
      timer = setTimeout(() => {
        idleWaiters.delete(onIdle);
        resolve(false);
      }, ms);
      timer.unref();
      idleWaiters.add(onIdle);
    });

  async function runShutdown(reason) {
    state = 'draining';
    logger.info('shutdown_started', { reason });
    let ok = true;
    server?.close();
    if (await waitIdle(drainMs)) {
      server?.closeIdleConnections();
    } else {
      ok = false;
      logger.warn('drain_timeout', { in_flight: inFlight });
      server?.closeAllConnections();
    }
    for (const hook of [...hooks].reverse()) {
      try {
        await withTimeout(Promise.resolve().then(hook.fn), hook.timeoutMs ?? hookTimeoutMs, hook.name);
      } catch (error) {
        ok = false;
        logger.error('shutdown_hook_failed', { hook: hook.name, error });
      }
    }
    state = 'stopped';
    return { ok };
  }

  return {
    markReady() {
      if (state === 'starting') state = 'ready';
    },
    isReady: () => state === 'ready',
    isShuttingDown: () => state === 'draining' || state === 'stopped',
    state: () => state,
    inFlight: () => inFlight,
    track() {
      inFlight += 1;
      let finished = false;
      return () => {
        if (finished) return;
        finished = true;
        inFlight -= 1;
        if (inFlight === 0) for (const onIdle of [...idleWaiters]) onIdle();
      };
    },
    /** @param {string} name @param {() => unknown} fn @param {{ timeoutMs?: number }} [options] */
    addShutdownHook(name, fn, { timeoutMs } = {}) {
      hooks.push({ name, fn, timeoutMs });
    },
    /** @param {import('node:http').Server} value */
    attachServer(value) {
      server = value;
    },
    shutdown(reason = 'requested') {
      shutdownPromise ??= runShutdown(reason);
      return shutdownPromise;
    },
  };
}
