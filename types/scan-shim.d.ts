export function scan(
  text: string,
  options?: { capabilities?: string[]; allowRelative?: boolean; profile?: string },
): {
  ok: boolean;
  errors: { line: number; column: number; rule: string; message: string }[];
  warnings: { line: number; column: number; rule: string; message: string }[];
  used_capabilities: string[];
  imports: string[];
};
export function formatFinding(finding: unknown, source?: string): string;
