import type { FieldKey, ReportFields } from "../api/types";
import { wallOf } from "../houseTime";

// Only what changed goes to the server. Cleared answers are sent as null.
export function diff(server: ReportFields, local: ReportFields): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const keys = new Set([...Object.keys(server), ...Object.keys(local)]) as Set<FieldKey>;
  for (const k of keys) {
    const a = server[k];
    const b = local[k];
    if (!sameAnswer(k, a, b)) out[k] = b === undefined || b === "" ? null : b;
  }
  return out;
}

// The phone sends a time as typed and the API answers with the instant it stored. Both mean the
// same minute on the house clock, so the time isn't sent again on every save.
function sameAnswer(k: FieldKey, a: unknown, b: unknown): boolean {
  if (k === "guardian_notified_at" && typeof a === "string" && typeof b === "string") {
    const [x, y] = [wallOf(a), wallOf(b)];
    return x.date === y.date && x.time === y.time;
  }
  return JSON.stringify(a) === JSON.stringify(b);
}
