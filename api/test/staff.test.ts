import { randomBytes } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { issueLocalToken, type TokenVerifier } from "../src/auth/tokens.js";
import { loadConfig } from "../src/config.js";
import { migrate } from "../src/db/migrate.js";
import { createPool, type Db } from "../src/db/pool.js";
import { createAccount } from "../src/staff/accounts.js";

// Its own database schema, so it can run beside the other API tests. Password mode, so a
// new account can be proven to sign in with the password it was given.
const SECRET = "a-password-mode-secret-of-32-characters";
const DB_URL = process.env.TEST_DATABASE_URL!;
const base = {
  NODE_ENV: "test",
  DATABASE_URL: DB_URL,
  DATA_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  RATE_LIMIT_PER_MINUTE: "100000",
  LOGIN_ATTEMPTS_PER_15_MIN: "1000",
};

let db: Db;
let app: ReturnType<typeof createApp>;
let w: { agency: string; houseA: string; supervisor: string; otherSupervisor: string; staff: string; gone: string };

const id = async (sql: string, params: unknown[]) => (await db.query(sql, params)).rows[0].id as string;
const as = async (userId: string) => `Bearer ${await issueLocalToken(SECRET, userId)}`;
const add = async (body: object, by = w.supervisor) => request(app).post("/staff").set("Authorization", await as(by)).send(body);
const list = async (by = w.supervisor) => request(app).get("/staff").set("Authorization", await as(by));

beforeAll(async () => {
  db = createPool(DB_URL);
  await db.query("CREATE SCHEMA IF NOT EXISTS staff_test");
  await db.query("SET search_path TO staff_test");
  db.on("connect", (c) => void c.query("SET search_path TO staff_test, public"));
  await db.query("DROP SCHEMA staff_test CASCADE; CREATE SCHEMA staff_test;");
  await migrate(db);
  app = createApp(loadConfig({ ...base, AUTH_MODE: "password", AUTH_JWT_SECRET: SECRET }), db);
});
afterAll(async () => {
  await db.query("DROP SCHEMA IF EXISTS staff_test CASCADE");
  await db.end();
});

beforeEach(async () => {
  await db.query("ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_update");
  await db.query("TRUNCATE audit_log, reports, clients, shifts, users, residences, agencies CASCADE");
  await db.query("ALTER TABLE audit_log ENABLE TRIGGER audit_log_no_update");
  const agency = await id("INSERT INTO agencies (name) VALUES ('Test Agency') RETURNING id", []);
  const houseA = await id("INSERT INTO residences (agency_id, name) VALUES ($1, 'House A') RETURNING id", [agency]);
  const houseB = await id("INSERT INTO residences (agency_id, name) VALUES ($1, 'House B') RETURNING id", [agency]);
  const user = (house: string, role: string, name: string, email: string | null, active = true) =>
    id("INSERT INTO users (agency_id, residence_id, role, display_name, email, active) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id", [
      agency, house, role, name, email, active,
    ]);
  w = {
    agency,
    houseA,
    supervisor: await user(houseA, "supervisor", "Supervisor A", "sup.a@demo.aideiq.app"),
    otherSupervisor: await user(houseB, "supervisor", "Supervisor B", null),
    staff: await user(houseA, "staff", "Pat Demo", "pat@demo.aideiq.app"),
    gone: await user(houseA, "staff", "Gone Demo", null, false),
  };
});

