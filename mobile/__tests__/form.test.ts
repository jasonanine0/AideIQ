import { formatDuration } from "../src/report/duration";
import { diff } from "../src/report/diff";
import { typed, wallOf } from "../src/houseTime";
import { guardianWarning, normalizeTime, stillNeeded } from "../src/report/questions";

describe("normalizeTime", () => {
  it.each([
    ["14:30", "14:30"],
    ["1430", "14:30"],
    ["230", "02:30"],
    ["2:30", "02:30"],
    ["9:05", "09:05"],
  ])("reads %s as %s", (raw, out) => expect(normalizeTime(raw)).toBe(out));

  it.each(["25:00", "12:60", "abc", "1", "12345"])("rejects %s", (raw) => expect(normalizeTime(raw)).toBeNull());
});

describe("stillNeeded", () => {
  const complete = {
    incident_date: "2026-11-04",
    incident_time: "14:30",
    location: "Kitchen",
    incident_type: "Injury",
    description: "Slipped",
    actions_taken: "First aid",
    injury_occurred: false,
    medical_attention: false,
  };

  it("is empty for a complete report", () => expect(stillNeeded(complete)).toEqual([]));

  it("treats false as an answer, not a gap", () => expect(stillNeeded({ ...complete, medical_attention: false })).toEqual([]));

  it("asks for injury details only when someone was hurt", () =>
    expect(stillNeeded({ ...complete, injury_occurred: true })).toEqual(["injury_level", "injury_description"]));

  it("treats an empty string as unanswered", () => expect(stillNeeded({ ...complete, location: "" })).toEqual(["location"]));
});

describe("guardian time", () => {
  it("round trips a typed date and time", () => expect(wallOf(typed("2026-11-04", "15:10"))).toEqual({ date: "2026-11-04", time: "15:10" }));

  it("reads a saved instant on the house clock", () =>
    expect(wallOf("2026-11-04T20:10:00.000Z")).toEqual({ date: "2026-11-04", time: "15:10" }));
});

describe("diff", () => {
  it("sends only changed answers", () =>
    expect(diff({ location: "Kitchen", called_911: false }, { location: "Hall", called_911: false })).toEqual({ location: "Hall" }));

  it("sends null for a cleared answer", () => expect(diff({ location: "Kitchen" }, { location: "" })).toEqual({ location: null }));

  it("sends nothing when nothing changed", () => expect(diff({ injury_occurred: true }, { injury_occurred: true })).toEqual({}));
});

describe("formatDuration", () => {
  it.each([
    [0, "0:00"],
    [9_400, "0:09"],
    [65_000, "1:05"],
    [600_000, "10:00"],
  ])("shows %d ms as %s", (ms, out) => expect(formatDuration(ms)).toBe(out));
});

describe("guardianWarning", () => {
  it("shows one overdue message, not two that disagree", () => {
    const both = ["guardian_not_yet_notified", "guardian_notice_over_2_hours"] as const;
    expect(guardianWarning([...both], "supervisor")).toMatch(/No guardian call is recorded and the 2 hour limit has passed/);
    expect(guardianWarning([...both], "staff")).toMatch(/Call them now/);
  });

  it("is quiet when there is nothing to warn about", () => expect(guardianWarning([], "staff")).toBeNull());

  it("tells staff and supervisors different next steps", () => {
    expect(guardianWarning(["guardian_notice_over_2_hours"], "staff")).toMatch(/Say why/);
    expect(guardianWarning(["guardian_notice_over_2_hours"], "supervisor")).toMatch(/Check that the report says why/);
  });
});
