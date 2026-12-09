import type { Level, Report, WaitingSummary } from "../api/types";

// How often the review list asks the server whether anything new has been sent.
export const CHECK_EVERY_MS = 60_000;

export type SuggestionStyle = { label: string; tone: "danger" | "warning" | "brand" };

// A+ and A both mean phoning DDD right away, so they have to stand out from a B in a busy list.
export function suggestionStyle(level: Level | null): SuggestionStyle | null {
  if (level === "A+") return { label: "Suggested A+", tone: "danger" };
  if (level === "A") return { label: "Suggested A", tone: "warning" };
  if (level === "B") return { label: "Suggested B", tone: "brand" };
  return null;
}

const ms = (iso: string | null) => (iso ? new Date(iso).getTime() : null);

// True when the server's count no longer matches the waiting list on screen, so the full list
// is worth fetching again. Comparing the latest send time as well catches one report sent back
// and another sent in the same minute, which leaves the count unchanged.
export function isStale(summary: WaitingSummary, waiting: Report[]): boolean {
  if (summary.waiting !== waiting.length) return true;
  const latest = waiting.reduce<number | null>((max, r) => {
    const at = ms(r.submitted_at);
    return at !== null && (max === null || at > max) ? at : max;
  }, null);
  return ms(summary.latest_submitted_at) !== latest;
}

// Waiting reports the supervisor hasn't had on screen or opened yet.
export function newReports(seen: ReadonlySet<string>, waiting: Report[]): Set<string> {
  return new Set(waiting.filter((r) => !seen.has(r.id)).map((r) => r.id));
}

// The browser tab shows the count, so a supervisor working in another tab still sees it.
export function tabTitle(waiting: number): string {
  return waiting > 0 ? `(${waiting}) Reports to review · AideIQ` : "Reports to review · AideIQ";
}
