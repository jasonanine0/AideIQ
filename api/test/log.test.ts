import { randomBytes } from "node:crypto";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { hashPassword } from "../src/auth/passwords.js";
import { issueLocalToken } from "../src/auth/tokens.js";
import { loadConfig } from "../src/config.js";
import { migrate } from "../src/db/migrate.js";
import { createPool, type Db } from "../src/db/pool.js";
import { log, setLogWriter } from "../src/log.js";
import { VoiceError, type Voice } from "../src/voice/service.js";
import type { EvidenceKey, RawExtraction } from "../src/voice/extract.js";

// Its own database schema, so it can run beside the other API tests. Password mode, so a real
// sign in with a password goes through the log too.
const SECRET = "a-password-mode-secret-of-32-characters";
const DB_URL = process.env.TEST_DATABASE_URL!;
const config = loadConfig({
  NODE_ENV: "test",
  DATABASE_URL: DB_URL,
  DATA_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  AUTH_MODE: "password",
  AUTH_JWT_SECRET: SECRET,
  RATE_LIMIT_PER_MINUTE: "100000",
  RECORDINGS_PER_MINUTE: "100000",
  LOGIN_ATTEMPTS_PER_15_MIN: "1000",
});

// Every word a person types or says in these tests carries this mark, so finding it anywhere in
// the log means something leaked. It is made up and matches nothing else in the API.
const MARK = "quillfeather";
const PASSWORD = `${MARK} horse battery staple`;

let db: Db;
let lines: string[] = [];
let restoreWriter: (line: string) => void;
let w: { staff: string; supervisor: string; client: string };

const id = async (sql: string, params: unknown[]) => (await db.query(sql, params)).rows[0].id as string;
const as = async (userId: string) => `Bearer ${await issueLocalToken(SECRET, userId)}`;
// The request line is written when the response has gone, which can be a moment after the
// client has it.
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const entries = () => lines.map((line) => JSON.parse(line) as Record<string, unknown>);
const requestLines = () => entries().filter((e) => e.event === "request");

beforeAll(async () => {
  db = createPool(DB_URL);
  await db.query("CREATE SCHEMA IF NOT EXISTS log_test");
  await db.query("SET search_path TO log_test");
  db.on("connect", (c) => void c.query("SET search_path TO log_test, public"));
  await db.query("DROP SCHEMA log_test CASCADE; CREATE SCHEMA log_test;");
  await migrate(db);
});
afterAll(async () => {
  await db.query("DROP SCHEMA IF EXISTS log_test CASCADE");
  await db.end();
});

beforeEach(async () => {
  lines = [];
  restoreWriter = setLogWriter((line) => lines.push(line));
  await db.query("ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_update");
  await db.query("ALTER TABLE reports DISABLE TRIGGER reports_locked");
  await db.query("TRUNCATE audit_log, reports, clients, shifts, users, residences, agencies CASCADE");
  await db.query("ALTER TABLE audit_log ENABLE TRIGGER audit_log_no_update");
  await db.query("ALTER TABLE reports ENABLE TRIGGER reports_locked");
  const agency = await id("INSERT INTO agencies (name) VALUES ('Log Test Agency') RETURNING id", []);
  const house = await id("INSERT INTO residences (agency_id, name) VALUES ($1, 'House L') RETURNING id", [agency]);
  const user = async (role: string, name: string, email: string) =>
    id(
      "INSERT INTO users (agency_id, residence_id, role, display_name, email, password_hash) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
      [agency, house, role, name, email, await hashPassword(PASSWORD)],
    );
  w = {
    staff: await user("staff", `Pat ${MARK}`, `${MARK}.staff@demo.aideiq.app`),
    supervisor: await user("supervisor", `Sam ${MARK}`, `${MARK}.sup@demo.aideiq.app`),
    client: await id(
      "INSERT INTO clients (agency_id, residence_id, agency_client_id, initials) VALUES ($1, $2, 'L-1', 'Q.F.') RETURNING id",
      [agency, house],
    ),
  };
  await db.query(
    "INSERT INTO shifts (user_id, starts_at, ends_at) VALUES ($1, now() - interval '1 hour', now() + interval '1 hour')",
    [w.staff],
  );
});
afterEach(() => {
  setLogWriter(restoreWriter);
  vi.restoreAllMocks();
});

