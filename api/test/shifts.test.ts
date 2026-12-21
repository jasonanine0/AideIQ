import { randomBytes } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { issueDevToken } from "../src/auth/tokens.js";
import { loadConfig } from "../src/config.js";
import { migrate } from "../src/db/migrate.js";
import { createPool, type Db } from "../src/db/pool.js";
import { houseInstant, onHouseClock } from "../src/houseTime.js";
import { MAX_DAYS_AHEAD, shiftProblem } from "../src/shifts/routes.js";

// Its own database schema, so it can run beside the other API tests.
const SECRET = "test-secret-that-is-at-least-32-characters";
const DB_URL = process.env.TEST_DATABASE_URL!;
const config = loadConfig({
  NODE_ENV: "test",
  DATABASE_URL: DB_URL,
  DATA_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  AUTH_MODE: "dev",
  DEV_JWT_SECRET: SECRET,
  RATE_LIMIT_PER_MINUTE: "100000",
});

let db: Db;
let app: ReturnType<typeof createApp>;
let w: { houseA: string; houseB: string; supervisor: string; otherSupervisor: string; staff: string; otherHouseStaff: string; inactive: string };

const HOUR = 3_600_000;
const at = (hoursFromNow: number) => new Date(Date.now() + hoursFromNow * HOUR).toISOString();
const as = async (userId: string) => `Bearer ${await issueDevToken(SECRET, userId)}`;
const id = async (sql: string, params: unknown[]) => (await db.query(sql, params)).rows[0].id as string;

beforeAll(async () => {
  db = createPool(DB_URL);
  await db.query("CREATE SCHEMA IF NOT EXISTS shifts_test");
  await db.query("SET search_path TO shifts_test");
  db.on("connect", (c) => void c.query("SET search_path TO shifts_test, public"));
  await db.query("DROP SCHEMA shifts_test CASCADE; CREATE SCHEMA shifts_test;");
  await migrate(db);
  app = createApp(config, db);
});
afterAll(async () => {
  await db.query("DROP SCHEMA IF EXISTS shifts_test CASCADE");
  await db.end();
});

beforeEach(async () => {
  await db.query("ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_update");
  await db.query("TRUNCATE audit_log, reports, clients, shifts, users, residences, agencies CASCADE");
  await db.query("ALTER TABLE audit_log ENABLE TRIGGER audit_log_no_update");
  const agency = await id("INSERT INTO agencies (name) VALUES ('Test Agency') RETURNING id", []);
  const houseA = await id("INSERT INTO residences (agency_id, name) VALUES ($1, 'House A') RETURNING id", [agency]);
  const houseB = await id("INSERT INTO residences (agency_id, name) VALUES ($1, 'House B') RETURNING id", [agency]);
  const user = (house: string, role: string, name: string, active = true) =>
    id("INSERT INTO users (agency_id, residence_id, role, display_name, active) VALUES ($1, $2, $3, $4, $5) RETURNING id", [
      agency, house, role, name, active,
    ]);
  w = {
    houseA,
    houseB,
    supervisor: await user(houseA, "supervisor", "Supervisor A"),
    otherSupervisor: await user(houseB, "supervisor", "Supervisor B"),
    staff: await user(houseA, "staff", "Pat Demo"),
    otherHouseStaff: await user(houseB, "staff", "Lee Demo"),
    inactive: await user(houseA, "staff", "Gone Demo", false),
  };
});

const add = async (body: object, by = w.supervisor) =>
  request(app).post("/shifts").set("Authorization", await as(by)).send(body);
const change = async (shiftId: string, body: object, by = w.supervisor) =>
  request(app).patch(`/shifts/${shiftId}`).set("Authorization", await as(by)).send(body);
const remove = async (shiftId: string, by = w.supervisor) =>
  request(app).delete(`/shifts/${shiftId}`).set("Authorization", await as(by));
const list = async (by = w.supervisor, query = "") => request(app).get(`/shifts${query}`).set("Authorization", await as(by));
const shiftAt = (user: string, startH: number, endH: number) =>
  id("INSERT INTO shifts (user_id, starts_at, ends_at) VALUES ($1, $2, $3) RETURNING id", [user, at(startH), at(endH)]);
const auditRows = async () =>
  (await db.query("SELECT user_id, action, subject_user_id FROM audit_log WHERE action LIKE 'shift.%' ORDER BY id")).rows;

