// POST /webhooks/<plugin>/<name>: public by design (the provider cannot sign in); the plugin handler verifies the signature.
// The body is kept byte for byte. The answer never repeats a plugin message, so an unauthenticated caller learns nothing
// about installed plugins beyond a 404 versus a 503.
import { createRateLimiter } from '../auth/rate-limit.mjs';
import { HttpError } from '../http/errors.mjs';
import { defineRoute, STAGES } from '../http/route.mjs';
import { isListed } from './errors.mjs';

export function createWebhookRoutes(getHost, { limiter = createRateLimiter({ max: 300, windowMs: 60_000 }) } = {}) {
  return [
    defineRoute({
      method: 'POST',
      path: '/webhooks/:plugin/:name',
      stages: STAGES.filter((stage) => stage !== 'setup'),
      policy: { public: true, reason: 'webhook: signed provider calls are verified by the plugin handler' },
      idempotency: 'none',
      bodyMode: 'raw',
      maxBodyBytes: 1_048_576,
      handler: async (ctx) => {
        const { plugin, name } = ctx.params;
        if (!limiter.hit(`${ctx.ip}|${plugin}`).allowed)
          throw new HttpError('rate_limited', 'Too many webhook calls.', { headers: { 'retry-after': '60' } });
        let answer;
        try {
          answer = await getHost().webhooks.deliver(plugin, name, {
            headers: ctx.headers,
            body: ctx.rawBody ?? Buffer.alloc(0),
          });
        } catch (error) {
          const err = /** @type {{ code?: string, message?: string }} */ (error);
          if (err?.code === 'unknown_plugin' || err?.code === 'not_found')
            throw new HttpError('not_found', 'No such webhook.');
          if (err?.code === 'unavailable')
            throw new HttpError('unavailable', 'The webhook receiver is not available.', {
              headers: { 'retry-after': '30' },
            });
          throw new HttpError(
            isListed(err?.code) && err.code !== 'internal_error' ? /** @type {string} */ (err.code) : 'handler_failed',
            'The webhook could not be handled.',
          );
        }
        return {
          status: answer.status,
          headers: { 'content-type': 'text/plain; charset=utf-8' },
          text: answer.body_text,
        };
      },
    }),
  ];
}

export const routes = createWebhookRoutes(() => {
  throw new Error('the webhook route is not bound to a host');
});
