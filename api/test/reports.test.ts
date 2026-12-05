import { randomBytes } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { issueDevToken } from "../src/auth/tokens.js";
import { loadConfig, type Config } from "../src/config.js";
import { migrate } from "../src/db/migrate.js";
import { createPool, type Db } from "../src/db/pool.js";

const SECRET = "test-secret-that-is-at-least-32-characters";
const DB_URL = process.env.TEST_DATABASE_URL;
if (!DB_URL) throw new Error("set TEST_DATABASE_URL to an empty test database");

const config: Config = loadConfig({
  NODE_ENV: "test",
  DATABASE_URL: DB_URL,
  DATA_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  AUTH_MODE: "dev",
  DEV_JWT_SECRET: SECRET,
});

let db: Db;
let app: ReturnType<typeof createApp>;

type World = {
  houseA: string;
  clientA: string;
  clientB: string;
  staff: string;
  staff2: string;
  offShiftStaff: string;
  supervisor: string;
  otherSupervisor: string;
};
let w: World;

const COMPLETE = {
  incident_date: "2026-11-04",
  incident_time: "14:30",
  location: "Living room",
  incident_type: "Fall",
  description: "Demo client slipped while standing up from the couch.",
  actions_taken: "Checked for injury, helped client to chair, notified nurse.",
  injury_occurred: false,
  medical_attention: false,
};

const as = async (userId: string) => `Bearer ${await issueDevToken(SECRET, userId)}`;

async function q<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
  return (await db.query(sql, params)).rows as T[];
}
const id = async (sql: string, params: unknown[]) => (await q<{ id: string }>(sql, params))[0]!.id;

beforeAll(async () => {
  db = createPool(DB_URL);
  await db.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await migrate(db);
  app = createApp(config, db);
});

afterAll(async () => {
  await db.end();
});

beforeEach(async () => {
  // The triggers lock approved reports and the audit log, so clear tables around them.
  await db.query("ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_update");
  await db.query("ALTER TABLE reports DISABLE TRIGGER reports_locked");
  await db.query("TRUNCATE audit_log, reports, clients, shifts, users, residences, agencies CASCADE");
  await db.query("ALTER TABLE audit_log ENABLE TRIGGER audit_log_no_update");
  await db.query("ALTER TABLE reports ENABLE TRIGGER reports_locked");

  const agency = await id("INSERT INTO agencies (name) VALUES ('Test Agency') RETURNING id", []);
  const houseA = await id("INSERT INTO residences (agency_id, name) VALUES ($1, 'House A') RETURNING id", [agency]);
  const houseB = await id("INSERT INTO residences (agency_id, name) VALUES ($1, 'House B') RETURNING id", [agency]);
  const user = (house: string, role: string, name: string) =>
    id("INSERT INTO users (agency_id, residence_id, role, display_name) VALUES ($1, $2, $3, $4) RETURNING id", [
      agency, house, role, name,
    ]);
  const onShift = (u: string) =>
    db.query("INSERT INTO shifts (user_id, starts_at, ends_at) VALUES ($1, now() - interval '1 hour', now() + interval '1 hour')", [u]);

  w = {
    houseA,
    clientA: await id(
      "INSERT INTO clients (agency_id, residence_id, agency_client_id, initials) VALUES ($1, $2, 'T-1', 'A.A.') RETURNING id",
      [agency, houseA],
    ),
    clientB: await id(
      "INSERT INTO clients (agency_id, residence_id, agency_client_id, initials) VALUES ($1, $2, 'T-2', 'B.B.') RETURNING id",
      [agency, houseB],
    ),
    staff: await user(houseA, "staff", "Staff One"),
    staff2: await user(houseA, "staff", "Staff Two"),
    offShiftStaff: await user(houseA, "staff", "Off Shift"),
    supervisor: await user(houseA, "supervisor", "Supervisor A"),
    otherSupervisor: await user(houseB, "supervisor", "Supervisor B"),
  };
  await onShift(w.staff);
  await onShift(w.staff2);
  // A shift that ended yesterday, well outside the 30 minute grace period.
  await db.query(
    "INSERT INTO shifts (user_id, starts_at, ends_at) VALUES ($1, now() - interval '36 hours', now() - interval '24 hours')",
    [w.offShiftStaff],
  );
});

async function draft(fields: object = COMPLETE) {
  const res = await request(app).post("/reports").set("Authorization", await as(w.staff)).send({ client_id: w.clientA, fields });
  expect(res.status).toBe(201);
  return res.body.id as string;
}

async function submitted() {
  const reportId = await draft();
  const res = await request(app).post(`/reports/${reportId}/submit`).set("Authorization", await as(w.staff));
  expect(res.status).toBe(200);
  return reportId;
}

