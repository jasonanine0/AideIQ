import type { Shift } from "../api/types";
import { isDate, isTime, localDate, localTime } from "../report/questions";

// The usual DSP shifts in a group home, so most shifts are one tap.
export const COMMON_SHIFTS = [
  { label: "7 to 3", start: "07:00", end: "15:00" },
  { label: "3 to 11", start: "15:00", end: "23:00" },
  { label: "11 to 7", start: "23:00", end: "07:00" },
];

// Same limit as the API, checked here too so the supervisor hears about it before saving.
const MAX_HOURS = 24;

export type Range = { starts_at: string; ends_at: string };

// A start date with start and end times on the wall clock. An end at or before the start
// means the shift runs past midnight, so 23:00 to 07:00 ends the next morning.
export function shiftRange(date: string, start: string, end: string): Range | { error: string } {
  if (!isDate(date)) return { error: "Use a date like 2026-12-07." };
  if (!isTime(start) || !isTime(end)) return { error: "Use times like 07:00 or 15:00." };
  const from = new Date(`${date}T${start}:00`);
  const to = new Date(`${date}T${end}:00`);
  if (to <= from) to.setDate(to.getDate() + 1);
  if (to.getTime() - from.getTime() > MAX_HOURS * 3_600_000) return { error: `A shift can be at most ${MAX_HOURS} hours.` };
  return { starts_at: from.toISOString(), ends_at: to.toISOString() };
}

// The other way round, for editing a saved shift.
export function splitShift(s: Pick<Shift, "starts_at" | "ends_at">) {
  const from = new Date(s.starts_at);
  const to = new Date(s.ends_at);
  return { date: localDate(from), start: localTime(from), end: localTime(to) };
}

const clock = (d: Date) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

// "7:00 AM to 3:00 PM", or "11:00 PM to 7:00 AM next day" for an overnight.
export function shiftHours(s: Pick<Shift, "starts_at" | "ends_at">): string {
  const from = new Date(s.starts_at);
  const to = new Date(s.ends_at);
  const nextDay = localDate(to) !== localDate(from) ? " next day" : "";
  return `${clock(from)} to ${clock(to)}${nextDay}`;
}

// "Today", "Tomorrow", or "Wed, Dec 9" for the day a shift starts.
export function dayLabel(iso: string, now = new Date()): string {
  const day = localDate(new Date(iso));
  if (day === localDate(now)) return "Today";
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (day === localDate(tomorrow)) return "Tomorrow";
  return new Date(iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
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
