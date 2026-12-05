import type { FieldKey, ReportFields } from "../api/types";

// Only what changed goes to the server. Cleared answers are sent as null.
export function diff(server: ReportFields, local: ReportFields): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const keys = new Set([...Object.keys(server), ...Object.keys(local)]) as Set<FieldKey>;
  for (const k of keys) {
    const a = server[k];
    const b = local[k];
    if (JSON.stringify(a) !== JSON.stringify(b)) out[k] = b === undefined || b === "" ? null : b;
  }
  return out;
}
