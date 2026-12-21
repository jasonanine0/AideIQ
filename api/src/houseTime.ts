import { z } from "zod";

// Every house is in New Jersey, so a time someone types means the time on a New Jersey wall
// clock, whatever time zone their phone happens to be set to. The phone sends what was typed and
// the API alone turns it into an instant, here. mobile/src/houseTime.ts names the same zone.
export const HOUSE_TIME_ZONE = "America/New_York";

const clock = new Intl.DateTimeFormat("en-US", {
  timeZone: HOUSE_TIME_ZONE, hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
});

// The date and time a house clock shows at an instant, as "YYYY-MM-DD" and "HH:MM".
export function onHouseClock(at: Date): { date: string; time: string } {
  const parts = clock.formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return { date: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}` };
}

const offsetAt = (at: Date) => {
  const { date, time } = onHouseClock(at);
  return Date.parse(`${date}T${time}:00Z`) - Math.floor(at.getTime() / 60_000) * 60_000;
};

// The instant a house clock shows this date and time. Guessing with the offset at the wall time
// read as UTC can be an hour out near a clock change, so the guess is checked once more with the
// offset at the guess. When clocks go back, 1:30 happens twice and the first (daylight) one is
// used. When they go forward, 2:30 never happens and the result is null.
export function houseInstant(date: string, time: string): Date | null {
  const guesses = candidates(date, time);
  for (const at of guesses) {
    const shown = onHouseClock(new Date(at));
    if (shown.date === date && shown.time === time) return new Date(at);
  }
  return null;
}

// Like houseInstant, but a time in the skipped hour is read an hour on (2:30 becomes 3:30), which
// is what the clock on the wall said at that moment. For answers that must always land somewhere,
// like when an incident happened, so the guardian deadline still runs.
export function houseInstantOrLater(date: string, time: string): Date {
  const exact = houseInstant(date, time);
  if (exact) return exact;
  const guesses = candidates(date, time);
  if (guesses.length === 0) throw new RangeError(`not a date and time: ${date} ${time}`);
  return new Date(guesses[guesses.length - 1]!);
}

function candidates(date: string, time: string): number[] {
  const wall = Date.parse(`${date}T${time}:00Z`);
  if (Number.isNaN(wall)) return [];
  const first = wall - offsetAt(new Date(wall));
  const second = wall - offsetAt(new Date(first));
  return [Math.min(first, second), Math.max(first, second)];
}

const TYPED = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)$/;

// A time sent the way it was typed, "2026-12-21T14:30" with no zone, read on the house clock and
// stored as a UTC instant. An instant with a zone ("...Z" or "+05:00") is taken as it is, so
// older apps and anything already converted keep working. Times the clock skips are refused
// rather than moved, since a report or a shift should say what the person meant.
export function typedOrInstant(withOffset: boolean) {
  const instant = z.iso.datetime({ offset: withOffset });
  return z.string().transform((value, ctx) => {
    const typed = TYPED.exec(value);
    if (!typed) {
      if (instant.safeParse(value).success) return value;
      ctx.addIssue({ code: "custom", message: "use a date and time like 2026-12-21T14:30" });
      return z.NEVER;
    }
    const [, date, hour, minute] = typed;
    const at = z.iso.date().safeParse(date).success ? houseInstant(date!, `${hour}:${minute}`) : null;
    if (!at) {
      ctx.addIssue({ code: "custom", message: "that time doesn't exist on a New Jersey clock" });
      return z.NEVER;
    }
    return at.toISOString();
  });
}
