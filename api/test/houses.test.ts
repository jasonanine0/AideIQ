import { randomBytes } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { LOCATION_HEADER } from "../src/auth/geofence.js";
import { hashPassword } from "../src/auth/passwords.js";
import { issueLocalToken } from "../src/auth/tokens.js";
import { loadConfig } from "../src/config.js";
import { migrate } from "../src/db/migrate.js";
import { createPool, type Db } from "../src/db/pool.js";
import { housesFor, linkHouse, unlinkHouse } from "../src/staff/houses.js";

// Staff who cover more than one house. Its own schema, so it can run beside the other tests.
const DB_URL = process.env.TEST_DATABASE_URL!;
const SECRET = "a-password-mode-secret-of-32-characters";
const PASSWORD = "correct horse battery";
let db: Db;
let app: ReturnType<typeof createApp>;

// Made up houses a few miles apart.
const MAPLE = { lat: 40.7959, lng: -74.3149 };
const BIRCH = { lat: 40.8459, lng: -74.2649 };
const at = (p: { lat: number; lng: number }) => `${p.lat},${p.lng},10`;

let agency: string;
let maple: string;
let birch: string;
let otherAgencyHouse: string;
let pat: string;
let mapleClient: string;
let birchClient: string;

beforeAll(async () => {
  db = createPool(DB_URL);
  await db.query("CREATE SCHEMA IF NOT EXISTS houses_test");
  await db.query("SET search_path TO houses_test");
  db.on("connect", (c) => void c.query("SET search_path TO houses_test, public"));
  await db.query("DROP SCHEMA houses_test CASCADE; CREATE SCHEMA houses_test;");
  await migrate(db);
  app = createApp(
    loadConfig({
      NODE_ENV: "test",
      DATABASE_URL: DB_URL,
      DATA_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
      AUTH_MODE: "password",
      AUTH_JWT_SECRET: SECRET,
      RATE_LIMIT_PER_MINUTE: "100000",
      LOGIN_ATTEMPTS_PER_15_MIN: "1000",
    }),
    db,
  );
});
afterAll(async () => {
  await db.query("DROP SCHEMA IF EXISTS houses_test CASCADE");
  await db.end();
});

const one = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows[0].id as string;

beforeEach(async () => {
  await db.query("ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_update");
  await db.query("TRUNCATE audit_log, reports, clients, shifts, user_residences, users, residences, agencies CASCADE");
  await db.query("ALTER TABLE audit_log ENABLE TRIGGER audit_log_no_update");
  agency = await one("INSERT INTO agencies (name) VALUES ('Demo Agency') RETURNING id");
  const other = await one("INSERT INTO agencies (name) VALUES ('Other Agency') RETURNING id");
  maple = await one("INSERT INTO residences (agency_id, name, latitude, longitude) VALUES ($1, 'Maple House', $2, $3) RETURNING id", [
    agency, MAPLE.lat, MAPLE.lng,
  ]);
  birch = await one("INSERT INTO residences (agency_id, name, latitude, longitude) VALUES ($1, 'Birch House', $2, $3) RETURNING id", [
    agency, BIRCH.lat, BIRCH.lng,
  ]);
  otherAgencyHouse = await one("INSERT INTO residences (agency_id, name) VALUES ($1, 'Elsewhere') RETURNING id", [other]);
  pat = await one(
    `INSERT INTO users (agency_id, residence_id, role, display_name, email, password_hash)
     VALUES ($1, $2, 'staff', 'Pat Demo', 'pat@demo.aideiq.app', $3) RETURNING id`,
    [agency, maple, await hashPassword(PASSWORD)],
  );
  await db.query("INSERT INTO shifts (user_id, starts_at, ends_at) VALUES ($1, now() - interval '1 hour', now() + interval '1 hour')", [pat]);
  mapleClient = await one("INSERT INTO clients (agency_id, residence_id, agency_client_id, initials) VALUES ($1, $2, 'DEMO-1', 'A.A.') RETURNING id", [
    agency, maple,
  ]);
  birchClient = await one("INSERT INTO clients (agency_id, residence_id, agency_client_id, initials) VALUES ($1, $2, 'DEMO-2', 'B.B.') RETURNING id", [
    agency, birch,
  ]);
});

