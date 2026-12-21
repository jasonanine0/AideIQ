import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { houseInstant, houseInstantOrLater, onHouseClock, typedOrInstant } from "../src/houseTime.js";

// The server's own zone must not matter: a typed time means New Jersey either way. Run the whole
// file on a server clock set half a world away to prove it.
const serverZone = process.env.TZ;
beforeAll(() => {
  process.env.TZ = "Pacific/Auckland";
});
afterAll(() => {
  if (serverZone === undefined) delete process.env.TZ;
  else process.env.TZ = serverZone;
});

const iso = (d: Date | null) => d?.toISOString() ?? null;

describe("house clock", () => {
  it("is really running on another zone for these tests", () => {
    expect(new Date("2026-07-01T00:00:00Z").getTimezoneOffset()).toBe(-720);
  });

  it("reads a typed time as New Jersey time, summer and winter", () => {
    expect(iso(houseInstant("2026-07-01", "14:30"))).toBe("2026-07-01T18:30:00.000Z");
    expect(iso(houseInstant("2026-12-01", "14:30"))).toBe("2026-12-01T19:30:00.000Z");
  });

  it("gets the hours either side of a clock change right", () => {
    // Clocks go forward at 2:00 on 2026-03-08 and back at 2:00 on 2026-11-01.
    expect(iso(houseInstant("2026-03-08", "01:59"))).toBe("2026-03-08T06:59:00.000Z");
    expect(iso(houseInstant("2026-03-08", "03:00"))).toBe("2026-03-08T07:00:00.000Z");
    expect(iso(houseInstant("2026-11-01", "00:30"))).toBe("2026-11-01T04:30:00.000Z");
    expect(iso(houseInstant("2026-11-01", "02:30"))).toBe("2026-11-01T07:30:00.000Z");
  });

  it("takes the first 1:30 when the clocks go back, since it happens twice", () => {
    expect(iso(houseInstant("2026-11-01", "01:30"))).toBe("2026-11-01T05:30:00.000Z");
  });

  it("has no instant for a time the clocks skip, unless asked to read it an hour on", () => {
    expect(houseInstant("2026-03-08", "02:30")).toBeNull();
    expect(iso(houseInstantOrLater("2026-03-08", "02:30"))).toBe("2026-03-08T07:30:00.000Z");
    expect(onHouseClock(houseInstantOrLater("2026-03-08", "02:30"))).toEqual({ date: "2026-03-08", time: "03:30" });
  });

  it("reads the house clock back from an instant", () => {
    expect(onHouseClock(new Date("2026-12-22T03:15:00Z"))).toEqual({ date: "2026-12-21", time: "22:15" });
    expect(onHouseClock(new Date("2026-12-22T05:00:00Z"))).toEqual({ date: "2026-12-22", time: "00:00" });
  });
});

describe("a time as sent by the phone", () => {
  const instantOnly = typedOrInstant(false);
  const withOffset = typedOrInstant(true);

  it("turns a typed time into a UTC instant", () => {
    expect(instantOnly.parse("2026-12-21T14:30")).toBe("2026-12-21T19:30:00.000Z");
    expect(withOffset.parse("2026-07-04T23:00")).toBe("2026-07-05T03:00:00.000Z");
  });

  it("keeps an instant that already says its zone", () => {
    expect(instantOnly.parse("2026-11-04T20:00:00Z")).toBe("2026-11-04T20:00:00Z");
    expect(withOffset.parse("2026-11-04T15:00:00-05:00")).toBe("2026-11-04T15:00:00-05:00");
    expect(instantOnly.safeParse("2026-11-04T15:00:00-05:00").success).toBe(false);
  });

  it("refuses a skipped time, an impossible date and anything else", () => {
    const message = (s: z.ZodType, v: string) => s.safeParse(v).error?.issues[0]?.message;
    expect(message(instantOnly, "2026-03-08T02:30")).toBe("that time doesn't exist on a New Jersey clock");
    expect(message(instantOnly, "2026-02-30T10:00")).toBe("that time doesn't exist on a New Jersey clock");
    expect(message(instantOnly, "2026-12-21T24:00")).toMatch(/like 2026-12-21T14:30/);
    expect(message(instantOnly, "yesterday at 3")).toMatch(/like 2026-12-21T14:30/);
  });
});