describe("sign in", () => {
  it("rejects requests without a token", async () => {
    expect((await request(app).get("/reports")).status).toBe(401);
  });

  it("rejects a forged token", async () => {
    const forged = await issueDevToken("a-different-secret-that-is-32-characters", w.supervisor);
    expect((await request(app).get("/reports").set("Authorization", `Bearer ${forged}`)).status).toBe(401);
  });

  it("blocks staff outside their shift", async () => {
    const res = await request(app).get("/reports").set("Authorization", await as(w.offShiftStaff));
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("off_shift");
  });

  it("does not limit supervisors to a shift", async () => {
    expect((await request(app).get("/me").set("Authorization", await as(w.supervisor))).status).toBe(200);
  });

  it("refuses dev auth in production", () => {
    expect(() =>
      loadConfig({ NODE_ENV: "production", DATABASE_URL: "x", DATA_ENCRYPTION_KEY: config.DATA_ENCRYPTION_KEY, AUTH_MODE: "dev", DEV_JWT_SECRET: SECRET }),
    ).toThrow(/not allowed in production/);
  });
});

describe("staff", () => {
  it("lists only clients in their own residence", async () => {
    const res = await request(app).get("/clients").set("Authorization", await as(w.staff));
    expect(res.body.clients.map((c: { id: string }) => c.id)).toEqual([w.clientA]);
  });

  it("can only file reports for clients in their own residence", async () => {
    const res = await request(app).post("/reports").set("Authorization", await as(w.staff)).send({ client_id: w.clientB });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("unknown_client");
  });

  it("is told exactly which fields are missing before submitting", async () => {
    const reportId = await draft({ location: "Kitchen" });
    const res = await request(app).post(`/reports/${reportId}/submit`).set("Authorization", await as(w.staff));
    expect(res.status).toBe(422);
    expect(res.body.error.details.missing).toEqual(
      expect.arrayContaining(["incident_date", "incident_time", "incident_type", "description"]),
    );
    expect(res.body.error.details.missing).not.toContain("location");
  });

  it("needs an injury description when an injury occurred", async () => {
    const reportId = await draft({ ...COMPLETE, injury_occurred: true });
    const res = await request(app).post(`/reports/${reportId}/submit`).set("Authorization", await as(w.staff));
    expect(res.body.error.details.missing).toEqual(["injury_level", "injury_description"]);
  });

  it("cannot see another staff member's draft", async () => {
    const reportId = await draft();
    expect((await request(app).get(`/reports/${reportId}`).set("Authorization", await as(w.staff2))).status).toBe(404);
  });

  it("loses access to a report once it is submitted", async () => {
    const reportId = await submitted();
    const auth = await as(w.staff);
    expect((await request(app).get(`/reports/${reportId}`).set("Authorization", auth)).status).toBe(404);
    expect((await request(app).get("/reports").set("Authorization", auth)).body.reports).toHaveLength(0);
  });

  it("cannot approve", async () => {
    const reportId = await draft();
    const res = await request(app).post(`/reports/${reportId}/approve`).set("Authorization", await as(w.staff)).send({ confirmed_level: "B" });
    expect(res.status).toBe(403);
  });

  it("can clear an answer by sending null", async () => {
    const reportId = await draft();
    const res = await request(app).patch(`/reports/${reportId}`).set("Authorization", await as(w.staff)).send({ fields: { location: null } });
    expect(res.status).toBe(200);
    expect(res.body.fields.location).toBeUndefined();
    expect(res.body.missing_fields).toEqual(["location"]);
  });

  it("rejects a bad value in a patch", async () => {
    const reportId = await draft();
    const res = await request(app).patch(`/reports/${reportId}`).set("Authorization", await as(w.staff)).send({ fields: { incident_time: "25:00" } });
    expect(res.status).toBe(400);
  });

  it("cannot send unknown fields", async () => {
    const res = await request(app)
      .post("/reports")
      .set("Authorization", await as(w.staff))
      .send({ client_id: w.clientA, fields: { client_full_name: "Someone" } });
    expect(res.status).toBe(400);
  });
});

