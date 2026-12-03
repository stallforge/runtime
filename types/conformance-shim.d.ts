export const dataBackendCases: ReadonlyArray<{
  id: string;
  run: (h: unknown) => unknown | Promise<unknown>;
}>;
