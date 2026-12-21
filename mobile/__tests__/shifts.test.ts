import type { Shift } from "../src/api/types";
import { byDay, dayLabel, onNow, shiftHours, shiftRange, splitShift } from "../src/shifts/times";
import { accessNote, whoLabel } from "../src/shifts/who";

// Instants as the API sends them, for a New Jersey wall clock time in December (UTC-5), so the
// tests hold in any time zone the machine is set to.
const local = (date: string, time: string) => new Date(`${date}T${time}:00-05:00`).toISOString();
const shift = (id: string, starts_at: string, ends_at: string): Shift => ({
  id,
  user_id: "u",
  display_name: "Pat Demo",
  residence_id: "h",
  house_name: "Maple House",
  starts_at,
  ends_at,
});

describe("shiftRange", () => {
  // Sent as typed. The API reads them on the house clock.
  it("makes a day shift on the given date", () =>
    expect(shiftRange("2026-12-07", "07:00", "15:00")).toEqual({ starts_at: "2026-12-07T07:00", ends_at: "2026-12-07T15:00" }));

  it("runs an overnight into the next morning", () =>
    expect(shiftRange("2026-12-07", "23:00", "07:00")).toEqual({ starts_at: "2026-12-07T23:00", ends_at: "2026-12-08T07:00" }));

  it("moves to the next month and year when an overnight crosses them", () =>
    expect(shiftRange("2026-12-31", "23:00", "07:00")).toEqual({ starts_at: "2026-12-31T23:00", ends_at: "2027-01-01T07:00" }));

  it("reads the same start and end as a full 24 hours", () =>
    expect(shiftRange("2026-12-07", "08:00", "08:00")).toEqual({ starts_at: "2026-12-07T08:00", ends_at: "2026-12-08T08:00" }));

  it("rejects a bad date or time", () => {
    expect(shiftRange("12/07/2026", "07:00", "15:00")).toEqual({ error: expect.stringMatching(/date/) });
    expect(shiftRange("2026-12-07", "7am", "15:00")).toEqual({ error: expect.stringMatching(/times/) });
  });

  it("splits a saved shift back into what was typed", () =>
    expect(splitShift({ starts_at: local("2026-12-07", "23:00"), ends_at: local("2026-12-08", "07:00") })).toEqual({
      date: "2026-12-07",
      start: "23:00",
      end: "07:00",
    }));
});

describe("shift labels", () => {
  const now = new Date(local("2026-12-07", "12:00"));

  it("says when an overnight ends the next day", () => {
    expect(shiftHours(shift("a", local("2026-12-07", "07:00"), local("2026-12-07", "15:00")))).toBe("7:00 AM to 3:00 PM");
    expect(shiftHours(shift("a", local("2026-12-07", "23:00"), local("2026-12-08", "07:00")))).toBe("11:00 PM to 7:00 AM next day");
  });

  it("names today and tomorrow, then the date", () => {
    expect(dayLabel(local("2026-12-07", "15:00"), now)).toBe("Today");
    expect(dayLabel(local("2026-12-08", "07:00"), now)).toBe("Tomorrow");
    expect(dayLabel(local("2026-12-10", "07:00"), now)).toBe("Thu, Dec 10");
  });

  it("knows who is on now", () => {
    expect(onNow(shift("a", local("2026-12-07", "07:00"), local("2026-12-07", "15:00")), now)).toBe(true);
    expect(onNow(shift("a", local("2026-12-07", "15:00"), local("2026-12-07", "23:00")), now)).toBe(false);
  });

  it("groups by day and files last night's shift still running under Today", () => {
    const groups = byDay(
      [
        shift("overnight", local("2026-12-06", "23:00"), local("2026-12-07", "13:00")),
        shift("day", local("2026-12-07", "07:00"), local("2026-12-07", "15:00")),
        shift("evening", local("2026-12-07", "15:00"), local("2026-12-07", "23:00")),
        shift("tomorrow", local("2026-12-08", "07:00"), local("2026-12-08", "15:00")),
      ],
      now,
    );
    expect(groups.map((g) => [g.day, g.shifts.map((s) => s.id)])).toEqual([
      ["Today", ["overnight", "day", "evening"]],
      ["Tomorrow", ["tomorrow"]],
    ]);
  });
});

describe("who a shift is for", () => {
  const own = { id: "a", display_name: "Pat Demo", home_house: null };
  const visitor = { id: "b", display_name: "Lee Demo", home_house: "Birch House" };

  it("names a visiting staff member's home house, and leaves the house's own staff plain", () => {
    expect(whoLabel(own)).toBe("Pat Demo");
    expect(whoLabel(visitor)).toBe("Lee Demo (Birch House)");
  });

  it("says a visitor's shift opens this house only", () => {
    expect(accessNote(own, "Maple House")).toBe(" Pat Demo can only use AideIQ during their shifts.");
    expect(accessNote(visitor, "Maple House")).toBe(
      " Lee Demo can only use AideIQ at Maple House during shifts here. Their shifts at Birch House are set there.",
    );
    expect(accessNote(undefined, "Maple House")).toBe("");
  });
});
