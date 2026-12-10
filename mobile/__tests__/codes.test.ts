import { INCIDENT_TYPES } from "../src/report/questions";
import { DDD_CODES, byHeading, codesFor, findCode, levelMismatch } from "../src/review/dddCodes";

const codes = (type?: string) => codesFor(type).map((c) => c.code);

describe("codesFor", () => {
  it("offers a narrower list for every incident type staff can pick", () => {
    for (const t of INCIDENT_TYPES) {
      expect(codes(t).length).toBeGreaterThan(0);
      expect(codes(t).length).toBeLessThan(DDD_CODES.length);
    }
  });

  it("offers injury and assault codes for an injury", () => {
    expect(codes("Injury")).toEqual(expect.arrayContaining(["IN114", "IN216", "AS116", "AS314"]));
    expect(codes("Injury")).not.toContain("MD220");
  });

  it("offers Danielle's Law codes alongside medical ones", () =>
    expect(codes("Medical")).toEqual(["DL010", "DL011", "DL020", "DL021", "MD110", "MD120", "MD220", "MD212"]));

  it("keeps only restraint injuries for a restraint, and only theft or loss for exploitation", () => {
    expect(codes("Restraint use")).toEqual(["IN516", "IN514", "IN510", "RE111", "RE120"]);
    expect(codes("Exploitation (alleged)")).toEqual(["EX110", "EX130", "EX140", "OP740", "OP745"]);
  });

  it("offers every code when the type is missing or not one the app knows", () => {
    expect(codes(undefined)).toHaveLength(DDD_CODES.length);
    expect(codes("Something typed by hand")).toHaveLength(DDD_CODES.length);
  });
});

describe("byHeading", () => {
  it("groups codes under their heading in the circular's order", () => {
    const groups = byHeading(codesFor("Sexual assault (alleged)"));
    expect(groups.map((g) => g.heading)).toEqual(["Abuse", "Sexual assault"]);
    expect(groups[1]!.codes.map((c) => c.code)).toEqual(["SA200"]);
  });
});

describe("findCode", () => {
  it("knows real codes and nothing else", () => {
    expect(findCode("IN216")?.level).toBe("A");
    expect(findCode("MD101")).toBeUndefined();
    expect(findCode(undefined)).toBeUndefined();
  });
});

describe("levelMismatch", () => {
  it("says nothing until both a code and a level are picked, or when they agree", () => {
    expect(levelMismatch(undefined, "B")).toBeNull();
    expect(levelMismatch("IN216", undefined)).toBeNull();
    expect(levelMismatch("IN216", "A")).toBeNull();
  });

  it("warns when the picked level is lower than the code's, which could mean a missed call to DDD", () =>
    expect(levelMismatch("AB116", "B")).toBe("Circular #14 lists AB116 as level A+, higher than the B you picked. Check before approving."));

  it("notes a higher level without telling the supervisor to lower it", () =>
    expect(levelMismatch("IN214", "A")).toBe("Circular #14 lists IN214 as level B. You picked A, which is higher."));
});
