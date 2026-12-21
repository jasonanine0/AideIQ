// Every house is in New Jersey, so the app reads and shows times on a New Jersey clock, whatever
// zone the phone is set to. A phone left on another zone after a trip, or a borrowed one, would
// otherwise move every time by hours. Times are sent to the API as typed, "2026-12-21T14:30" with
// no zone, and only the API turns them into instants. Same zone as api/src/houseTime.ts.
export const HOUSE_TIME_ZONE = "America/New_York";

export type Wall = { date: string; time: string };

const clock = new Intl.DateTimeFormat("en-US", {
  timeZone: HOUSE_TIME_ZONE, hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
});

// The date and time a house clock shows at an instant.
export function onHouseClock(at: Date = new Date()): Wall {
  const parts = clock.formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  // Some engines write midnight as 24 even with h23.
  const hour = get("hour") === "24" ? "00" : get("hour");
  return { date: `${get("year")}-${get("month")}-${get("day")}`, time: `${hour}:${get("minute")}` };
}

// A date a number of days on, by the calendar alone, so a clock change can't shift it.
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

// What the app sends for a typed date and time.
export const typed = (date: string, time: string) => `${date}T${time}`;

const TYPED = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/;

// The house date and time of a value from the API (an instant) or one typed on this phone and
// not saved yet (no zone), so both show the same way.
export function wallOf(value: string): Wall {
  const t = TYPED.exec(value);
  return t ? { date: t[1]!, time: t[2]! } : onHouseClock(new Date(value));
}

// For comparing and sorting: minutes since 1970 as if the house clock were UTC. Close enough for
// day labels and the 24 hour check on the phone; the API makes the real instant.
export const wallMinutes = (w: Wall) => Date.parse(`${w.date}T${w.time}:00Z`) / 60_000;

// Formats a house date and time without letting the phone's zone in.
export function formatWall(w: Wall, options: Intl.DateTimeFormatOptions): string {
  return new Date(`${w.date}T${w.time}:00Z`).toLocaleString("en-US", { ...options, timeZone: "UTC" });
}
