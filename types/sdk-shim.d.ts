export const SDK_VERSION: string;
export function assertPlain(value: unknown, path?: string): void;
export function buildFacade(input: {
  manifest: any;
  transport: any;
  onDenied: (denial: { capability: string; method: string }) => void;
}): Record<string, Record<string, (...args: any[]) => Promise<any>>>;
export function createLoopbackTransport(host: {
  invoke: (plugin: string, qualified: string, args: unknown) => Promise<unknown>;
}): { call: (plugin: string, qualified: string, args: unknown) => Promise<unknown> };

export const METHODS: Record<string, string>;
