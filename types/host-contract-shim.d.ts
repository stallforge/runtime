export function resolveLimits(partial?: {
  timeoutMs?: number;
  blockMs?: number;
  breakerThreshold?: number;
  disposeMs?: number;
}): {
  timeoutMs: number;
  blockMs: number;
  breakerThreshold: number;
  disposeMs: number;
};
export function normalizeRouteAnswer(answer: unknown): unknown;

export function createGuard(options: any): any;
