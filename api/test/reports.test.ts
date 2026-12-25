import { randomBytes } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { issueDevToken } from "../src/auth/tokens.js";
import { loadConfig, type Config } from "../src/config.js";
import { migrate } from "../src/db/migrate.js";
import { createPool, type Db } from "../src/db/pool.js";
import { FieldCipher } from "../src/crypto.js";
import { fillMissingSummaries } from "../src/reports/summary.js";
import { VoiceError, type Transcriber, type Voice, type Writer } from "../src/voice/service.js";
import type { EvidenceKey, RawExtraction } from "../src/voice/extract.js";

const SECRET = "test-secret-that-is-at-least-32-characters";
const DB_URL = process.env.TEST_DATABASE_URL;
if (!DB_URL) throw new Error("set TEST_DATABASE_URL to an empty test database");

const config: Config = loadConfig({
  NODE_ENV: "test",
  DATABASE_URL: DB_URL,
  DATA_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  AUTH_MODE: "dev",
  DEV_JWT_SECRET: SECRET,
  RATE_LIMIT_PER_MINUTE: "100000",
  RECORDINGS_PER_MINUTE: "100000",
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

  it("refuses a DDD code that isn't in Circular #14's community list", async () => {
    const reportId = await submitted();
    const sup = await as(w.supervisor);
    const res = await request(app).patch(`/reports/${reportId}`).set("Authorization", sup).send({ fields: { ddd_code: "MD101" } });
    expect(res.status).toBe(400);
    await request(app).patch(`/reports/${reportId}`).set("Authorization", sup).send({ fields: { ddd_code: "MD212" } }).expect(200);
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

describe("report history", () => {
  const history = async (reportId: string, userId = w.supervisor) =>
    request(app).get(`/reports/${reportId}/history`).set("Authorization", await as(userId));

  it("shows a first send with nothing changed", async () => {
    const reportId = await submitted();
    const res = await history(reportId);
    expect(res.status).toBe(200);
    expect(res.body.sends).toHaveLength(1);
    expect(res.body.sends[0]).toMatchObject({ number: 1, sent_by: w.staff, sent_back: null, changed: [], transcript_changed: false });
  });

  it("after a send back, shows only what staff changed and the note they were answering", async () => {
    const reportId = await submitted();
    const sup = await as(w.supervisor);
    const staff = await as(w.staff);

    // Filled in by the supervisor while reviewing, so it must not count as a staff change.
    await request(app).patch(`/reports/${reportId}`).set("Authorization", sup).send({ fields: { ddd_code: "IN216" } }).expect(200);
    await request(app).post(`/reports/${reportId}/return`).set("Authorization", sup).send({ reason: "Say where in the living room." }).expect(200);

    await request(app)
      .patch(`/reports/${reportId}`)
      .set("Authorization", staff)
      .send({ fields: { location: "Living room, by the couch", antecedent: "Client had just woken from a nap." }, transcript: "She stood up too fast." })
      .expect(200);
    await request(app).post(`/reports/${reportId}/submit`).set("Authorization", staff).expect(200);

    const { body } = await history(reportId);
    expect(body.sends).toHaveLength(2);
    const [first, second] = body.sends;
    expect(first.changed).toEqual([]);
    expect(second).toMatchObject({
      number: 2,
      sent_by: w.staff,
      sent_back: { by: w.supervisor, reason: "Say where in the living room." },
      transcript_changed: true,
    });
    expect(second.changed).toEqual([
      { field: "location", before: "Living room", after: "Living room, by the couch" },
      { field: "antecedent", before: null, after: "Client had just woken from a nap." },
    ]);
  });

  it("shows a cleared answer as changed to null", async () => {
    const reportId = await submitted();
    await request(app).post(`/reports/${reportId}/return`).set("Authorization", await as(w.supervisor)).send({ reason: "Check the injury answer." }).expect(200);
    const staff = await as(w.staff);
    await request(app).patch(`/reports/${reportId}`).set("Authorization", staff).send({ fields: { medical_attention: null } }).expect(200);
    await request(app).patch(`/reports/${reportId}`).set("Authorization", staff).send({ fields: { medical_attention: false } }).expect(200);
    await request(app).patch(`/reports/${reportId}`).set("Authorization", staff).send({ fields: { witnesses: ["Staff Two"] } }).expect(200);
    await request(app).post(`/reports/${reportId}/submit`).set("Authorization", staff).expect(200);

    // Cleared and typed back the same is no change; a new answer is.
    const { body } = await history(reportId);
    expect(body.sends[1].changed).toEqual([{ field: "witnesses", before: null, after: ["Staff Two"] }]);
    expect(body.sends[1].transcript_changed).toBe(false);
  });

  it("keeps the history once the report is approved", async () => {
    const reportId = await submitted();
    const sup = await as(w.supervisor);
    await request(app)
      .patch(`/reports/${reportId}`)
      .set("Authorization", sup)
      .send({ fields: { ddd_code: "IN216", guardian_notified_at: "2026-11-04T20:00:00Z", guardian_notified_by: "phone" } })
      .expect(200);
    await request(app).post(`/reports/${reportId}/approve`).set("Authorization", sup).send({ confirmed_level: "B" }).expect(200);
    expect((await history(reportId)).body.sends).toHaveLength(1);
  });

  it("is for supervisors of the report's own house only", async () => {
    const reportId = await submitted();
    expect((await history(reportId, w.staff)).status).toBe(403);
    expect((await history(reportId, w.otherSupervisor)).status).toBe(404);
    expect((await history(await draft(), w.supervisor)).status).toBe(404);
  });

  it("is in the audit log, stored encrypted, and can't be rewritten", async () => {
    const reportId = await submitted();
    await request(app).post(`/reports/${reportId}/return`).set("Authorization", await as(w.supervisor)).send({ reason: "Name the couch." }).expect(200);
    await history(reportId);

    const trail = await q<{ action: string }>("SELECT action FROM audit_log WHERE report_id = $1 ORDER BY id", [reportId]);
    expect(trail.map((t) => t.action)).toEqual(["report.create", "report.submit", "report.return", "report.history"]);

    const rows = await q<{ fields_enc: string; reason_enc: string | null }>("SELECT fields_enc, reason_enc FROM report_versions WHERE report_id = $1", [reportId]);
    expect(rows).toHaveLength(2);
    for (const r of rows) expect(`${r.fields_enc} ${r.reason_enc}`).not.toMatch(/couch/i);

    await expect(db.query("UPDATE report_versions SET by_user = by_user")).rejects.toThrow(/append only/);
    await expect(db.query("DELETE FROM report_versions")).rejects.toThrow(/append only/);
  });
});

describe("audit trail", () => {
  const trail = async (reportId: string, userId = w.supervisor) =>
    request(app).get(`/reports/${reportId}/audit`).set("Authorization", await as(userId));

  it("lists who did what to the report, oldest first, with names and roles, ending with this look", async () => {
    const reportId = await submitted();
    const sup = await as(w.supervisor);
    await request(app).get(`/reports/${reportId}`).set("Authorization", sup).expect(200);
    await request(app)
      .patch(`/reports/${reportId}`)
      .set("Authorization", sup)
      .send({ fields: { ddd_code: "IN216", guardian_notified_at: "2026-11-04T20:00:00Z", guardian_notified_by: "phone" } })
      .expect(200);
    await request(app).post(`/reports/${reportId}/approve`).set("Authorization", sup).send({ confirmed_level: "B" }).expect(200);
    await request(app).get(`/reports/${reportId}/pdf`).set("Authorization", sup).expect(200);

    const res = await trail(reportId);
    expect(res.status).toBe(200);
    const staff = { id: w.staff, name: "Staff One", role: "staff" };
    const supervisor = { id: w.supervisor, name: "Supervisor A", role: "supervisor" };
    expect(res.body.events.map((e: { action: string; by: object }) => [e.action, e.by])).toEqual([
      ["report.create", staff],
      ["report.submit", staff],
      ["report.view", supervisor],
      ["report.edit", supervisor],
      ["report.approve", supervisor],
      ["report.export", supervisor],
      ["report.audit", supervisor],
    ]);
    for (const e of res.body.events) expect(Number.isNaN(Date.parse(e.at))).toBe(false);
  });

  it("sends who, what and when only: no address, and nothing from the report", async () => {
    const reportId = await submitted();
    const res = await trail(reportId);
    for (const e of res.body.events) expect(Object.keys(e).sort()).toEqual(["action", "at", "by"]);
    expect(JSON.stringify(res.body)).not.toMatch(/couch|living room|127\.0\.0\.1|::ffff/i);
  });

  it("leaves out other reports and actions that weren't about a report", async () => {
    const reportId = await submitted();
    const other = await submitted();
    await request(app).get(`/reports/${other}`).set("Authorization", await as(w.supervisor)).expect(200);
    const { body } = await trail(reportId);
    expect(body.events.map((e: { action: string }) => e.action)).toEqual(["report.create", "report.submit", "report.audit"]);
  });

  it("is for supervisors of the report's own house only", async () => {
    const reportId = await submitted();
    expect((await trail(reportId, w.staff)).status).toBe(403);
    expect((await trail(reportId, w.otherSupervisor)).status).toBe(404);
    expect((await trail(await draft(), w.supervisor)).status).toBe(404);
    expect((await trail("not-a-uuid")).status).toBe(404);
    // A refused look leaves nothing behind for the report.
    const rows = await q<{ action: string }>("SELECT action FROM audit_log WHERE report_id = $1 AND action = 'report.audit'", [reportId]);
    expect(rows).toEqual([]);
  });

  it("logs each look, so viewing the trail is on the trail", async () => {
    const reportId = await submitted();
    await trail(reportId);
    const { body } = await trail(reportId);
    expect(body.events.filter((e: { action: string }) => e.action === "report.audit")).toHaveLength(2);
  });
});

describe("waiting count", () => {
  const waiting = async (userId: string) => request(app).get("/reports/waiting").set("Authorization", await as(userId));

  it("counts reports sent for review in the supervisor's own house, with the A+ and A suggestions", async () => {
    await draft();
    expect((await waiting(w.supervisor)).body).toEqual({ waiting: 0, suggested_a_plus: 0, suggested_a: 0, latest_submitted_at: null });

    const staff = await as(w.staff);
    for (const level of ["A+", "A", "B", null]) {
      const reportId = await draft();
      if (level) await request(app).patch(`/reports/${reportId}`).set("Authorization", staff).send({ suggested_level: level });
      await request(app).post(`/reports/${reportId}/submit`).set("Authorization", staff);
    }
    const res = await waiting(w.supervisor);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ waiting: 4, suggested_a_plus: 1, suggested_a: 1 });

    const [latest] = await q<{ at: Date }>("SELECT max(submitted_at) AS at FROM reports");
    expect(new Date(res.body.latest_submitted_at).getTime()).toBe(latest!.at.getTime());
    expect((await waiting(w.otherSupervisor)).body.waiting).toBe(0);
  });

  it("stops counting a report once it is sent back or approved", async () => {
    const back = await submitted();
    const done = await submitted();
    const sup = await as(w.supervisor);
    expect((await waiting(w.supervisor)).body.waiting).toBe(2);
    await request(app).post(`/reports/${back}/return`).set("Authorization", sup).send({ reason: "Add the time." });
    expect((await waiting(w.supervisor)).body.waiting).toBe(1);
    await request(app)
      .patch(`/reports/${done}`)
      .set("Authorization", sup)
      .send({ fields: { ddd_code: "IN216", guardian_notified_at: "2026-11-04T20:00:00Z", guardian_notified_by: "phone" } })
      .expect(200);
    await request(app).post(`/reports/${done}/approve`).set("Authorization", sup).send({ confirmed_level: "B" }).expect(200);
    expect((await waiting(w.supervisor)).body).toMatchObject({ waiting: 0, latest_submitted_at: null });
  });

  it("is for supervisors only, and leaves no trace in the audit log", async () => {
    await submitted();
    expect((await waiting(w.staff)).status).toBe(403);
    const before = (await q("SELECT 1 FROM audit_log")).length;
    await waiting(w.supervisor);
    expect((await q("SELECT 1 FROM audit_log")).length).toBe(before);
  });
});

describe("pilot numbers", () => {
  const numbers = async (userId = w.supervisor, query = "") =>
    request(app).get(`/reports/pilot-numbers${query}`).set("Authorization", await as(userId));
  const startedAgo = (reportId: string, minutes: number) =>
    db.query("UPDATE reports SET created_at = now() - make_interval(mins => $2) WHERE id = $1", [reportId, minutes]);
  // A send or send back from before the test, copied from the report as it stands.
  const keptAgo = (reportId: string, kind: "sent" | "returned", minutes: number) =>
    db.query(
      `INSERT INTO report_versions (report_id, kind, by_user, at, fields_enc, reason_enc)
       SELECT id, $2::report_version_kind, created_by, now() - make_interval(mins => $3), fields_enc,
              CASE WHEN $2 = 'returned' THEN fields_enc END
         FROM reports WHERE id = $1`,
      [reportId, kind, minutes],
    );

  it("has nothing to say before anything is sent", async () => {
    await draft();
    const res = await numbers();
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      days: 30, sent: 0, average_minutes_to_send: null, median_minutes_to_send: null, sent_back: 0, sent_back_share: null,
    });
  });

  it("averages minutes from start to send over reports sent in the house, with the middle value", async () => {
    const staff = await as(w.staff);
    for (const minutes of [10, 20, 90]) {
      const reportId = await draft();
      await startedAgo(reportId, minutes);
      await request(app).post(`/reports/${reportId}/submit`).set("Authorization", staff).expect(200);
    }
    await startedAgo(await draft(), 500); // never sent, so not counted

    const { body } = await numbers();
    expect(body).toMatchObject({ sent: 3, average_minutes_to_send: 40, median_minutes_to_send: 20, sent_back: 0, sent_back_share: 0 });
    expect((await numbers(w.otherSupervisor)).body.sent).toBe(0);
  });

  it("counts a report sent back once however often, and times it to its first send", async () => {
    const reportId = await draft();
    await startedAgo(reportId, 60);
    await keptAgo(reportId, "sent", 50);
    await keptAgo(reportId, "returned", 40);
    await keptAgo(reportId, "sent", 30);
    await keptAgo(reportId, "returned", 20);
    await keptAgo(reportId, "sent", 5);
    await db.query("UPDATE reports SET status = 'submitted', submitted_at = now() - interval '5 minutes' WHERE id = $1", [reportId]);
    await submitted(); // sent straight through

    const { body } = await numbers();
    expect(body).toMatchObject({ sent: 2, sent_back: 1, sent_back_share: 0.5 });
    // 10 minutes for the sent back one, about none for the other.
    expect(body.average_minutes_to_send).toBe(5);
  });

  it("goes by when a report was first sent, over the days asked for", async () => {
    const old = await draft();
    await startedAgo(old, 40 * 24 * 60 + 30);
    await keptAgo(old, "sent", 40 * 24 * 60);
    await keptAgo(old, "returned", 2 * 24 * 60);
    await keptAgo(old, "sent", 24 * 60);
    await db.query("UPDATE reports SET status = 'submitted', submitted_at = now() - interval '1 day' WHERE id = $1", [old]);
    await submitted();

    expect((await numbers()).body).toMatchObject({ sent: 1, sent_back: 0 });
    expect((await numbers(w.supervisor, "?days=60")).body).toMatchObject({ days: 60, sent: 2, sent_back: 1, median_minutes_to_send: 15 });
  });

  it("uses the send time on reports sent before history was kept", async () => {
    const reportId = await draft();
    await db.query(
      `UPDATE reports SET status = 'returned', created_at = now() - interval '3 hours', submitted_at = now() - interval '2 hours'
        WHERE id = $1`,
      [reportId],
    );
    expect((await numbers()).body).toMatchObject({ sent: 1, average_minutes_to_send: 60, sent_back: 1, sent_back_share: 1 });
  });

  it("is for supervisors only, takes 1 to 90 days, and leaves no trace in the audit log", async () => {
    await submitted();
    expect((await numbers(w.staff)).status).toBe(403);
    expect((await numbers(w.supervisor, "?days=0")).status).toBe(400);
    expect((await numbers(w.supervisor, "?days=91")).status).toBe(400);
    const before = (await q("SELECT 1 FROM audit_log")).length;
    await numbers();
    expect((await q("SELECT 1 FROM audit_log")).length).toBe(before);
  });
});