describe("adding a staff account", () => {
  it("creates staff in the supervisor's house and shows the temporary password once", async () => {
    const res = await add({ display_name: "  Robin Demo ", email: " robin@demo.aideiq.app " });
    expect(res.status).toBe(201);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body.staff).toEqual({ id: expect.any(String), display_name: "Robin Demo", email: "robin@demo.aideiq.app", active: true, locked: false });
    expect(res.body.temporary_password).toMatch(/^[A-Za-z0-9]{20}$/);

    const row = (await db.query("SELECT role, residence_id, agency_id, password_hash FROM users WHERE id = $1", [res.body.staff.id])).rows[0];
    expect(row).toMatchObject({ role: "staff", residence_id: w.houseA, agency_id: w.agency });
    // Only the hash is kept, so the password can't be shown again.
    expect(row.password_hash).toMatch(/^scrypt\$/);
    expect(row.password_hash).not.toContain(res.body.temporary_password);
    const later = await list();
    expect(JSON.stringify(later.body)).not.toContain(res.body.temporary_password);
  });

  it("gives a password that signs in, and the shift rule still applies to the new account", async () => {
    const res = await add({ display_name: "Robin Demo", email: "robin@demo.aideiq.app" });
    const login = await request(app).post("/auth/login").send({ email: "Robin@Demo.aideiq.app", password: res.body.temporary_password });
    expect(login.status).toBe(200);
    // No shift yet, so the new person can't use the app until the supervisor adds one.
    const me = await request(app).get("/me").set("Authorization", `Bearer ${login.body.token}`);
    expect(me.status).toBe(403);
    expect(me.body.error.code).toBe("off_shift");
  });

  it("writes who added whom to the audit log", async () => {
    const res = await add({ display_name: "Robin Demo", email: "robin@demo.aideiq.app" });
    const rows = (await db.query("SELECT user_id, action, subject_user_id FROM audit_log WHERE action = 'user.added'")).rows;
    expect(rows).toEqual([{ user_id: w.supervisor, action: "user.added", subject_user_id: res.body.staff.id }]);
  });

  it("refuses an email that's already used, whatever its case, and adds nothing", async () => {
    const res = await add({ display_name: "Pat Again", email: "PAT@demo.aideiq.app" });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("email_taken");
    expect((await db.query("SELECT count(*)::int AS n FROM users")).rows[0].n).toBe(4);
    expect((await db.query("SELECT count(*)::int AS n FROM audit_log")).rows[0].n).toBe(0);
  });

  it("turns a duplicate that slips past the first check into the same 409", async () => {
    // Two supervisors saving the same email at once: the unique index is the last word.
    await expect(
      createAccount(db, { agencyId: w.agency, residenceId: w.houseA, role: "staff", displayName: "Twin", email: "Pat@Demo.aideiq.app" }),
    ).rejects.toMatchObject({ status: 409, code: "email_taken" });
  });

  it("refuses a missing name, a bad email and extra fields", async () => {
    expect((await add({ display_name: "R", email: "robin@demo.aideiq.app" })).body.error.message).toMatch(/full name/);
    expect((await add({ display_name: "Robin Demo", email: "robin" })).body.error.message).toMatch(/email address/);
    expect((await add({ display_name: "Robin Demo" })).status).toBe(400);
    // A supervisor can't make another supervisor, or put someone in another house.
    expect((await add({ display_name: "Robin Demo", email: "robin@demo.aideiq.app", role: "supervisor" })).status).toBe(400);
    expect((await add({ display_name: "Robin Demo", email: "robin@demo.aideiq.app", residence_id: w.houseA })).status).toBe(400);
    expect((await db.query("SELECT count(*)::int AS n FROM users")).rows[0].n).toBe(4);
  });

  it("is not open to staff", async () => {
    await db.query("INSERT INTO shifts (user_id, starts_at, ends_at) VALUES ($1, now() - interval '1 hour', now() + interval '1 hour')", [w.staff]);
    const res = await add({ display_name: "Robin Demo", email: "robin@demo.aideiq.app" }, w.staff);
    expect(res.status).toBe(403);
  });

  it("is turned off for an agency on Microsoft sign in", async () => {
    // Stands in for Microsoft: the bearer token is the user id.
    const verifier: TokenVerifier = { verify: async (token) => ({ kind: "local", userId: token }) };
    const entra = createApp(
      loadConfig({ ...base, AUTH_MODE: "entra", ENTRA_TENANT_ID: "tenant", ENTRA_AUDIENCE: "api://aideiq" }),
      db,
      verifier,
    );
    const res = await request(entra).post("/staff").set("Authorization", `Bearer ${w.supervisor}`)
      .send({ display_name: "Robin Demo", email: "robin@demo.aideiq.app" });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("password_sign_in_off");
    const me = await request(entra).get("/me").set("Authorization", `Bearer ${w.supervisor}`);
    expect(me.body.password_sign_in).toBe(false);
  });
});

