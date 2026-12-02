// Binds the layer to a Node HTTP server. Header and request timeouts stop slow senders from holding sockets.
import { serve } from '@hono/node-server';
import { silentLogger } from '../obs/log.mjs';

/**
 * @param {{
 *   layer: { fetch: (request: Request, env?: any) => Response | Promise<Response> },
 *   host?: string,
 *   port: number,
 *   lifecycle?: null | { attachServer?: (server: import('node:http').Server) => void },
 *   logger?: { info: Function },
 * }} options
 */
export function startServer({ layer, host = '127.0.0.1', port, lifecycle = null, logger = silentLogger }) {
  return new Promise((resolve, reject) => {
    const server = serve({ fetch: (request, env) => layer.fetch(request, env), hostname: host, port }, (info) => {
      lifecycle?.attachServer?.(/** @type {import('node:http').Server} */ (server));
      logger.info('listening', { host: info.address, port: info.port });
      resolve({ server, port: info.port, host: info.address });
    });
    const nodeServer =
      /** @type {import('node:http').Server & { headersTimeout?: number, requestTimeout?: number }} */ (server);
    nodeServer.headersTimeout = 10_000;
    nodeServer.requestTimeout = 30_000;
    nodeServer.once('error', reject);
  });
}