describe("house location", () => {
  const AT_HOUSE = "40.7960,-74.3150,15";
  const AT_HOME = "40.7357,-74.1724,10";
  const setHouse = () => db.query("UPDATE residences SET latitude = 40.7959, longitude = -74.3149 WHERE id = $1", [w.houseA]);

  it("doesn't check anything until the house has a location", async () => {
    expect((await request(app).get("/me").set("Authorization", await as(w.staff))).status).toBe(200);
  });

  it("lets staff in at the house and keeps them out from home", async () => {
    await setHouse();
    const me = await request(app).get("/me").set("Authorization", await as(w.staff)).set("X-AideIQ-Location", AT_HOUSE);
    expect(me.status).toBe(200);
    expect(me.body.location_required).toBe(true);
    const away = await request(app).get("/reports").set("Authorization", await as(w.staff)).set("X-AideIQ-Location", AT_HOME);
    expect(away.status).toBe(403);
    expect(away.body.error.code).toBe("off_site");
    expect(away.body.error.message).toMatch(/You can only use AideIQ at House A\. You're about \d/);
    const none = await request(app).get("/reports").set("Authorization", await as(w.staff));
    expect(none.body.error.code).toBe("location_needed");
  });

  it("doesn't limit supervisors to the house", async () => {
    await setHouse();
    expect((await request(app).get("/reports").set("Authorization", await as(w.supervisor))).status).toBe(200);
  });

  it("lets a supervisor set the house location from where they stand", async () => {
    const sup = await as(w.supervisor);
    const rough = await request(app).put("/residence/location").set("Authorization", sup).send({ latitude: 40.8, longitude: -74.3, accuracy_m: 400 });
    expect(rough.status).toBe(400);
    const set = await request(app).put("/residence/location").set("Authorization", sup).send({ latitude: 40.7959, longitude: -74.3149, accuracy_m: 12, radius_m: 200 });
    expect(set.body).toMatchObject({ latitude: 40.7959, longitude: -74.3149, radius_m: 200 });
    expect((await request(app).put("/residence/location").set("Authorization", await as(w.staff)).set("X-AideIQ-Location", AT_HOUSE).send({ latitude: 1, longitude: 1, accuracy_m: 5 })).status).toBe(403);
    const cleared = await request(app).delete("/residence/location").set("Authorization", sup);
    expect(cleared.body.latitude).toBeNull();
    const actions = (await q<{ action: string }>("SELECT action FROM audit_log WHERE user_id = $1", [w.supervisor])).map((r) => r.action);
    expect(actions).toEqual(expect.arrayContaining(["residence.location_set", "residence.location_cleared"]));
  });
});

describe("staff list", () => {
  it("gives supervisors the staff in their own house only", async () => {
    const res = await request(app).get("/staff").set("Authorization", await as(w.supervisor));
    expect(res.status).toBe(200);
    expect(res.body.staff.map((s: { display_name: string }) => s.display_name).sort()).toEqual(["Off Shift", "Staff One", "Staff Two"]);
  });

  it("is not open to staff", async () => {
    expect((await request(app).get("/staff").set("Authorization", await as(w.staff))).status).toBe(403);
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

  it("takes the guardian call as typed on the house clock and stores it as an instant", async () => {
    // The phone sends what staff typed, with no zone, so a phone set to another zone can't move it.
    const reportId = await draft({ ...COMPLETE, guardian_notified_at: "2026-11-04T16:20", guardian_notified_by: "phone" });
    const res = await request(app).get(`/reports/${reportId}`).set("Authorization", await as(w.staff));
    expect(res.body.fields.guardian_notified_at).toBe("2026-11-04T21:20:00.000Z");
    expect(res.body.warnings).toEqual([]);

    const late = await request(app)
      .patch(`/reports/${reportId}`)
      .set("Authorization", await as(w.staff))
      .send({ fields: { guardian_notified_at: "2026-11-04T16:31" } });
    expect(late.status).toBe(200);
    expect(late.body.fields.guardian_notified_at).toBe("2026-11-04T21:31:00.000Z");
    expect(late.body.warnings).toEqual(["guardian_notice_over_2_hours"]);
  });

  it("refuses a guardian call at a time the clocks skipped", async () => {
    const reportId = await draft();
    const res = await request(app)
      .patch(`/reports/${reportId}`)
      .set("Authorization", await as(w.staff))
      .send({ fields: { guardian_notified_at: "2026-03-08T02:30" } });
    expect(res.status).toBe(400);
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

describe("plain summary columns", () => {
  type Plain = { incident_type: string | null; incident_date: string | null; ddd_code: string | null; summary_filled: boolean };
  const plain = async (reportId: string) =>
    (await q<Plain>(
      "SELECT incident_type, to_char(incident_date, 'YYYY-MM-DD') AS incident_date, ddd_code, summary_filled FROM reports WHERE id = $1",
      [reportId],
    ))[0]!;

  it("keeps the type, date and code in plain columns as the report is written", async () => {
    const reportId = await draft({ ...COMPLETE, incident_type: "Injury" });
    expect(await plain(reportId)).toEqual({ incident_type: "Injury", incident_date: "2026-11-04", ddd_code: null, summary_filled: true });

    await request(app).patch(`/reports/${reportId}`).set("Authorization", await as(w.staff))
      .send({ fields: { incident_type: "Medical", incident_date: "2026-11-03" } }).expect(200);
    expect(await plain(reportId)).toMatchObject({ incident_type: "Medical", incident_date: "2026-11-03" });

    await request(app).post(`/reports/${reportId}/submit`).set("Authorization", await as(w.staff)).expect(200);
    await request(app).patch(`/reports/${reportId}`).set("Authorization", await as(w.supervisor))
      .send({ fields: { ddd_code: "MD110" } }).expect(200);
    expect((await plain(reportId)).ddd_code).toBe("MD110");
  });

  it("never copies a typed type into the plain column", async () => {
    // Anything off the fixed list is free text, which could hold a name.
    const reportId = await draft({ ...COMPLETE, incident_type: "Fall, Jane Doe hit her head" });
    expect((await plain(reportId)).incident_type).toBe("Other");
    const [row] = await q<{ r: string }>("SELECT row_to_json(reports)::text AS r FROM reports WHERE id = $1", [reportId]);
    expect(row!.r).not.toContain("Jane");
  });

  it("clears the plain column when the answer is cleared", async () => {
    const reportId = await draft();
    await request(app).patch(`/reports/${reportId}`).set("Authorization", await as(w.staff))
      .send({ fields: { incident_type: null, incident_date: null } }).expect(200);
    expect(await plain(reportId)).toMatchObject({ incident_type: null, incident_date: null });
  });

  it("fills in reports saved before the columns existed, approved ones included, and nothing else", async () => {
    const draftId = await draft({ ...COMPLETE, incident_type: "Elopement" });
    const approvedId = await submitted();
    await request(app).patch(`/reports/${approvedId}`).set("Authorization", await as(w.supervisor))
      .send({ fields: { incident_type: "Injury", ddd_code: "IN114", guardian_notified_at: "2026-11-04T20:00:00Z", guardian_notified_by: "phone" } })
      .expect(200);
    await request(app).post(`/reports/${approvedId}/approve`).set("Authorization", await as(w.supervisor))
      .send({ confirmed_level: "B" }).expect(200);

    // Make both look like reports from before this release.
    await db.query("ALTER TABLE reports DISABLE TRIGGER reports_locked");
    await db.query("UPDATE reports SET incident_type = NULL, incident_date = NULL, ddd_code = NULL, summary_filled = false");
    await db.query("ALTER TABLE reports ENABLE TRIGGER reports_locked");
    const before = await q<{ id: string; updated_at: Date }>("SELECT id, updated_at FROM reports ORDER BY id");

    const cipher = new FieldCipher(config.DATA_ENCRYPTION_KEY);
    expect(await fillMissingSummaries(db, cipher, 1)).toBe(2);
    expect(await plain(draftId)).toEqual({ incident_type: "Elopement", incident_date: "2026-11-04", ddd_code: null, summary_filled: true });
    expect(await plain(approvedId)).toEqual({ incident_type: "Injury", incident_date: "2026-11-04", ddd_code: "IN114", summary_filled: true });
    // Filling in a summary is not an edit.
    expect(await q("SELECT id, updated_at FROM reports ORDER BY id")).toEqual(before);
    expect(await fillMissingSummaries(db, cipher)).toBe(0);
  });

  it("still never lets an approved report change, summary or not", async () => {
    const reportId = await submitted();
    await request(app).patch(`/reports/${reportId}`).set("Authorization", await as(w.supervisor))
      .send({ fields: { ddd_code: "IN114", guardian_notified_at: "2026-11-04T20:00:00Z", guardian_notified_by: "phone" } }).expect(200);
    await request(app).post(`/reports/${reportId}/approve`).set("Authorization", await as(w.supervisor))
      .send({ confirmed_level: "B" }).expect(200);

    // Once filled, the summary is locked with the rest.
    await expect(db.query("UPDATE reports SET ddd_code = 'IN116' WHERE id = $1", [reportId])).rejects.toThrow(/cannot be changed/);

    // A report from before this release may have its summary filled once, but not alongside any other change.
    await db.query("ALTER TABLE reports DISABLE TRIGGER reports_locked");
    await db.query("UPDATE reports SET summary_filled = false, ddd_code = NULL WHERE id = $1", [reportId]);
    await db.query("ALTER TABLE reports ENABLE TRIGGER reports_locked");
    await expect(
      db.query("UPDATE reports SET summary_filled = true, ddd_code = 'IN114', confirmed_level = 'A' WHERE id = $1", [reportId]),
    ).rejects.toThrow(/cannot be changed/);
    await expect(db.query("UPDATE reports SET ddd_code = 'IN114' WHERE id = $1", [reportId])).rejects.toThrow(/cannot be changed/);
    await expect(db.query("DELETE FROM reports WHERE id = $1", [reportId])).rejects.toThrow(/cannot be changed/);
  });
});

describe("voice recording", () => {
  // A stand in for Azure in tests only. The running app has no pretend mode.
  class StubVoice implements Transcriber, Writer {
    readonly name = "stub";
    calls = 0;
    // Unless a test gives its own quotes, every answer cites the whole transcript, which is always found.
    constructor(
      private readonly transcript: string,
      private readonly raw: Partial<RawExtraction> = {},
      private readonly fail?: "transcribe" | "extract",
      private readonly quotes?: Partial<RawExtraction["evidence"]>,
    ) {}
    async transcribe() {
      this.calls++;
      if (this.fail === "transcribe") throw new VoiceError("speech service returned 500");
      return this.transcript;
    }
    async extract() {
      if (this.fail === "extract") throw new VoiceError("language service returned 429");
      const answers = { ...NOTHING, ...this.raw };
      const evidence = Object.fromEntries(
        Object.keys(NOTHING.evidence).map((k) => {
          const given = this.quotes?.[k as EvidenceKey];
          const answered = answers[k as EvidenceKey] !== null;
          return [k, given !== undefined ? given : answered ? this.transcript : null];
        }),
      ) as RawExtraction["evidence"];
      return { ...answers, evidence };
    }
  }

  const NOTHING: RawExtraction = {
    incident_date: null, incident_time: null, location: null, incident_type: null, description: null,
    antecedent: null, actions_taken: null, injury_occurred: null, injury_level: null, injury_description: null,
    medical_attention: null, called_911: null, law_enforcement_notified: null, guardian_notified_time: null,
    guardian_notified_by: null, witnesses: null, suggested_level: null,
    evidence: {
      incident_date: null, incident_time: null, location: null, incident_type: null, description: null, antecedent: null,
      actions_taken: null, injury_occurred: null, injury_level: null, injury_description: null, medical_attention: null,
      called_911: null, law_enforcement_notified: null, guardian_notified_time: null, guardian_notified_by: null, witnesses: null,
    },
  };
  const NOW = new Date("2026-11-04T21:00:00Z"); // 4pm in New Jersey
  // One stub plays both halves unless a test hands in a separate transcriber and writer.
  const both = (stub: StubVoice): Voice => ({ transcriber: stub, writer: stub });
  const voiceApp = (service: StubVoice | Voice | null) =>
    createApp(config, db, undefined, service instanceof StubVoice ? both(service) : service, () => NOW);
  const AUDIO = Buffer.from("RIFF fake wav bytes");

  const record = async (a: ReturnType<typeof createApp>, reportId: string, user = w.staff) =>
    request(a).post(`/reports/${reportId}/recording`).set("Authorization", await as(user)).set("Content-Type", "audio/wav").send(AUDIO);

  it("fills blank questions from what staff said", async () => {
    const reportId = await draft({ location: "Kitchen" });
    const stub = new StubVoice("At about 2:30 today A.B. tripped in the hallway...", {
      incident_date: "2026-11-04",
      incident_time: "14:30",
      location: "Hallway",
      incident_type: "Fall",
      description: "The individual tripped over a rug and fell onto their left knee.",
      actions_taken: "Helped them sit, checked the knee, applied ice.",
      injury_occurred: true,
      injury_level: "minor",
      injury_description: "Red mark on the left knee.",
      medical_attention: false,
      guardian_notified_time: "15:10",
      guardian_notified_by: "phone",
      suggested_level: "B",
    });
    const res = await record(voiceApp(stub), reportId);
    expect(res.status).toBe(200);
    // Staff typed Kitchen first, so the recording does not overwrite it.
    expect(res.body.fields.location).toBe("Kitchen");
    expect(res.body.filled_from_recording).not.toContain("location");
    expect(res.body.filled_from_recording).toContain("description");
    expect(res.body.fields.guardian_notified_at).toBe("2026-11-04T20:10:00.000Z");
    expect(res.body.suggested_level).toBe("B");
    expect(res.body.transcript).toMatch(/tripped in the hallway/);
    expect(res.body.missing_fields).toEqual([]);
    expect(res.body.warnings).toEqual([]);
    // The recording said "Fall", which isn't on the list, so it is counted as Other.
    const [row] = await q("SELECT incident_type, to_char(incident_date, 'YYYY-MM-DD') AS incident_date FROM reports WHERE id = $1", [reportId]);
    expect(row).toEqual({ incident_type: "Other", incident_date: "2026-11-04" });
  });

  it("keeps an answer only when its quote is really in the transcript", async () => {
    const reportId = await draft({});
    const said = "She slipped in the hallway by the bathroom. Nobody was hurt.";
    const stub = new StubVoice(said, { location: "Hallway", injury_occurred: false, incident_type: "Fall", medical_attention: true }, undefined, {
      location: "slipped in the hallway",
      injury_occurred: "nobody was hurt",
      incident_type: "she fell down the stairs", // not said
      medical_attention: null, // no quote at all
    });
    const res = await record(voiceApp(stub), reportId);
    expect(res.status).toBe(200);
    expect(res.body.fields).toEqual({ location: "Hallway", injury_occurred: false });
    expect(res.body.evidence).toEqual({ location: "slipped in the hallway", injury_occurred: "Nobody was hurt" });
  });

  it("does not accept a quote stitched across two sentences", async () => {
    const reportId = await draft({});
    const stub = new StubVoice("Was she hurt? No. Her knee is bleeding.", { injury_occurred: false }, undefined, { injury_occurred: "no her knee is bleeding" });
    const res = await record(voiceApp(stub), reportId);
    expect(res.body.fields.injury_occurred).toBeUndefined();
  });

  it("forgets the quote once someone changes that answer", async () => {
    const reportId = await draft({});
    await record(voiceApp(new StubVoice("It happened in the kitchen near the sink.", { location: "Kitchen" })), reportId);
    const res = await request(app).patch(`/reports/${reportId}`).set("Authorization", await as(w.staff)).send({ fields: { location: "Dining room" } });
    expect(res.body.evidence).toEqual({});
  });

  it("drops values that fail validation instead of fixing them", async () => {
    const reportId = await draft({});
    const stub = new StubVoice("something happened", { incident_time: "half past two", injury_level: "severe", location: "  Van  ", suggested_level: "C" });
    const res = await record(voiceApp(stub), reportId);
    expect(res.status).toBe(200);
    expect(res.body.fields).toEqual({ location: "Van" });
    expect(res.body.suggested_level).toBeNull();
  });

  it("does not keep injury details when the recording says no one was hurt", async () => {
    const reportId = await draft({});
    const stub = new StubVoice("no one was hurt", { injury_occurred: false, injury_level: "minor", injury_description: "none" });
    const res = await record(voiceApp(stub), reportId);
    expect(res.body.fields).toEqual({ injury_occurred: false });
  });

  it("adds a second recording to the transcript", async () => {
    const reportId = await draft({});
    await record(voiceApp(new StubVoice("First part.")), reportId);
    const res = await record(voiceApp(new StubVoice("Second part.")), reportId);
    expect(res.body.transcript).toBe("First part.\n\nSecond part.");
  });

  it("leaves the report untouched when speech fails", async () => {
    const reportId = await draft({ location: "Kitchen" });
    const res = await record(voiceApp(new StubVoice("", {}, "transcribe")), reportId);
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe("voice_failed");
    const after = await request(app).get(`/reports/${reportId}`).set("Authorization", await as(w.staff));
    expect(after.body.fields).toEqual({ location: "Kitchen" });
    expect(after.body.transcript).toBeNull();
  });

  it("leaves the report untouched when extraction fails", async () => {
    const reportId = await draft({});
    const res = await record(voiceApp(new StubVoice("words", {}, "extract")), reportId);
    expect(res.status).toBe(502);
    const after = await request(app).get(`/reports/${reportId}`).set("Authorization", await as(w.staff));
    expect(after.body.transcript).toBeNull();
  });

  it("hands the transcript from the transcriber to the writer, two separate services", async () => {
    const reportId = await draft({});
    const heard: string[] = [];
    const res = await record(voiceApp({
      transcriber: { name: "speech", transcribe: async () => "It happened in the kitchen." },
      writer: {
        name: "words",
        extract: async (transcript) => {
          heard.push(transcript);
          return new StubVoice(transcript, { location: "Kitchen" }).extract();
        },
      },
    }), reportId);
    expect(res.status).toBe(200);
    expect(heard).toEqual(["It happened in the kitchen."]);
    expect(res.body.fields).toEqual({ location: "Kitchen" });
    expect(res.body.evidence.location).toMatch(/^It happened in the kitchen/);
  });

  it("names the half that failed by which call failed, and never calls the writer after speech fails", async () => {
    const reportId = await draft({});
    let writerCalls = 0;
    const writer: Writer = { name: "words", extract: async () => { writerCalls++; return new StubVoice("x").extract(); } };
    const speechDown = await record(voiceApp({ transcriber: new StubVoice("", {}, "transcribe"), writer }), reportId);
    expect(speechDown.status).toBe(502);
    expect(speechDown.body.error.details).toEqual({ stage: "transcribe" });
    expect(writerCalls).toBe(0);

    const writerDown = await record(voiceApp({ transcriber: new StubVoice("words"), writer: new StubVoice("words", {}, "extract") }), reportId);
    expect(writerDown.status).toBe(502);
    expect(writerDown.body.error.details).toEqual({ stage: "extract" });
  });

  it("says so when the recording is silent", async () => {
    const reportId = await draft({});
    const res = await record(voiceApp(new StubVoice("")), reportId);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("no_speech");
  });

  it("answers 503 when voice is not set up, with no pretend transcript", async () => {
    const reportId = await draft({});
    const res = await record(voiceApp(null), reportId);
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("voice_unavailable");
    const me = await request(voiceApp(null)).get("/me").set("Authorization", await as(w.staff));
    expect(me.body.voice_enabled).toBe(false);
    expect(me.body.shift_grace_minutes).toBe(30);
  });

  it("checks access before sending audio anywhere", async () => {
    const reportId = await submitted();
    const stub = new StubVoice("words");
    expect((await record(voiceApp(stub), reportId)).status).toBe(404);
    const other = await draft({});
    expect((await record(voiceApp(stub), other, w.staff2)).status).toBe(404);
    expect((await record(voiceApp(stub), other, w.supervisor)).status).toBe(403);
    expect(stub.calls).toBe(0);
  });

  it("refuses a body that is not audio", async () => {
    const reportId = await draft({});
    const res = await request(voiceApp(new StubVoice("x"))).post(`/reports/${reportId}/recording`).set("Authorization", await as(w.staff)).send({ fields: {} });
    expect(res.status).toBe(415);
  });

  it("limits recordings per person, since each one costs money", async () => {
    const tight = createApp({ ...config, RECORDINGS_PER_MINUTE: 2 }, db, undefined, both(new StubVoice("It happened in the kitchen.")), () => NOW);
    const reportId = await draft({});
    expect((await record(tight, reportId)).status).toBe(200);
    expect((await record(tight, reportId)).status).toBe(200);
    const third = await record(tight, reportId);
    expect(third.status).toBe(429);
    expect(third.body.error.code).toBe("rate_limited");
  });

  it("writes the recording to the audit log", async () => {
    const reportId = await draft({});
    await record(voiceApp(new StubVoice("words")), reportId);
    const rows = await q<{ action: string }>("SELECT action FROM audit_log WHERE report_id = $1 ORDER BY id", [reportId]);
    expect(rows.map((r) => r.action)).toContain("report.record");
  });

  describe("in the background", () => {
    // Holds speech until the test lets it go, so a test can look while it is still processing.
    class GatedVoice extends StubVoice {
      private open!: () => void;
      private readonly gate = new Promise<void>((resolve) => (this.open = resolve));
      release() {
        this.open();
      }
      override async transcribe() {
        await this.gate;
        return super.transcribe();
      }
    }

    const send = async (a: ReturnType<typeof createApp>, reportId: string, user = w.staff) =>
      request(a).post(`/reports/${reportId}/recording`).set("Authorization", await as(user))
        .set("Content-Type", "audio/wav").set("Prefer", "respond-async").send(AUDIO);
    const check = async (a: ReturnType<typeof createApp>, reportId: string, recordingId: string, user = w.staff) =>
      request(a).get(`/reports/${reportId}/recordings/${recordingId}`).set("Authorization", await as(user));
    // Asks until the recording is no longer processing, the way the app will.
    async function outcome(a: ReturnType<typeof createApp>, reportId: string, recordingId: string) {
      for (let i = 0; i < 100; i++) {
        const res = await check(a, reportId, recordingId);
        expect(res.status).toBe(200);
        if (res.body.status !== "processing") return res;
        await new Promise((r) => setTimeout(r, 20));
      }
      throw new Error("recording never finished");
    }

    it("answers at once, then fills the blank questions once processing is done", async () => {
      const reportId = await draft({ location: "Kitchen" });
      const stub = new GatedVoice("She slipped in the hallway and nobody was hurt.", { location: "Hallway", incident_type: "Fall", injury_occurred: false, suggested_level: "B" });
      const a = voiceApp(stub);

      const sent = await send(a, reportId);
      expect(sent.status).toBe(202);
      expect(sent.headers["preference-applied"]).toBe("respond-async");
      expect(sent.body.status).toBe("processing");
      expect(sent.headers.location).toBe(`/reports/${reportId}/recordings/${sent.body.id}`);

      const waiting = await check(a, reportId, sent.body.id);
      expect(waiting.body).toMatchObject({ status: "processing", filled_from_recording: null, error: null, report: null });
      const untouched = await request(a).get(`/reports/${reportId}`).set("Authorization", await as(w.staff));
      expect(untouched.body.transcript).toBeNull();

      stub.release();
      const done = await outcome(a, reportId, sent.body.id);
      expect(done.body.status).toBe("done");
      expect(done.body.filled_from_recording).toEqual(["incident_type", "injury_occurred"]);
      // Staff typed Kitchen first, so the recording still does not overwrite it.
      expect(done.body.report.fields).toEqual({ location: "Kitchen", incident_type: "Fall", injury_occurred: false });
      expect(done.body.report.suggested_level).toBe("B");
      expect(done.body.report.transcript).toMatch(/slipped in the hallway/);

      const actions = await q<{ action: string }>("SELECT action FROM audit_log WHERE report_id = $1 ORDER BY id", [reportId]);
      expect(actions.map((r) => r.action)).toEqual(expect.arrayContaining(["report.record", "report.view"]));
      // Only the outcome is kept about the recording, never what was said.
      const kept = await q("SELECT * FROM recordings WHERE id = $1", [sent.body.id]);
      expect(JSON.stringify(kept)).not.toMatch(/hallway|slipped|Fall/i);
    });

    it("keeps the error when speech fails and leaves the report untouched", async () => {
      const reportId = await draft({ location: "Kitchen" });
      const a = voiceApp(new StubVoice("", {}, "transcribe"));
      const sent = await send(a, reportId);
      expect(sent.status).toBe(202);
      const res = await outcome(a, reportId, sent.body.id);
      expect(res.body.status).toBe("failed");
      expect(res.body.error).toEqual({ code: "voice_failed", stage: "transcribe", message: expect.stringMatching(/still on your phone/) });
      expect(res.body.report).toBeNull();
      const after = await request(a).get(`/reports/${reportId}`).set("Authorization", await as(w.staff));
      expect(after.body.fields).toEqual({ location: "Kitchen" });
      expect(after.body.transcript).toBeNull();
    });

    it("says so when the recording was silent", async () => {
      const reportId = await draft({});
      const a = voiceApp(new StubVoice(""));
      const res = await outcome(a, reportId, (await send(a, reportId)).body.id);
      expect(res.body.error.code).toBe("no_speech");
    });

    it("adds nothing when the report was sent before the recording was done", async () => {
      const reportId = await draft();
      const stub = new GatedVoice("It happened in the van.", { antecedent: "Riding in the van" });
      const a = voiceApp(stub);
      const sent = await send(a, reportId);
      expect((await request(a).post(`/reports/${reportId}/submit`).set("Authorization", await as(w.staff))).status).toBe(200);
      stub.release();
      const res = await outcome(a, reportId, sent.body.id);
      expect(res.body.error.code).toBe("not_editable");
      const [row] = await q<{ transcript_enc: string | null }>("SELECT transcript_enc FROM reports WHERE id = $1", [reportId]);
      expect(row!.transcript_enc).toBeNull();
    });

    it("checks access before answering, and before sending audio anywhere", async () => {
      const stub = new StubVoice("words");
      const a = voiceApp(stub);
      expect((await send(a, await submitted())).status).toBe(404);
      expect((await send(a, await draft({}), w.staff2)).status).toBe(404);
      expect(stub.calls).toBe(0);
      expect(await q("SELECT 1 FROM recordings")).toHaveLength(0);
    });

    it("shows a recording only to the person who sent it", async () => {
      const reportId = await draft({});
      const a = voiceApp(new StubVoice("words"));
      const sent = await send(a, reportId);
      await outcome(a, reportId, sent.body.id);
      expect((await check(a, reportId, sent.body.id, w.staff2)).status).toBe(404);
      expect((await check(a, reportId, sent.body.id, w.supervisor)).status).toBe(403);
      expect((await check(a, await draft({}), sent.body.id)).status).toBe(404);
      expect((await check(a, reportId, "not-a-uuid")).status).toBe(404);
    });

    it("gives up on a recording that never finished, so the app stops waiting", async () => {
      const reportId = await draft({});
      const recordingId = await id(
        "INSERT INTO recordings (report_id, created_by, created_at) VALUES ($1, $2, now() - interval '10 minutes') RETURNING id",
        [reportId, w.staff],
      );
      const res = await check(voiceApp(new StubVoice("words")), reportId, recordingId);
      expect(res.body.status).toBe("failed");
      expect(res.body.error.code).toBe("timed_out");
    });

    it("is not slowed by the per minute recording limit when the app checks back", async () => {
      const tight = createApp({ ...config, RECORDINGS_PER_MINUTE: 1 }, db, undefined, both(new StubVoice("words")), () => NOW);
      const reportId = await draft({});
      const sent = await send(tight, reportId);
      expect(sent.status).toBe(202);
      for (let i = 0; i < 3; i++) expect((await check(tight, reportId, sent.body.id)).status).toBe(200);
    });
  });
});

describe("PDF export", () => {
  async function approved(fields: object = { ...COMPLETE, ddd_code: "IN216", guardian_notified_at: "2026-11-04T20:00:00Z", guardian_notified_by: "phone" }) {
    const reportId = await draft(fields);
    await request(app).post(`/reports/${reportId}/submit`).set("Authorization", await as(w.staff)).expect(200);
    await request(app).post(`/reports/${reportId}/approve`).set("Authorization", await as(w.supervisor)).send({ confirmed_level: "B" }).expect(200);
    return reportId;
  }
  const pdfText = async (buf: Buffer) => {
    const { PDFParse } = await import("pdf-parse");
    const parser = new PDFParse({ data: new Uint8Array(buf) });
    const out = await parser.getText();
    await parser.destroy();
    return out.text as string;
  };
  const getPdf = async (reportId: string, user = w.supervisor) =>
    request(app).get(`/reports/${reportId}/pdf`).set("Authorization", await as(user)).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => cb(null, Buffer.concat(chunks)));
    });

  it("exports the approved report with everything the state asks for", async () => {
    const reportId = await approved();
    const res = await getPdf(reportId);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("application/pdf");
    expect(res.headers["content-disposition"]).toMatch(/^attachment; filename="incident-T-1-\d{4}-\d{2}-\d{2}\.pdf"$/);
    expect(res.headers["cache-control"]).toBe("no-store");
    const text = await pdfText(res.body);
    for (const expected of ["Unusual Incident Report", "Test Agency", "House A", "A.A.", "ID T-1", "IN216, Self injury, major", "Fall", "Living room",
      "Demo client slipped", "Staff One", "Supervisor A", "By phone", "Page 1 of 1", "Confidential"]) {
      expect(text).toContain(expected);
    }
    expect(text).toMatch(/LEVEL\s+B/);
  });

  it("keeps typed punctuation readable and runs long reports onto more pages", async () => {
    const long = "She said “I’m fine” — then sat down. ".repeat(120).trim();
    const reportId = await approved({ ...COMPLETE, description: long.slice(0, 5000), ddd_code: "IN216", guardian_notified_at: "2026-11-04T20:00:00Z", guardian_notified_by: "phone" });
    const text = await pdfText((await getPdf(reportId)).body);
    expect(text).toContain(`She said "I'm fine" - then sat down.`);
    expect(text).toMatch(/Page 2 of \d/);
  });

  it("notes a late guardian call", async () => {
    const reportId = await approved({ ...COMPLETE, ddd_code: "IN216", guardian_notified_at: "2026-11-04T23:00:00Z", guardian_notified_by: "phone" });
    expect(await pdfText((await getPdf(reportId)).body)).toContain("more than 2 hours after the incident");
  });

  it("only exports approved reports", async () => {
    const reportId = await submitted();
    const res = await request(app).get(`/reports/${reportId}/pdf`).set("Authorization", await as(w.supervisor));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("not_approved");
  });

  it("is for supervisors in the same house only, and is audited", async () => {
    const reportId = await approved();
    expect((await request(app).get(`/reports/${reportId}/pdf`).set("Authorization", await as(w.staff))).status).toBe(403);
    expect((await request(app).get(`/reports/${reportId}/pdf`).set("Authorization", await as(w.otherSupervisor))).status).toBe(404);
    await getPdf(reportId);
    const rows = await q<{ action: string }>("SELECT action FROM audit_log WHERE report_id = $1", [reportId]);
    expect(rows.filter((r) => r.action === "report.export")).toHaveLength(1);
  });
});
