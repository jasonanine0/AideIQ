/**
 * @jest-environment ./test-support/phoneZoneEnvironment.js
 */
import { fireEvent, render, screen } from "@testing-library/react-native";
import { diff } from "../src/report/diff";
import { formatWhen, localDate, localTime, yesterday } from "../src/report/questions";
import { WhenInput } from "../src/report/WhenInput";
import { dayLabel, shiftHours, shiftRange, splitShift } from "../src/shifts/times";

// lucide ships ES modules only, which jest won't load. Icons don't matter to these tests.
jest.mock("lucide-react-native", () => new Proxy({}, { get: (_, name) => (name === "__esModule" ? false : () => null) }));

// A phone set to another time zone, after a trip or because it was bought elsewhere, must still
// read, show and send times as they are on the house clock in New Jersey. Each zone below runs the
// same checks. 03:15 UTC on 22 December is 22:15 on the 21st in New Jersey, but already the 22nd
// in Kolkata and still the afternoon in Los Angeles.
const NOW = new Date("2026-12-22T03:15:00Z");
const zones: [string, number][] = [
  ["America/Los_Angeles", 480],
  ["Asia/Kolkata", -330],
  ["UTC", 0],
  ["America/New_York", 300],
];

declare function setPhoneZone(zone: string): void;

describe.each(zones)("a phone set to %s", (zone, offset) => {
  beforeAll(() => setPhoneZone(zone));
  beforeEach(() => jest.useFakeTimers({ now: NOW }));
  afterEach(() => jest.useRealTimers());

  it("really is on that zone", () => expect(new Date().getTimezoneOffset()).toBe(offset));

  it("says today, yesterday and now as the house clock does", () => {
    expect(localDate()).toBe("2026-12-21");
    expect(localTime()).toBe("22:15");
    expect(yesterday()).toBe("2026-12-20");
  });

  it("puts the house's time in when Now is tapped", async () => {
    const onChange = jest.fn();
    await render(<WhenInput dateLabel="What day?" timeLabel="What time?" onChange={onChange} />);
    fireEvent.press(screen.getByLabelText("Use the time right now"));
    expect(onChange).toHaveBeenCalledWith({ date: "2026-12-21", time: "22:15" });
  });

  it("sends a shift as typed, for the API to read on the house clock", () => {
    expect(shiftRange("2026-12-21", "23:00", "07:00")).toEqual({ starts_at: "2026-12-21T23:00", ends_at: "2026-12-22T07:00" });
  });

  it("shows a saved shift in house hours", () => {
    // 23:00 to 07:00 in New Jersey, as the API sends it back.
    const saved = { starts_at: "2026-12-22T04:00:00.000Z", ends_at: "2026-12-22T12:00:00.000Z" };
    expect(splitShift(saved)).toEqual({ date: "2026-12-21", start: "23:00", end: "07:00" });
    expect(shiftHours(saved)).toBe("11:00 PM to 7:00 AM next day");
    expect(dayLabel(saved.starts_at, NOW)).toBe("Today");
    expect(dayLabel("2026-12-22T12:00:00.000Z", NOW)).toBe("Tomorrow");
  });

  it("shows a typed time and the instant the API stored for it the same way", () => {
    expect(formatWhen("2026-11-04T20:10:00.000Z")).toBe("Nov 4, 3:10 PM");
    expect(formatWhen("2026-11-04T15:10")).toBe("Nov 4, 3:10 PM");
  });

  it("doesn't send a typed guardian time again once the API has stored it", () => {
    expect(diff({ guardian_notified_at: "2026-11-04T20:10:00.000Z" }, { guardian_notified_at: "2026-11-04T15:10" })).toEqual({});
    expect(diff({ guardian_notified_at: "2026-11-04T20:10:00.000Z" }, { guardian_notified_at: "2026-11-04T15:20" })).toEqual({
      guardian_notified_at: "2026-11-04T15:20",
    });
  });
});
