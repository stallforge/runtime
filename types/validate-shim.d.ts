export function validateManifestText(text: string): {
  ok: boolean;
  errors: string[];
  manifest?: any;
  details?: any;
};
export const SLOTS: { slots: any[] };
export const MIGRATION_TIMEOUTS: {
  lock: { default: number; max: number };
  statement: { default: number; max: number };
};
