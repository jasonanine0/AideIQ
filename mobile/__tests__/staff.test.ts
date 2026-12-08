import { checkNewStaff, staffCount } from "../src/staff/newStaff";

describe("checkNewStaff", () => {
  it("tidies the name and email before sending", () =>
    expect(checkNewStaff("  Robin   Demo ", " robin@demo.aideiq.app ")).toEqual({ display_name: "Robin Demo", email: "robin@demo.aideiq.app" }));

  it("keeps the email's case, since the server matches it without case anyway", () =>
    expect(checkNewStaff("Robin Demo", "Robin@Demo.aideiq.app")).toEqual({ display_name: "Robin Demo", email: "Robin@Demo.aideiq.app" }));

  it("asks for a full name", () => {
    expect(checkNewStaff("", "robin@demo.aideiq.app")).toEqual({ error: expect.stringMatching(/full name/) });
    expect(checkNewStaff(" R ", "robin@demo.aideiq.app")).toEqual({ error: expect.stringMatching(/full name/) });
    expect(checkNewStaff("R".repeat(101), "robin@demo.aideiq.app")).toEqual({ error: expect.stringMatching(/too long/) });
  });

  it.each(["", "robin", "robin@", "@demo.aideiq.app", "robin@demo", "robin demo@demo.aideiq.app", "a@b@c.org"])(
    "refuses %j as an email",
    (email) => expect(checkNewStaff("Robin Demo", email)).toEqual({ error: expect.stringMatching(/email address/) }),
  );
});

describe("staffCount", () => {
  it("reads naturally for none, one and many", () => {
    expect(staffCount(0)).toBe("No staff accounts yet.");
    expect(staffCount(1)).toBe("1 staff account.");
    expect(staffCount(4)).toBe("4 staff accounts.");
  });

  it("calls out anyone locked out, and says nothing when nobody is", () => {
    expect(staffCount(4, 0)).toBe("4 staff accounts.");
    expect(staffCount(4, 1)).toBe("4 staff accounts. 1 locked out.");
    expect(staffCount(1, 1)).toBe("1 staff account. 1 locked out.");
  });
});
