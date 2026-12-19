import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { INCIDENT_TYPES } from "../src/reports/fields.js";
import { summaryOf } from "../src/reports/summary.js";

describe("plain summary of a report", () => {
  it("keeps a type from the list, the date and a real code", () => {
    expect(summaryOf({ incident_type: "Walk away", incident_date: "2026-12-01", ddd_code: "WK320", description: "Left the house." })).toEqual({
      incident_type: "Walk away", incident_date: "2026-12-01", ddd_code: "WK320",
    });
  });

  it("is empty for an empty draft", () => {
    expect(summaryOf({})).toEqual({ incident_type: null, incident_date: null, ddd_code: null });
  });

  it("counts any other type as Other, so free text never reaches a plain column", () => {
    for (const typed of ["Fall", "injury", "Injury ", "J. Smith hit staff"]) expect(summaryOf({ incident_type: typed }).incident_type).toBe("Other");
  });

  it("drops a code that isn't on the Circular #14 list and a date that isn't real", () => {
    expect(summaryOf({ ddd_code: "MD101", incident_date: "2026-02-30" })).toMatchObject({ ddd_code: null, incident_date: null });
  });

  it("uses the same type list the app's picker shows", () => {
    const app = readFileSync(new URL("../../mobile/src/report/questions.ts", import.meta.url), "utf8");
    const list = app.match(/export const INCIDENT_TYPES = \[([\s\S]*?)\] as const;/)![1]!;
    const inApp = [...list.matchAll(/"([^"]+)"/g)].map(([, t]) => t);
    expect(inApp).toEqual([...INCIDENT_TYPES]);
  });
});