describe("log lines", () => {
  it("are one JSON object each, with the time, level and event, and leave out fields that don't apply", () => {
    log("warn", "something_happened", { count: 2, missing: undefined, ok: false });
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain("\n");
    const entry = JSON.parse(lines[0]!);
    expect(entry).toEqual({ time: expect.any(String), level: "warn", event: "something_happened", count: 2, ok: false });
    expect(new Date(entry.time).toISOString()).toBe(entry.time);
  });
});

describe("request ids", () => {
  const app = () => createApp(config, db, undefined, null);

  it("gives each request its own id, sends it back, and logs one line with it", async () => {
    const first = await request(app()).get("/health");
    const second = await request(app()).get("/health");
    await settle();
    const a = first.headers["x-request-id"];
    const b = second.headers["x-request-id"];
    expect(a).toMatch(/^[0-9a-f-]{36}$/);
    expect(b).not.toBe(a);
    expect(requestLines()).toEqual([
      { time: expect.any(String), level: "info", event: "request", request_id: a, method: "GET", route: "/health", status: 200, ms: expect.any(Number) },
      { time: expect.any(String), level: "info", event: "request", request_id: b, method: "GET", route: "/health", status: 200, ms: expect.any(Number) },
    ]);
  });

  it("keeps an id passed in from in front of the API, so one request can be followed across services", async () => {
    const res = await request(app()).get("/health").set("X-Request-Id", "azfd-7c1e2a90-0001");
    await settle();
    expect(res.headers["x-request-id"]).toBe("azfd-7c1e2a90-0001");
    expect(requestLines()[0]!.request_id).toBe("azfd-7c1e2a90-0001");
  });

  it("replaces a passed id that doesn't look like one, so it can't be used to write into the log", async () => {
    for (const passed of [`${MARK} said something`, "short", "x".repeat(65), `abc12345"}{"level":"error`]) {
      const res = await request(app()).get("/health").set("X-Request-Id", passed);
      expect(res.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
    }
    await settle();
    expect(lines.join("\n")).not.toContain(MARK);
    expect(lines.join("\n")).not.toContain("short");
  });

  it("names the route as written, with who asked, never the address or query", async () => {
    const reportId = "6b1f7f43-3a4b-4c8e-9d55-2f0c8d1e9a10";
    await request(app()).get(`/reports/${reportId}`).set("Authorization", await as(w.supervisor));
    await request(app()).get("/reports?status=draft").set("Authorization", await as(w.staff));
    await request(app()).get("/shifts?days=14").set("Authorization", await as(w.supervisor));
    await request(app()).get(`/nothing/here/${MARK}`);
    await request(app()).get("/reports");
    await settle();
    const seen = requestLines().map(({ route, status, role, user_id }) => ({ route, status, role, user_id }));
    expect(seen).toEqual([
      { route: "/reports/:id", status: 404, role: "supervisor", user_id: w.supervisor },
      { route: "/reports", status: 200, role: "staff", user_id: w.staff },
      { route: "/shifts", status: 200, role: "supervisor", user_id: w.supervisor },
      // Nothing matched, so there is no route to name, and the typed path stays out.
      { route: null, status: 404, role: undefined, user_id: undefined },
      { route: null, status: 401, role: undefined, user_id: undefined },
    ]);
    expect(lines.join("\n")).not.toContain(reportId);
    expect(lines.join("\n")).not.toContain("status=");
  });

  it("puts the same id on the request line and the error line when something breaks", async () => {
    // A database fault part way through a request.
    const broken = createApp(config, db, undefined, null);
    const original = db.query.bind(db) as (...args: unknown[]) => Promise<unknown>;
    const query = vi.spyOn(db, "query").mockImplementation(((sql: unknown, ...rest: unknown[]) => {
      if (typeof sql === "string" && sql.startsWith("SELECT id, agency_client_id")) {
        return Promise.reject(Object.assign(new Error(`relation "${MARK}" does not exist`), { code: "42P01" }));
      }
      return original(sql, ...rest);
    }) as never);
    const res = await request(broken).get("/clients").set("Authorization", await as(w.staff));
    query.mockRestore();
    await settle();
    expect(res.status).toBe(500);
    const requestId = res.headers["x-request-id"];
    const error = entries().find((e) => e.event === "unhandled_error");
    expect(error).toEqual({
      time: expect.any(String), level: "error", event: "unhandled_error",
      request_id: requestId, method: "GET", route: "/clients", error: "Error", code: "42P01",
    });
    expect(requestLines()[0]).toMatchObject({ level: "error", request_id: requestId, status: 500, route: "/clients" });
    // The database's message quoted the value, and it never reached the log.
    expect(lines.join("\n")).not.toContain(MARK);
  });
});

describe("what people type and say never reaches the log", () => {
  // A stand in for Azure. Its transcript, answers and failures all carry the mark.
  const transcript = `${MARK} at about 2:30 the individual tripped on the rug in the hallway`;
  const answered = (raw: Partial<RawExtraction>, quoted = true): RawExtraction => {
    const keys = [
      "incident_date", "incident_time", "location", "incident_type", "description", "antecedent", "actions_taken",
      "injury_occurred", "injury_level", "injury_description", "medical_attention", "called_911",
      "law_enforcement_notified", "guardian_notified_time", "guardian_notified_by", "witnesses",
    ] as EvidenceKey[];
    const answers = Object.fromEntries(keys.map((k) => [k, raw[k as keyof RawExtraction] ?? null]));
    const evidence = Object.fromEntries(keys.map((k) => [k, answers[k] !== null ? (quoted ? transcript : `${MARK} never said`) : null]));
    return { ...answers, suggested_level: raw.suggested_level ?? null, evidence } as RawExtraction;
  };
  const voice = (behaviour: "works" | "unquoted" | "azure_fails" | "breaks"): Voice => ({
    transcriber: {
      name: "azure",
      async transcribe() {
        if (behaviour === "azure_fails") throw new VoiceError("speech service returned 500");
        if (behaviour === "breaks") throw new TypeError(`cannot read ${MARK}`);
        return transcript;
      },
    },
    writer: {
      name: "azure",
      async extract() {
        const raw = { location: `Hallway ${MARK}`, description: `${MARK} tripped on the rug`, suggested_level: "B" as const };
        return answered(raw, behaviour !== "unquoted");
      },
    },
  });
  const NOW = new Date("2026-11-04T21:00:00Z");
  const appWith = (v: Voice | null) => createApp(config, db, undefined, v, () => NOW);
  const record = async (a: ReturnType<typeof createApp>, reportId: string, prefer?: string) => {
    const req = request(a).post(`/reports/${reportId}/recording`).set("Authorization", await as(w.staff)).set("Content-Type", "audio/wav");
    if (prefer) req.set("Prefer", prefer);
    return req.send(Buffer.from(`RIFF ${MARK} audio bytes`));
  };

  it("through a whole report, from sign in to the PDF, including recordings that fail", async () => {
    const app = appWith(voice("works"));
    const staff = await as(w.staff);
    const sup = await as(w.supervisor);

    // Sign in with an email and password that both carry the mark, right and wrong.
    expect((await request(app).post("/auth/login").send({ email: `${MARK}.staff@demo.aideiq.app`, password: PASSWORD })).status).toBe(200);
    expect((await request(app).post("/auth/login").send({ email: `${MARK}.staff@demo.aideiq.app`, password: `${MARK} wrong` })).status).toBe(401);

    const created = await request(app).post("/reports").set("Authorization", staff).send({
      client_id: w.client,
      fields: { incident_type: "Fall", actions_taken: `${MARK} helped them sit and checked the knee` },
    });
    expect(created.status).toBe(201);
    const reportId = created.body.id as string;

    // A recording that works, one with answers it can't quote, one Azure refuses, and one that breaks.
    expect((await record(app, reportId)).status).toBe(200);
    expect((await record(appWith(voice("unquoted")), reportId)).status).toBe(200);
    expect((await record(appWith(voice("azure_fails")), reportId)).status).toBe(502);
    expect((await record(appWith(voice("breaks")), reportId)).status).toBe(500);

    // The same break in the background, where nothing waits on it.
    const queued = await record(appWith(voice("breaks")), reportId, "respond-async");
    expect(queued.status).toBe(202);
    for (let i = 0; i < 50; i++) {
      const check = await request(app).get(`/reports/${reportId}/recordings/${queued.body.id}`).set("Authorization", staff);
      if (check.body.status !== "processing") break;
      await settle();
    }

    // Typed answers, a body that isn't JSON, and an answer that fails validation.
    await request(app).patch(`/reports/${reportId}`).set("Authorization", staff).send({
      fields: {
        incident_date: "2026-11-04", incident_time: "14:30", injury_occurred: false, medical_attention: false,
        description: `${MARK} slipped while standing up from the couch`,
      },
    }).expect(200);
    await request(app).patch(`/reports/${reportId}`).set("Authorization", staff).set("Content-Type", "application/json")
      .send(`{"fields": {"description": "${MARK}`).expect(400);
    await request(app).patch(`/reports/${reportId}`).set("Authorization", staff).send({ fields: { injury_level: MARK } }).expect(400);

    // Sent, sent back with a note, changed, sent again, then approved and exported.
    await request(app).post(`/reports/${reportId}/submit`).set("Authorization", staff).expect(200);
    await request(app).post(`/reports/${reportId}/return`).set("Authorization", sup).send({ reason: `${MARK} say where in the hallway` }).expect(200);
    await request(app).patch(`/reports/${reportId}`).set("Authorization", staff).send({ fields: { location: `${MARK} by the front door` } }).expect(200);
    await request(app).post(`/reports/${reportId}/submit`).set("Authorization", staff).expect(200);
    await request(app).get(`/reports/${reportId}/history`).set("Authorization", sup).expect(200);
    await request(app).get(`/reports/${reportId}`).set("Authorization", sup).expect(200);
    await request(app).patch(`/reports/${reportId}`).set("Authorization", sup).send({
      fields: { ddd_code: "IN216", guardian_notified_at: "2026-11-04T15:00", guardian_notified_by: "phone" },
    }).expect(200);
    await request(app).post(`/reports/${reportId}/approve`).set("Authorization", sup).send({ confirmed_level: "B" }).expect(200);
    await request(app).get(`/reports/${reportId}/pdf`).set("Authorization", sup).expect(200);
    await settle();

    // Something was logged at every step, so the check below isn't passing on an empty log.
    const events = entries().map((e) => e.event);
    expect(events).toEqual(expect.arrayContaining([
      "request", "voice_dropped_unquoted", "voice_failed", "unhandled_error", "recording_failed",
    ]));
    expect(requestLines().length).toBeGreaterThanOrEqual(20);
    expect(entries().find((e) => e.event === "voice_dropped_unquoted")).toMatchObject({
      report_id: reportId, questions: "location,description",
    });
    expect(entries().find((e) => e.event === "voice_failed")).toMatchObject({ stage: "transcribe", provider: "azure", reason: "speech service returned 500" });
    // Every line belongs to a request, so it can be followed back to the one that caused it.
    for (const entry of entries()) expect(entry.request_id).toEqual(expect.any(String));

    const everything = lines.join("\n").toLowerCase();
    expect(everything).not.toContain(MARK);
    expect(everything).not.toContain("hallway");
    expect(everything).not.toContain("q.f.");
  });

  it("and nothing goes around the log to the console", async () => {
    const consoleCalls: unknown[] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => void consoleCalls.push(args));
    }
    const app = appWith(voice("unquoted"));
    const created = await request(app).post("/reports").set("Authorization", await as(w.staff)).send({
      client_id: w.client, fields: { description: `${MARK} tripped` },
    });
    await record(app, created.body.id);
    await record(appWith(voice("azure_fails")), created.body.id);
    await record(appWith(voice("breaks")), created.body.id);
    await settle();
    expect(consoleCalls).toEqual([]);
    expect(lines.length).toBeGreaterThan(0);
  });
});
