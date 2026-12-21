import type { Shift } from "../api/types";
import { addDays, formatWall, onHouseClock, typed, wallMinutes, wallOf } from "../houseTime";
import { isDate, isTime } from "../report/questions";

// The usual DSP shifts in a group home, so most shifts are one tap.
export const COMMON_SHIFTS = [
  { label: "7 to 3", start: "07:00", end: "15:00" },
  { label: "3 to 11", start: "15:00", end: "23:00" },
  { label: "11 to 7", start: "23:00", end: "07:00" },
];

// Same limit as the API, checked here too so the supervisor hears about it before saving.
const MAX_HOURS = 24;

export type Range = { starts_at: string; ends_at: string };

// A start date with start and end times on the house clock, sent as typed for the API to read.
// An end at or before the start means the shift runs past midnight, so 23:00 to 07:00 ends the
// next morning, and the end goes with the next day's date.
export function shiftRange(date: string, start: string, end: string): Range | { error: string } {
  if (!isDate(date)) return { error: "Use a date like 2026-12-07." };
  if (!isTime(start) || !isTime(end)) return { error: "Use times like 07:00 or 15:00." };
  const endDate = end <= start ? addDays(date, 1) : date;
  // Counted on the wall clock, so a night the clocks change can be an hour out. The API checks the
  // real length and has the last word.
  const minutes = wallMinutes({ date: endDate, time: end }) - wallMinutes({ date, time: start });
  if (minutes > MAX_HOURS * 60) return { error: `A shift can be at most ${MAX_HOURS} hours.` };
  return { starts_at: typed(date, start), ends_at: typed(endDate, end) };
}

// The other way round, for editing a saved shift.
export function splitShift(s: Pick<Shift, "starts_at" | "ends_at">) {
  const from = wallOf(s.starts_at);
  return { date: from.date, start: from.time, end: wallOf(s.ends_at).time };
}

const clock = (value: string) => formatWall(wallOf(value), { hour: "numeric", minute: "2-digit" });

// "7:00 AM to 3:00 PM", or "11:00 PM to 7:00 AM next day" for an overnight.
export function shiftHours(s: Pick<Shift, "starts_at" | "ends_at">): string {
  const nextDay = wallOf(s.ends_at).date !== wallOf(s.starts_at).date ? " next day" : "";
  return `${clock(s.starts_at)} to ${clock(s.ends_at)}${nextDay}`;
}

// "Today", "Tomorrow", or "Wed, Dec 9" for the day a shift starts, at the house.
export function dayLabel(iso: string, now = new Date()): string {
  const day = wallOf(iso);
  const today = onHouseClock(now).date;
  if (day.date === today) return "Today";
  if (day.date === addDays(today, 1)) return "Tomorrow";
  return formatWall(day, { weekday: "short", month: "short", day: "numeric" });
}

export const onNow = (s: Pick<Shift, "starts_at" | "ends_at">, now = new Date()) =>
  new Date(s.starts_at) <= now && now < new Date(s.ends_at);

// Shifts grouped by the day they start, keeping the API's soonest first order.
export function byDay(shifts: Shift[], now = new Date()): { day: string; shifts: Shift[] }[] {
  const groups: { day: string; shifts: Shift[] }[] = [];
  for (const s of shifts) {
    // A shift under way belongs under Today even if it started last night.
    const day = onNow(s, now) ? "Today" : dayLabel(s.starts_at, now);
    const last = groups[groups.length - 1];
    if (last?.day === day) last.shifts.push(s);
    else groups.push({ day, shifts: [s] });
  }
  return groups;
}
