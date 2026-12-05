import { describe, expect, it } from "vitest";
import { checkFix, distanceM, farAway, parseFix } from "../src/auth/geofence.js";

// A made up house in Livingston, NJ.
const house = { lat: 40.7959, lng: -74.3149, radiusM: 150 };

describe("house location check", () => {
  it("measures distance on the earth's surface", () => {
    // Livingston to Newark is roughly 16 km.
    expect(distanceM(40.7959, -74.3149, 40.7357, -74.1724)).toBeGreaterThan(13_000);
    expect(distanceM(40.7959, -74.3149, 40.7357, -74.1724)).toBeLessThan(17_000);
  });

  it("lets staff in at the house", () => {
    expect(checkFix({ lat: 40.7960, lng: -74.3150, accuracy: 15 }, house)).toEqual({ ok: true });
  });

  it("forgives a little drift from a rough fix inside the house", () => {
    // About 200 m away with 80 m accuracy: within 150 + 80.
    expect(checkFix({ lat: 40.7977, lng: -74.3149, accuracy: 80 }, house).ok).toBe(true);
  });

  it("keeps staff out from home", () => {
    const v = checkFix({ lat: 40.7357, lng: -74.1724, accuracy: 10 }, house);
    expect(v).toMatchObject({ ok: false, reason: "off_site" });
  });

  it("asks for a location when the phone sent none", () => {
    expect(checkFix(null, house)).toEqual({ ok: false, reason: "location_needed" });
  });

  it("refuses a fix too rough to tell", () => {
    expect(checkFix({ lat: 40.7959, lng: -74.3149, accuracy: 900 }, house)).toEqual({ ok: false, reason: "location_unclear" });
  });

  it("reads the header the app sends, and rejects junk", () => {
    expect(parseFix("40.7959,-74.3149,12")).toEqual({ lat: 40.7959, lng: -74.3149, accuracy: 12 });
    expect(parseFix("40.7959,-74.3149")).toBeNull();
    expect(parseFix("abc,1,2")).toBeNull();
    expect(parseFix("95,1,2")).toBeNull();
  });

  it("says how far away in words", () => {
    expect(farAway(340)).toBe("about 340 meters");
    expect(farAway(16_000)).toBe("about 9.9 miles");
  });
});
