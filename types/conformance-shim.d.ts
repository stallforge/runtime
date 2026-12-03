export const dataBackendCases: ReadonlyArray<{
  id: string;
  run: (backend: unknown, assert: unknown) => unknown | Promise<unknown>;
}>;