describe("supervisor", () => {
  it("does not see drafts", async () => {
    const reportId = await draft();
    expect((await request(app).get(`/reports/${reportId}`).set("Authorization", await as(w.supervisor))).status).toBe(404);
  });

  it("cannot see reports from another residence", async () => {
    const reportId = await submitted();
    expect((await request(app).get(`/reports/${reportId}`).set("Authorization", await as(w.otherSupervisor))).status).toBe(404);
  });

  it("returns, then approves, and the approved report is locked", async () => {
    const reportId = await submitted();
    const sup = await as(w.supervisor);
    const staff = await as(w.staff);

    const returned = await request(app).post(`/reports/${reportId}/return`).set("Authorization", sup).send({ reason: "Add the time the nurse was called." });
    expect(returned.body.status).toBe("returned");

    const seen = await request(app).get(`/reports/${reportId}`).set("Authorization", staff);
    expect(seen.body.return_reason).toBe("Add the time the nurse was called.");

    await request(app)
      .patch(`/reports/${reportId}`)
      .set("Authorization", staff)
      .send({ fields: { notifications: [{ who: "House nurse", at: "2026-11-04T14:40:00Z" }] } })
      .expect(200);
    await request(app).post(`/reports/${reportId}/submit`).set("Authorization", staff).expect(200);

    const early = await request(app).post(`/reports/${reportId}/approve`).set("Authorization", sup).send({ confirmed_level: "B" });
    expect(early.status).toBe(422);
    expect(early.body.error.details.missing).toEqual(["ddd_code", "guardian_notified_at", "guardian_notified_by"]);
    await request(app)
      .patch(`/reports/${reportId}`)
      .set("Authorization", sup)
      .send({ fields: { ddd_code: "IN216", guardian_notified_at: "2026-11-04T20:00:00Z", guardian_notified_by: "phone" } })
      .expect(200);

    const approved = await request(app).post(`/reports/${reportId}/approve`).set("Authorization", sup).send({ confirmed_level: "B" });
    expect(approved.status).toBe(200);
    expect(approved.body).toMatchObject({ status: "approved", confirmed_level: "B", approved_by: w.supervisor });
    expect(approved.body.fields.notifications).toHaveLength(1);
    // 14:30 in NJ on Nov 4 is 19:30 UTC; a call at 20:00 UTC is inside two hours.
    expect(approved.body.warnings).toEqual([]);

    const edit = await request(app).patch(`/reports/${reportId}`).set("Authorization", sup).send({ fields: { location: "Hall" } });
    expect(edit.status).toBe(409);

    await expect(db.query("UPDATE reports SET confirmed_level = 'A' WHERE id = $1", [reportId])).rejects.toThrow(/cannot be changed/);
  });

  it("rejects levels that are not in Circular #14", async () => {
    const reportId = await submitted();
    const res = await request(app).post(`/reports/${reportId}/approve`).set("Authorization", await as(w.supervisor)).send({ confirmed_level: "C" });
    expect(res.status).toBe(400);
  });

  it("cannot rewrite the staff member's transcript", async () => {
    const reportId = await submitted();
    const res = await request(app).patch(`/reports/${reportId}`).set("Authorization", await as(w.supervisor)).send({ transcript: "changed" });
    expect(res.status).toBe(400);
  });
});

describe("guardian notification (Komninos' Law, two hours)", () => {
  it("warns when the guardian was told more than two hours after the incident", async () => {
    const reportId = await draft({ ...COMPLETE, guardian_notified_at: "2026-11-04T22:00:00Z", guardian_notified_by: "phone" });
    const res = await request(app).get(`/reports/${reportId}`).set("Authorization", await as(w.staff));
    expect(res.body.warnings).toEqual(["guardian_notice_over_2_hours"]);
  });

  it("warns when the guardian has not been told yet", async () => {
    const reportId = await draft();
    const res = await request(app).get(`/reports/${reportId}`).set("Authorization", await as(w.staff));
    expect(res.body.warnings).toContain("guardian_not_yet_notified");
  });

  it("handles daylight saving time", async () => {
    const { incidentInstant } = await import("../src/reports/fields.js");
    expect(incidentInstant("2026-07-01", "14:30").toISOString()).toBe("2026-07-01T18:30:00.000Z");
    expect(incidentInstant("2026-12-01", "14:30").toISOString()).toBe("2026-12-01T19:30:00.000Z");
  });
});

describe("data protection", () => {
  it("stores report contents encrypted", async () => {
    const reportId = await draft();
    await request(app).patch(`/reports/${reportId}`).set("Authorization", await as(w.staff)).send({ transcript: "She slipped by the couch" }).expect(200);
    const [row] = await q<{ fields_enc: string; transcript_enc: string }>("SELECT fields_enc, transcript_enc FROM reports WHERE id = $1", [reportId]);
    expect(row!.fields_enc).not.toContain("couch");
    expect(row!.transcript_enc).not.toContain("couch");
  });

  it("writes an append only audit trail", async () => {
    const reportId = await submitted();
    await request(app).get(`/reports/${reportId}`).set("Authorization", await as(w.supervisor)).expect(200);

    const trail = await q<{ action: string }>("SELECT action FROM audit_log WHERE report_id = $1 ORDER BY id", [reportId]);
    expect(trail.map((t) => t.action)).toEqual(["report.create", "report.submit", "report.view"]);

    await expect(db.query("DELETE FROM audit_log")).rejects.toThrow(/append only/);
  });

  it("logs nothing when a request is rejected for a missing report", async () => {
    await request(app).get(`/reports/${crypto.randomUUID()}`).set("Authorization", await as(w.supervisor)).expect(404);
    expect(await q("SELECT 1 FROM audit_log")).toHaveLength(0);
  });
});