// Pat is set up for Birch too, and today's shift is there rather than at Maple.
const onShiftAtBirch = async () => {
  await linkHouse(db, pat, birch);
  await db.query("UPDATE shifts SET residence_id = $2 WHERE user_id = $1", [pat, birch]);
};

const login = (body: object) => request(app).post("/auth/login").send({ email: "pat@demo.aideiq.app", password: PASSWORD, ...body });
const get = (path: string, token: string, where: string) =>
  request(app).get(path).set("Authorization", `Bearer ${token}`).set(LOCATION_HEADER, where);

describe("the list of houses a person may sign in to", () => {
  it("always holds the home house, added as the user is", async () => {
    expect(await housesFor(db, pat)).toEqual([{ id: maple, name: "Maple House", home: true }]);
  });

  it("lists the home house first, then the others by name", async () => {
    await linkHouse(db, pat, birch);
    await linkHouse(db, pat, birch);
    expect((await housesFor(db, pat)).map((h) => h.name)).toEqual(["Maple House", "Birch House"]);
  });

  it("refuses a house in another agency", async () => {
    await expect(linkHouse(db, pat, otherAgencyHouse)).rejects.toThrow(/own agency/);
  });

  it("refuses to take off the home house", async () => {
    await expect(unlinkHouse(db, pat, maple)).rejects.toThrow(/home house/);
    await linkHouse(db, pat, birch);
    expect(await unlinkHouse(db, pat, birch)).toBe(true);
    expect(await unlinkHouse(db, pat, birch)).toBe(false);
  });
});

describe("signing in to one of several houses", () => {
  it("uses the home house when none is picked, and lists every house", async () => {
    await linkHouse(db, pat, birch);
    const res = await login({});
    expect(res.status).toBe(200);
    expect(res.body.residence_id).toBe(maple);
    expect(res.body.residences).toEqual([
      { id: maple, name: "Maple House" },
      { id: birch, name: "Birch House" },
    ]);
    const me = await get("/me", res.body.token, at(MAPLE));
    expect(me.body.house_name).toBe("Maple House");
    expect(me.body.residences).toHaveLength(2);
  });

  it("checks the location against the house picked, not the home house", async () => {
    await onShiftAtBirch();
    const { token } = (await login({ residence_id: birch })).body;

    const atBirch = await get("/me", token, at(BIRCH));
    expect(atBirch.status).toBe(200);
    expect(atBirch.body.residence_id).toBe(birch);
    expect(atBirch.body.house_name).toBe("Birch House");

    const atMaple = await get("/me", token, at(MAPLE));
    expect(atMaple.status).toBe(403);
    expect(atMaple.body.error.code).toBe("off_site");
    expect(atMaple.body.error.message).toContain("Birch House");
  });

  it("shows the clients of the house picked only", async () => {
    await onShiftAtBirch();
    const { token } = (await login({ residence_id: birch })).body;
    const res = await get("/clients", token, at(BIRCH));
    expect(res.body.clients.map((c: { id: string }) => c.id)).toEqual([birchClient]);
  });

  it("refuses a house the person isn't set up for, but only once the password is right", async () => {
    const notTheirs = await login({ residence_id: birch });
    expect(notTheirs.status).toBe(403);
    expect(notTheirs.body.error.code).toBe("not_your_house");

    const wrongPassword = await login({ residence_id: birch, password: "nope" });
    expect(wrongPassword.status).toBe(401);
    expect(wrongPassword.body.error.code).toBe("bad_credentials");

    const actions = (await db.query("SELECT action FROM audit_log WHERE user_id = $1", [pat])).rows.map((r) => r.action);
    expect(actions).not.toContain("auth.login");
  });

  it("stops a sign in working as soon as the person is taken off that house", async () => {
    await onShiftAtBirch();
    const { token } = (await login({ residence_id: birch })).body;
    expect((await get("/me", token, at(BIRCH))).status).toBe(200);
    await unlinkHouse(db, pat, birch);
    expect((await get("/me", token, at(BIRCH))).status).toBe(401);
  });

  it("refuses a token whose house claim isn't a house id", async () => {
    const forged = await issueLocalToken(SECRET, pat, "not-a-house");
    expect((await get("/me", forged, at(MAPLE))).status).toBe(401);
  });

  it("still accepts a token from before houses were picked, as the home house", async () => {
    await linkHouse(db, pat, birch);
    const old = await issueLocalToken(SECRET, pat);
    const me = await get("/me", old, at(MAPLE));
    expect(me.status).toBe(200);
    expect(me.body.residence_id).toBe(maple);
  });
});