describe("staff list", () => {
  it("lists the house's staff with email and whether they're active, active first", async () => {
    const res = await list();
    expect(res.status).toBe(200);
    expect(res.body.staff).toEqual([
      { id: w.staff, display_name: "Pat Demo", email: "pat@demo.aideiq.app", active: true, locked: false },
      { id: w.gone, display_name: "Gone Demo", email: null, active: false, locked: false },
    ]);
  });

  it("says who is locked out, and stops saying so once the lock runs out", async () => {
    await db.query("UPDATE users SET locked_until = now() + interval '10 minutes' WHERE id = $1", [w.staff]);
    expect((await list()).body.staff[0]).toMatchObject({ id: w.staff, locked: true });
    await db.query("UPDATE users SET locked_until = now() - interval '1 minute' WHERE id = $1", [w.staff]);
    expect((await list()).body.staff[0]).toMatchObject({ id: w.staff, locked: false });
  });

  it("never shows another house's staff", async () => {
    await add({ display_name: "Robin Demo", email: "robin@demo.aideiq.app" });
    expect((await list(w.otherSupervisor)).body.staff).toEqual([]);
  });

  it("says password sign in is on in /me", async () => {
    const me = await request(app).get("/me").set("Authorization", await as(w.supervisor));
    expect(me.body.password_sign_in).toBe(true);
  });
});

// Signs in as Pat with the given password, straight to /auth/login.
const login = (password: string, email = "pat@demo.aideiq.app") => request(app).post("/auth/login").send({ email, password });
const reset = async (userId: string, by = w.supervisor) =>
  request(app).post(`/staff/${userId}/password`).set("Authorization", await as(by)).send();
const unlock = async (userId: string, by = w.supervisor) =>
  request(app).post(`/staff/${userId}/unlock`).set("Authorization", await as(by)).send();

// Gives Pat a known password, then gets the account locked the way a person would: five misses.
async function lockPat(): Promise<string> {
  const password = (await reset(w.staff)).body.temporary_password as string;
  for (let i = 0; i < 5; i++) await login("not-the-password");
  expect((await login(password)).status).toBe(423);
  return password;
}

const auditRows = async (action: string) =>
  (await db.query("SELECT user_id, action, subject_user_id FROM audit_log WHERE action = $1", [action])).rows;

describe("resetting a staff password", () => {
  it("gives a new temporary password, shown once, and the old one stops working", async () => {
    const first = (await reset(w.staff)).body.temporary_password;
    const res = await reset(w.staff);
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body).toEqual({
      staff: { id: w.staff, display_name: "Pat Demo", email: "pat@demo.aideiq.app", active: true, locked: false },
      temporary_password: expect.stringMatching(/^[A-Za-z0-9]{20}$/),
    });
    expect(res.body.temporary_password).not.toBe(first);

    expect((await login(first)).status).toBe(401);
    expect((await login(res.body.temporary_password)).status).toBe(200);
    // Only the hash is kept.
    const hash = (await db.query("SELECT password_hash FROM users WHERE id = $1", [w.staff])).rows[0].password_hash;
    expect(hash).toMatch(/^scrypt\$/);
    expect(hash).not.toContain(res.body.temporary_password);
    expect(JSON.stringify((await list()).body)).not.toContain(res.body.temporary_password);
  });

  it("lifts a lock, so the person can sign in straight away with the new password", async () => {
    await lockPat();
    expect((await list()).body.staff[0].locked).toBe(true);
    const res = await reset(w.staff);
    expect(res.body.staff.locked).toBe(false);
    expect((await login(res.body.temporary_password)).status).toBe(200);
  });

  it("writes who reset whose password to the audit log", async () => {
    await reset(w.staff);
    expect(await auditRows("user.password_reset")).toEqual([{ user_id: w.supervisor, action: "user.password_reset", subject_user_id: w.staff }]);
  });

  it("only reaches active staff in the supervisor's own house", async () => {
    const before = (await db.query("SELECT id, password_hash FROM users ORDER BY id")).rows;
    // Another house's supervisor sees nothing there, not even that the account exists.
    expect((await reset(w.staff, w.otherSupervisor)).status).toBe(404);
    // A supervisor's own account, or a fellow supervisor's, is not a staff account.
    expect((await reset(w.supervisor)).status).toBe(404);
    expect((await reset(w.otherSupervisor)).status).toBe(404);
    expect((await reset("not-a-uuid")).status).toBe(404);
    const removed = await reset(w.gone);
    expect(removed.status).toBe(409);
    expect(removed.body.error.code).toBe("account_removed");

    await db.query("UPDATE users SET active = true WHERE id = $1", [w.gone]);
    // Active now, but with no email there's nothing to sign in with.
    expect((await reset(w.gone)).body.error.code).toBe("no_email");

    expect((await db.query("SELECT id, password_hash FROM users ORDER BY id")).rows).toEqual(before);
    expect(await auditRows("user.password_reset")).toEqual([]);
  });

  it("is not open to staff", async () => {
    await db.query("INSERT INTO shifts (user_id, starts_at, ends_at) VALUES ($1, now() - interval '1 hour', now() + interval '1 hour')", [w.staff]);
    expect((await reset(w.staff, w.staff)).status).toBe(403);
    expect((await unlock(w.staff, w.staff)).status).toBe(403);
  });
});

