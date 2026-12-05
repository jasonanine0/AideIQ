// Ten minutes is plenty for one incident and keeps uploads small on a weak signal.
export const MAX_RECORDING_MS = 10 * 60_000;

export function formatDuration(ms: number): string {
  const total = Math.floor(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}