describe("shifts for staff at more than one house", () => {
  it("lets a shift open only the house it is at", async () => {
    await linkHouse(db, pat, birch);
    const atBirch = (await login({ residence_id: birch })).body.token;
    const refused = await get("/me", atBirch, at(BIRCH));
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe("off_shift");
    expect(refused.body.error.message).toContain("Birch House");
    expect((await get("/me", (await login({})).body.token, at(MAPLE))).status).toBe(200);

    await db.query("UPDATE shifts SET residence_id = $2 WHERE user_id = $1", [pat, birch]);
    expect((await get("/me", atBirch, at(BIRCH))).status).toBe(200);
    expect((await get("/me", (await login({})).body.token, at(MAPLE))).status).toBe(403);
  });

  it("puts a shift saved without a house at the home house", async () => {
    const { rows } = await db.query("SELECT residence_id FROM shifts WHERE user_id = $1", [pat]);
    expect(rows).toEqual([{ residence_id: maple }]);
  });

  it("refuses a shift at a house the person isn't set up for", async () => {
    const add = (house: string) =>
      db.query("INSERT INTO shifts (user_id, residence_id, starts_at, ends_at) VALUES ($1, $2, now() + interval '1 day', now() + interval '25 hours')", [
        pat, house,
      ]);
    await expect(add(birch)).rejects.toThrow(/set up for/);
    await expect(add(otherAgencyHouse)).rejects.toThrow(/set up for/);
    await expect(db.query("UPDATE shifts SET residence_id = $2 WHERE user_id = $1", [pat, birch])).rejects.toThrow(/set up for/);
  });
});

describe("reports for staff at more than one house", () => {
  it("files each report under the house signed in to, and shows a draft only there", async () => {
    // Pat's Maple shift ended ten minutes ago, inside the grace period for finishing up there,
    // and the Birch shift has begun.
    await linkHouse(db, pat, birch);
    await db.query("UPDATE shifts SET ends_at = now() - interval '10 minutes' WHERE user_id = $1", [pat]);
    await db.query(
      "INSERT INTO shifts (user_id, residence_id, starts_at, ends_at) VALUES ($1, $2, now() - interval '10 minutes', now() + interval '8 hours')",
      [pat, birch],
    );
    const atMaple = (await login({})).body.token;
    const atBirch = (await login({ residence_id: birch })).body.token;
    const post = (token: string, where: string, client: string) =>
      request(app).post("/reports").set("Authorization", `Bearer ${token}`).set(LOCATION_HEADER, where).send({ client_id: client });

    // A Maple client can't be reported on from a Birch sign in.
    expect((await post(atBirch, at(BIRCH), mapleClient)).status).toBe(400);

    const mapleDraft = await post(atMaple, at(MAPLE), mapleClient);
    expect(mapleDraft.status).toBe(201);
    const birchDraft = await post(atBirch, at(BIRCH), birchClient);
    expect(birchDraft.status).toBe(201);
    const rows = (await db.query("SELECT id, residence_id FROM reports")).rows;
    expect(rows.find((r) => r.id === birchDraft.body.id)?.residence_id).toBe(birch);

    const listAtBirch = await get("/reports", atBirch, at(BIRCH));
    expect(listAtBirch.body.reports.map((r: { id: string }) => r.id)).toEqual([birchDraft.body.id]);
    expect((await get(`/reports/${mapleDraft.body.id}`, atBirch, at(BIRCH))).status).toBe(404);
    const edit = await request(app)
      .patch(`/reports/${mapleDraft.body.id}`)
      .set("Authorization", `Bearer ${atBirch}`)
      .set(LOCATION_HEADER, at(BIRCH))
      .send({ fields: { location: "Kitchen" } });
    expect(edit.status).toBe(404);

    // Back at Maple, the Maple draft is there to finish.
    const listAtMaple = await get("/reports", atMaple, at(MAPLE));
    expect(listAtMaple.body.reports.map((r: { id: string }) => r.id)).toEqual([mapleDraft.body.id]);
  });
});
