import { randomBytes } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { hashPassword } from "../src/auth/passwords.js";
import { loadConfig } from "../src/config.js";
import { migrate } from "../src/db/migrate.js";
import { createPool, type Db } from "../src/db/pool.js";

// Its own database schema, so it can run beside the report tests.
const DB_URL = process.env.TEST_DATABASE_URL!;
const base = {
  NODE_ENV: "test",
  DATABASE_URL: DB_URL,
  DATA_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  AUTH_MODE: "password",
  AUTH_JWT_SECRET: "a-password-mode-secret-of-32-characters",
  RATE_LIMIT_PER_MINUTE: "100000",
};
const PASSWORD = "correct horse battery";
let db: Db;
let app: ReturnType<typeof createApp>;
let staffId: string;

beforeAll(async () => {
  db = createPool(DB_URL);
  await db.query("CREATE SCHEMA IF NOT EXISTS auth_test");
  await db.query("SET search_path TO auth_test");
  db.on("connect", (c) => void c.query("SET search_path TO auth_test, public"));
  await db.query("DROP SCHEMA auth_test CASCADE; CREATE SCHEMA auth_test;");
  await migrate(db);
  app = createApp(loadConfig({ ...base, LOGIN_ATTEMPTS_PER_15_MIN: "1000" }), db);
});
afterAll(async () => {
  await db.query("DROP SCHEMA IF EXISTS auth_test CASCADE");
  await db.end();
});

beforeEach(async () => {
  await db.query("ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_update");
  await db.query("TRUNCATE audit_log, reports, clients, shifts, users, residences, agencies CASCADE");
  await db.query("ALTER TABLE audit_log ENABLE TRIGGER audit_log_no_update");
  const a = (await db.query("INSERT INTO agencies (name) VALUES ('A') RETURNING id")).rows[0].id;
  const h = (await db.query("INSERT INTO residences (agency_id, name) VALUES ($1, 'H') RETURNING id", [a])).rows[0].id;
  staffId = (
    await db.query(
      "INSERT INTO users (agency_id, residence_id, role, display_name, email, password_hash) VALUES ($1, $2, 'staff', 'Sam', 'Sam@Agency.org', $3) RETURNING id",
      [a, h, await hashPassword(PASSWORD)],
    )
  ).rows[0].id;
  await db.query("INSERT INTO shifts (user_id, starts_at, ends_at) VALUES ($1, now() - interval '1 hour', now() + interval '1 hour')", [staffId]);
});

const login = (email: string, password: string, a = app) => request(a).post("/auth/login").send({ email, password });

describe("email and password sign in", () => {
  it("signs in with the right password, ignoring email case, and the token works", async () => {
    const res = await login("sam@agency.org", PASSWORD);
    expect(res.status).toBe(200);
    const me = await request(app).get("/me").set("Authorization", `Bearer ${res.body.token}`);
    expect(me.body.display_name).toBe("Sam");
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    const wrongPassword = await login("sam@agency.org", "nope");
    const unknown = await login("nobody@agency.org", "nope");
    expect(wrongPassword.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrongPassword.body).toEqual(unknown.body);
  });

  it("locks the account after 5 wrong passwords, even for the right one", async () => {
    for (let i = 0; i < 5; i++) await login("sam@agency.org", "wrong");
    const res = await login("sam@agency.org", PASSWORD);
    expect(res.status).toBe(423);
    const actions = (await db.query("SELECT action FROM audit_log WHERE user_id = $1", [staffId])).rows.map((r) => r.action);
    expect(actions.filter((a) => a === "auth.failed")).toHaveLength(4);
    expect(actions).toContain("auth.locked");
  });

  it("forgets earlier misses after a good sign in", async () => {
    for (let i = 0; i < 4; i++) await login("sam@agency.org", "wrong");
    expect((await login("sam@agency.org", PASSWORD)).status).toBe(200);
    for (let i = 0; i < 4; i++) await login("sam@agency.org", "wrong");
    expect((await login("sam@agency.org", PASSWORD)).status).toBe(200);
  });

  it("never stores the password itself", async () => {
    const stored = (await db.query("SELECT password_hash FROM users WHERE id = $1", [staffId])).rows[0].password_hash as string;
    expect(stored).toMatch(/^scrypt\$/);
    expect(stored).not.toContain(PASSWORD);
  });

  it("slows down anyone trying many accounts from one address", async () => {
    const tight = createApp(loadConfig({ ...base, LOGIN_ATTEMPTS_PER_15_MIN: "3" }), db);
    for (let i = 0; i < 3; i++) await login(`x${i}@agency.org`, "nope", tight);
    expect((await login("sam@agency.org", PASSWORD, tight)).status).toBe(429);
  });

  it("lets people change their own password", async () => {
    const token = (await login("sam@agency.org", PASSWORD)).body.token;
    const short = await request(app).post("/me/password").set("Authorization", `Bearer ${token}`).send({ current_password: PASSWORD, new_password: "short" });
    expect(short.status).toBe(400);
    const wrong = await request(app).post("/me/password").set("Authorization", `Bearer ${token}`).send({ current_password: "nope", new_password: "a much longer password" });
    expect(wrong.status).toBe(401);
    const ok = await request(app).post("/me/password").set("Authorization", `Bearer ${token}`).send({ current_password: PASSWORD, new_password: "a much longer password" });
    expect(ok.status).toBe(200);
    expect((await login("sam@agency.org", "a much longer password")).status).toBe(200);
    expect((await login("sam@agency.org", PASSWORD)).status).toBe(401);
  });

  it("has no demo sign in outside dev mode", async () => {
    expect((await request(app).get("/dev/users")).status).toBe(404);
    expect((await request(app).post("/dev/token").send({ user_id: staffId })).status).toBe(404);
  });

  it("refuses to start password mode without a strong secret", () => {
    expect(() => loadConfig({ ...base, AUTH_JWT_SECRET: "short" })).toThrow(/AUTH_JWT_SECRET/);
  });
});
