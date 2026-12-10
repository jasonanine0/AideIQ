import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DDD_CODES, dddCode } from "../src/reports/dddCodes.js";
import { INCIDENT_LEVELS, ReportFields, missingForApproval } from "../src/reports/fields.js";

const READY = {
  incident_date: "2026-11-04", incident_time: "14:30", location: "Living room", incident_type: "Injury",
  description: "Fell.", actions_taken: "Checked her.", injury_occurred: false, medical_attention: false,
  guardian_notified_at: "2026-11-04T20:00:00Z", guardian_notified_by: "phone" as const,
};

describe("Circular #14 code list", () => {
  it("has each code once, in the circular's format, with a community level and a label", () => {
    expect(new Set(DDD_CODES.map((c) => c.code)).size).toBe(DDD_CODES.length);
    for (const c of DDD_CODES) {
      expect(c.code).toMatch(/^[A-Z]{2}\d{3}$/);
      expect(INCIDENT_LEVELS).toContain(c.level);
      expect(c.label.length).toBeGreaterThan(5);
    }
  });

  it("matches the codes and levels in Appendix C that were checked by hand", () => {
    expect(DDD_CODES).toHaveLength(81);
    const spot = { IN216: "A", IN214: "B", AB116: "A+", DL010: "A", DT210: "A+", OP745: "B", WK410: "A+", EE110: "B" };
    for (const [code, level] of Object.entries(spot)) expect(dddCode(code)?.level).toBe(level);
  });

  it("leaves out the developmental center codes", () => {
    for (const code of ["AB111", "AS112", "CN110", "PS010", "RE110", "OP911", "EE100"]) expect(dddCode(code)).toBeUndefined();
  });

  it("is the same list the app's picker shows", () => {
    const app = readFileSync(new URL("../../mobile/src/review/dddCodes.ts", import.meta.url), "utf8");
    const entry = /\{ code: "(\w+)", level: "([AB+]+)", heading: "([^"]+)", label: "([^"]+)" \}/g;
    const inApp = [...app.matchAll(entry)].map(([, code, level, heading, label]) => ({ code, level, heading, label }));
    expect(inApp).toEqual(DDD_CODES);
  });
});

describe("DDD code on a report", () => {
  it("accepts a code from the list and refuses anything else", () => {
    expect(ReportFields.safeParse({ ddd_code: "IN216" }).success).toBe(true);
    for (const bad of ["MD101", "in216", "IN 216", "AB111", ""]) expect(ReportFields.safeParse({ ddd_code: bad }).success).toBe(false);
  });

  it("can't be approved with a code saved before the list, until a real one is picked", () => {
    expect(missingForApproval({ ...READY, ddd_code: "MD101" })).toEqual(["ddd_code"]);
    expect(missingForApproval({ ...READY, ddd_code: "IN114" })).toEqual([]);
  });
});