describe("unlocking a staff account", () => {
  it("lets the person back in with the password they already had", async () => {
    const password = await lockPat();
    const res = await unlock(w.staff);
    expect(res.status).toBe(200);
    expect(res.body.staff).toEqual({ id: w.staff, display_name: "Pat Demo", email: "pat@demo.aideiq.app", active: true, locked: false });
    expect((await login(password)).status).toBe(200);
  });

  it("gives back a full five tries, not what was left before the lock", async () => {
    await reset(w.staff);
    for (let i = 0; i < 4; i++) await login("not-the-password");
    await unlock(w.staff);
    for (let i = 0; i < 4; i++) expect((await login("not-the-password")).status).toBe(401);
    // The fifth miss locks it again: unlocking doesn't switch the lockout off.
    await login("not-the-password");
    expect((await list()).body.staff[0].locked).toBe(true);
  });

  it("writes who unlocked whom to the audit log, after the lock it lifted", async () => {
    await lockPat();
    await unlock(w.staff);
    const rows = (await db.query("SELECT user_id, action, subject_user_id FROM audit_log WHERE action IN ('auth.locked', 'user.unlocked') ORDER BY id")).rows;
    expect(rows).toEqual([
      { user_id: w.staff, action: "auth.locked", subject_user_id: null },
      { user_id: w.supervisor, action: "user.unlocked", subject_user_id: w.staff },
    ]);
  });

  it("answers the same for an account that isn't locked, but logs nothing since nothing changed", async () => {
    const res = await unlock(w.staff);
    expect(res.status).toBe(200);
    expect(res.body.staff.locked).toBe(false);
    expect(await auditRows("user.unlocked")).toEqual([]);
  });

  it("only reaches active staff in the supervisor's own house", async () => {
    await lockPat();
    expect((await unlock(w.staff, w.otherSupervisor)).status).toBe(404);
    expect((await unlock(w.otherSupervisor)).status).toBe(404);
    expect((await unlock(w.gone)).body.error.code).toBe("account_removed");
    expect((await list()).body.staff[0].locked).toBe(true);
    expect(await auditRows("user.unlocked")).toEqual([]);
  });
});

describe("with Microsoft sign in", () => {
  it("turns off resetting and unlocking, since there's no password here to manage", async () => {
    const verifier: TokenVerifier = { verify: async (token) => ({ kind: "local", userId: token }) };
    const entra = createApp(
      loadConfig({ ...base, AUTH_MODE: "entra", ENTRA_TENANT_ID: "tenant", ENTRA_AUDIENCE: "api://aideiq" }),
      db,
      verifier,
    );
    for (const action of ["password", "unlock"]) {
      const res = await request(entra).post(`/staff/${w.staff}/${action}`).set("Authorization", `Bearer ${w.supervisor}`).send();
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe("password_sign_in_off");
    }
  });
});
