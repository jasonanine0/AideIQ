import { describe, expect, it } from "vitest";
import { fieldChanges, sendsFrom, type Version } from "../src/reports/history.js";

const at = (minute: number) => new Date(Date.UTC(2026, 10, 4, 15, minute));
const version = (kind: Version["kind"], minute: number, fields: Version["fields"], extra: Partial<Version> = {}): Version => ({
  kind, by: kind === "sent" ? "staff" : "supervisor", at: at(minute), fields, transcript: null, reason: kind === "returned" ? "Fix it." : null, ...extra,
});

describe("fieldChanges", () => {
  it("lists changed answers in the form's order, with null for a missing side", () => {
    expect(fieldChanges({ description: "Fell.", location: "Hall" }, { location: "Kitchen", injury_occurred: false })).toEqual([
      { field: "location", before: "Hall", after: "Kitchen" },
      { field: "description", before: "Fell.", after: null },
      { field: "injury_occurred", before: null, after: false },
    ]);
  });

  it("compares lists by value", () => {
    expect(fieldChanges({ witnesses: ["Staff Two"] }, { witnesses: ["Staff Two"] })).toEqual([]);
    expect(fieldChanges({ witnesses: ["Staff Two"] }, { witnesses: ["Staff Two", "Nurse"] })).toHaveLength(1);
  });
});

describe("sendsFrom", () => {
  it("compares each send with the send back before it, not the send before that", () => {
    const sends = sendsFrom([
      version("sent", 0, { location: "Hall" }),
      // The supervisor added the code while reviewing; it is in the send back's copy.
      version("returned", 10, { location: "Hall", ddd_code: "IN216" }, { reason: "Which hall?" }),
      version("sent", 20, { location: "Upstairs hall", ddd_code: "IN216" }),
    ]);
    expect(sends).toEqual([
      { number: 1, sent_at: at(0), sent_by: "staff", sent_back: null, changed: [], transcript_changed: false },
      {
        number: 2, sent_at: at(20), sent_by: "staff",
        sent_back: { at: at(10), by: "supervisor", reason: "Which hall?" },
        changed: [{ field: "location", before: "Hall", after: "Upstairs hall" }],
        transcript_changed: false,
      },
    ]);
  });

  it("notices a new recording", () => {
    const sends = sendsFrom([
      version("sent", 0, {}, { transcript: "First." }),
      version("returned", 5, {}, { transcript: "First." }),
      version("sent", 9, {}, { transcript: "First.\n\nSecond." }),
    ]);
    expect(sends[1]!.transcript_changed).toBe(true);
  });

  it("leaves out a send back that staff haven't answered yet", () => {
    expect(sendsFrom([version("sent", 0, {}), version("returned", 5, {})])).toHaveLength(1);
  });
});