describe("shift rules", () => {
  const now = new Date("2026-12-06T12:00:00Z");
  const t = (h: number) => new Date(now.getTime() + h * HOUR);

  it("accepts an ordinary shift, an overnight and one already under way", () => {
    expect(shiftProblem(t(2), t(10), now)).toBeNull();
    expect(shiftProblem(t(-3), t(5), now)).toBeNull();
    expect(shiftProblem(t(0), t(24), now)).toBeNull();
  });

  it("refuses a shift that ends before it starts, runs past 24 hours, is over, or is too far off", () => {
    expect(shiftProblem(t(5), t(5), now)).toMatch(/end after it starts/);
    expect(shiftProblem(t(1), t(25.5), now)).toMatch(/at most 24 hours/);
    expect(shiftProblem(t(-10), t(-2), now)).toMatch(/already be over/);
    expect(shiftProblem(t(MAX_DAYS_AHEAD * 24 + 1), t(MAX_DAYS_AHEAD * 24 + 8), now)).toMatch(/90 days ahead/);
  });
});

describe("supervisor shift screen", () => {
  it("adding a shift is what lets a staff member sign in", async () => {
    const before = await request(app).get("/me").set("Authorization", await as(w.staff));
    expect(before.status).toBe(403);
    expect(before.body.error.code).toBe("off_shift");

    const res = await add({ user_id: w.staff, starts_at: at(-1), ends_at: at(7) });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ user_id: w.staff, display_name: "Pat Demo" });

    const after = await request(app).get("/me").set("Authorization", await as(w.staff));
    expect(after.status).toBe(200);
    expect(await auditRows()).toEqual([{ user_id: w.supervisor, action: "shift.added", subject_user_id: w.staff }]);
  });

  it("lists current and upcoming shifts for the house only, soonest first", async () => {
    const tomorrow = await shiftAt(w.staff, 30, 38);
    const current = await shiftAt(w.staff, -2, 6);
    await shiftAt(w.staff, -30, -22); // over
    const later = await shiftAt(w.staff, 24 * 20, 24 * 20 + 8); // beyond the default two weeks
    await shiftAt(w.otherHouseStaff, 1, 9);
    await shiftAt(w.inactive, 1, 9);

    const res = await list();
    expect(res.status).toBe(200);
    expect(res.body.shifts.map((s: { id: string }) => s.id)).toEqual([current, tomorrow]);
    expect(res.body.shifts[0]).toMatchObject({ user_id: w.staff, display_name: "Pat Demo" });

    const month = await list(w.supervisor, "?days=30");
    expect(month.body.shifts.map((s: { id: string }) => s.id)).toEqual([current, tomorrow, later]);
  });

  it("keeps staff out of the shift list", async () => {
    await shiftAt(w.staff, -1, 7);
    const res = await list(w.staff);
    expect(res.status).toBe(403);
  });

  it("only schedules active staff in the supervisor's own house", async () => {
    for (const user_id of [w.otherHouseStaff, w.inactive, w.otherSupervisor, w.supervisor]) {
      const res = await add({ user_id, starts_at: at(1), ends_at: at(9) });
      expect(res.status).toBe(404);
    }
    expect((await db.query("SELECT count(*)::int AS n FROM shifts")).rows[0].n).toBe(0);
  });

  it("says plainly what's wrong with a bad shift", async () => {
    const backwards = await add({ user_id: w.staff, starts_at: at(9), ends_at: at(1) });
    expect(backwards.status).toBe(400);
    expect(backwards.body.error).toMatchObject({ code: "invalid_shift", message: "The shift has to end after it starts." });

    // A time with no zone is read as typed on the house clock, but only in the one plain form the
    // app sends. Anything else without a zone is too easy to misread.
    const withSeconds = await add({ user_id: w.staff, starts_at: "2026-12-07T07:00:00", ends_at: "2026-12-07T15:00:00" });
    expect(withSeconds.status).toBe(400);
    const skipped = await add({ user_id: w.staff, starts_at: "2026-03-08T02:30", ends_at: "2026-03-08T10:00" });
    expect(skipped.status).toBe(400);
    expect(skipped.body.error.details[0].message).toBe("that time doesn't exist on a New Jersey clock");
  });

  it("takes times as typed on the house clock, with an overnight ending the next day", async () => {
    const day = onHouseClock(new Date(Date.now() + 24 * HOUR)).date;
    const next = new Date(Date.parse(`${day}T00:00:00Z`) + 24 * HOUR).toISOString().slice(0, 10);
    const res = await add({ user_id: w.staff, starts_at: `${day}T23:00`, ends_at: `${next}T07:00` });
    expect(res.status).toBe(201);
    expect(res.body.starts_at).toBe(houseInstant(day, "23:00")!.toISOString());
    expect(onHouseClock(new Date(res.body.starts_at))).toEqual({ date: day, time: "23:00" });
    expect(onHouseClock(new Date(res.body.ends_at))).toEqual({ date: next, time: "07:00" });

    const later = await change(res.body.id, { ends_at: `${next}T08:30` });
    expect(later.status).toBe(200);
    expect(onHouseClock(new Date(later.body.ends_at))).toEqual({ date: next, time: "08:30" });
  });

  it("refuses a shift that overlaps another for the same person, and says which", async () => {
    const first = await shiftAt(w.staff, 2, 10);
    const res = await add({ user_id: w.staff, starts_at: at(9), ends_at: at(17) });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("overlap");
    expect(res.body.error.message).toMatch(/Pat Demo/);
    expect(res.body.error.details.shift.id).toBe(first);

    // Back to back is fine: one ends as the next begins.
    const next = await add({ user_id: w.staff, starts_at: at(10), ends_at: at(18) });
    expect(next.status).toBe(201);
  });

  it("changes an upcoming shift and logs whose it was", async () => {
    const shift = await shiftAt(w.staff, 2, 10);
    const res = await change(shift, { starts_at: at(3), ends_at: at(11) });
    expect(res.status).toBe(200);
    expect(new Date(res.body.ends_at).getTime()).toBeCloseTo(new Date(at(11)).getTime(), -4);
    expect(await auditRows()).toEqual([{ user_id: w.supervisor, action: "shift.changed", subject_user_id: w.staff }]);
  });

  it("checks a changed shift against the person's other shifts but not itself", async () => {
    const shift = await shiftAt(w.staff, 2, 10);
    await shiftAt(w.staff, 12, 20);
    expect((await change(shift, { ends_at: at(11) })).status).toBe(200);
    expect((await change(shift, { ends_at: at(13) })).status).toBe(409);
  });

  it("lets only the end of a shift under way change", async () => {
    const shift = await shiftAt(w.staff, -2, 6);
    expect((await change(shift, { ends_at: at(8) })).status).toBe(200);
    const moved = await change(shift, { starts_at: at(-1) });
    expect(moved.status).toBe(409);
    expect(moved.body.error.code).toBe("shift_started");
  });

  it("never changes or removes a shift that is over", async () => {
    const shift = await shiftAt(w.staff, -30, -22);
    expect((await change(shift, { ends_at: at(1) })).body.error.code).toBe("shift_ended");
    expect((await remove(shift)).body.error.code).toBe("shift_ended");
    expect((await db.query("SELECT count(*)::int AS n FROM shifts")).rows[0].n).toBe(1);
  });

  it("deletes an upcoming shift outright", async () => {
    const shift = await shiftAt(w.staff, 5, 13);
    const res = await remove(shift);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ removed: true, shift: null });
    expect((await db.query("SELECT 1 FROM shifts WHERE id = $1", [shift])).rowCount).toBe(0);
    expect((await auditRows()).map((r) => r.action)).toEqual(["shift.removed"]);
  });

  it("ends a shift under way now instead of erasing it", async () => {
    const shift = await shiftAt(w.staff, -3, 5);
    const res = await remove(shift);
    expect(res.status).toBe(200);
    expect(res.body.removed).toBe(false);
    const row = (await db.query("SELECT starts_at, ends_at FROM shifts WHERE id = $1", [shift])).rows[0];
    expect(row.ends_at.getTime()).toBeLessThanOrEqual(Date.now());
    expect(row.ends_at.getTime()).toBeGreaterThan(Date.now() - 60_000);
    expect((await auditRows()).map((r) => r.action)).toEqual(["shift.ended_early"]);
  });

  it("treats another house's shift as not there", async () => {
    const theirs = await shiftAt(w.otherHouseStaff, 2, 10);
    expect((await change(theirs, { ends_at: at(11) })).status).toBe(404);
    expect((await remove(theirs)).status).toBe(404);
    expect((await remove("not-a-uuid")).status).toBe(404);
    expect(await auditRows()).toEqual([]);
  });

  it("rolls back the audit row with a refused change", async () => {
    await shiftAt(w.staff, 2, 10);
    await add({ user_id: w.staff, starts_at: at(4), ends_at: at(6) });
    expect(await auditRows()).toEqual([]);
  });
});

describe("staff who cover more than one house", () => {
  // Lee's home is House B, and Lee covers House A too.
  const leeCoversA = () => db.query("INSERT INTO user_residences (user_id, residence_id) VALUES ($1, $2)", [w.otherHouseStaff, w.houseA]);
  const staffList = async (by = w.supervisor) => request(app).get("/shifts/staff").set("Authorization", await as(by));
  const me = async (user: string, house?: string) =>
    request(app).get("/me").set("Authorization", `Bearer ${await issueDevToken(SECRET, user, house)}`);

  it("offers the house's own active staff first, then staff who cover it, naming their home house", async () => {
    expect((await staffList()).body.staff).toEqual([{ id: w.staff, display_name: "Pat Demo", home_house: null }]);
    await leeCoversA();
    expect((await staffList()).body.staff).toEqual([
      { id: w.staff, display_name: "Pat Demo", home_house: null },
      { id: w.otherHouseStaff, display_name: "Lee Demo", home_house: "House B" },
    ]);
    expect((await staffList(w.otherSupervisor)).body.staff).toEqual([{ id: w.otherHouseStaff, display_name: "Lee Demo", home_house: null }]);
    expect((await staffList(w.staff)).status).toBe(403);
  });

  it("schedules a visiting staff member at this house, which lets them in here and not at home", async () => {
    expect((await add({ user_id: w.otherHouseStaff, starts_at: at(-1), ends_at: at(7) })).status).toBe(404);
    await leeCoversA();
    const res = await add({ user_id: w.otherHouseStaff, starts_at: at(-1), ends_at: at(7) });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ user_id: w.otherHouseStaff, residence_id: w.houseA, house_name: "House A" });

    expect((await me(w.otherHouseStaff, w.houseA)).status).toBe(200);
    const atHome = await me(w.otherHouseStaff);
    expect(atHome.status).toBe(403);
    expect(atHome.body.error.code).toBe("off_shift");
    expect(await auditRows()).toEqual([{ user_id: w.supervisor, action: "shift.added", subject_user_id: w.otherHouseStaff }]);
  });

  it("keeps each house's shifts to its own supervisor", async () => {
    await leeCoversA();
    const atA = (await add({ user_id: w.otherHouseStaff, starts_at: at(2), ends_at: at(10) })).body.id;
    const atB = (await add({ user_id: w.otherHouseStaff, starts_at: at(26), ends_at: at(34) }, w.otherSupervisor)).body.id;

    expect((await list()).body.shifts.map((s: { id: string }) => s.id)).toEqual([atA]);
    expect((await list(w.otherSupervisor)).body.shifts.map((s: { id: string }) => s.id)).toEqual([atB]);
    expect((await change(atB, { ends_at: at(33) })).status).toBe(404);
    expect((await remove(atB)).status).toBe(404);
    expect((await remove(atA, w.otherSupervisor)).status).toBe(404);
  });

  it("refuses a shift that overlaps one at another house, and names that house", async () => {
    await leeCoversA();
    await add({ user_id: w.otherHouseStaff, starts_at: at(2), ends_at: at(10) }, w.otherSupervisor);
    const res = await add({ user_id: w.otherHouseStaff, starts_at: at(8), ends_at: at(16) });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("overlap");
    expect(res.body.error.message).toBe("That overlaps another shift for Lee Demo at House B. Change or remove that one first.");
    expect(res.body.error.details.shift).toMatchObject({ house_name: "House B" });
  });

  it("drops someone's shifts from the list once they no longer cover the house", async () => {
    await leeCoversA();
    await add({ user_id: w.otherHouseStaff, starts_at: at(2), ends_at: at(10) });
    await db.query("DELETE FROM user_residences WHERE user_id = $1 AND residence_id = $2", [w.otherHouseStaff, w.houseA]);
    expect((await list()).body.shifts).toEqual([]);
    expect((await staffList()).body.staff.map((s: { id: string }) => s.id)).toEqual([w.staff]);
  });
});
