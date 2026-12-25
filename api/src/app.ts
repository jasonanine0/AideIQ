import cors from "cors";
import { rateLimit } from "express-rate-limit";
import express from "express";
import helmet from "helmet";
import { z } from "zod";
import { authenticate, requireRole } from "./auth/middleware.js";
import { authRouter, passwordRouter } from "./auth/routes.js";
import { issueDevToken, localSecret, verifierFromConfig, type TokenVerifier } from "./auth/tokens.js";
import { oldKeys, type Config } from "./config.js";
import { FieldCipher } from "./crypto.js";
import type { Db } from "./db/pool.js";
import { HttpError, errorHandler } from "./errors.js";
import { audit } from "./audit.js";
import { requestLog } from "./log.js";
import { reportsRouter } from "./reports/routes.js";
import { shiftsRouter } from "./shifts/routes.js";
import { housesFor } from "./staff/houses.js";
import { staffRouter } from "./staff/routes.js";
import { voiceFromConfig } from "./voice/pick.js";
import type { Voice } from "./voice/service.js";

export function createApp(
  config: Config,
  db: Db,
  verifier: TokenVerifier = verifierFromConfig(config),
  voice: Voice | null = voiceFromConfig(config),
  now?: () => Date,
) {
  const app = express();
  const cipher = new FieldCipher(config.DATA_ENCRYPTION_KEY, config.DATA_ENCRYPTION_KEY_ID, oldKeys(config));
  const origins = config.CORS_ORIGINS.split(",").map((o) => o.trim()).filter(Boolean);

  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  // First, so every request gets an id and a log line, even one refused further down.
  app.use(requestLog);
  app.use(helmet());
  // Only listed origins. The mobile app does not send an Origin header, so it is unaffected.
  // Content-Disposition is exposed so a browser can name a downloaded PDF properly, and
  // X-Request-Id so the web app can read it the way the phone can.
  app.use(cors({ origin: origins, credentials: false, exposedHeaders: ["Content-Disposition", "X-Request-Id"] }));
  app.use(express.json({ limit: "200kb" }));

  // Limits per IP address, so one bad script or a stuck phone can't flood the API.
  // Tests pass RATE_LIMIT_PER_MINUTE high so they aren't throttled.
  const tooMany = { error: { code: "rate_limited", message: "Too many requests. Wait a minute and try again." } };
  app.use(rateLimit({ windowMs: 60_000, limit: config.RATE_LIMIT_PER_MINUTE, standardHeaders: "draft-8", legacyHeaders: false, message: tooMany }));

  app.get("/health", async (_req, res) => {
    await db.query("SELECT 1");
    res.json({ ok: true });
  });

  if (config.AUTH_MODE === "dev") {
    // Local and demo use only. config.ts refuses dev auth in production.
    app.post("/dev/token", async (req, res) => {
      const body = z.object({ user_id: z.uuid(), residence_id: z.uuid().optional() }).safeParse(req.body);
      if (!body.success) throw new HttpError(400, "invalid_request", "user_id is required");
      const found = await db.query(
        `SELECT 1 FROM users u JOIN user_residences ur ON ur.user_id = u.id
          WHERE u.id = $1 AND u.active AND ur.residence_id = COALESCE($2::uuid, u.residence_id)`,
        [body.data.user_id, body.data.residence_id ?? null],
      );
      if (found.rowCount === 0) throw new HttpError(404, "not_found", "No such user at that house");
      res.json({ token: await issueDevToken(config.DEV_JWT_SECRET!, body.data.user_id, body.data.residence_id) });
    });

    // Lets the demo sign in screen list the seeded users. Never mounted outside dev mode.
    app.get("/dev/users", async (_req, res) => {
      const { rows } = await db.query(
        "SELECT id, display_name, role, email FROM users WHERE active ORDER BY role DESC, display_name",
      );
      res.json({ users: rows });
    });
  }

  const auth = authenticate(db, verifier, config.SHIFT_GRACE_MINUTES);

  // Email and password sign in. Not mounted when the agency signs in with Microsoft.
  if (config.AUTH_MODE !== "entra") {
    app.use("/auth", authRouter(db, localSecret(config), config.LOGIN_ATTEMPTS_PER_15_MIN));
    app.use("/me/password", auth, passwordRouter(db));
  }

  app.get("/me", auth, async (req, res) => {
    const u = req.user!;
    const houses = await housesFor(db, u.id);
    res.json({
      id: u.id,
      role: u.role,
      display_name: u.displayName,
      residence_id: u.residenceId,
      house_name: u.houseName,
      // Every house this person may sign in to, home house first.
      residences: houses.map(({ id, name }) => ({ id, name })),
      location_required: u.locationRequired,
      voice_enabled: voice !== null,
      shift_grace_minutes: config.SHIFT_GRACE_MINUTES,
      // False when the agency signs in with Microsoft, so the app hides "Add staff".
      password_sign_in: config.AUTH_MODE !== "entra",
    });
  });

  // Clients in the caller's own residence, for the "who was involved" picker.
  app.get("/clients", auth, async (req, res) => {
    const { rows } = await db.query(
      "SELECT id, agency_client_id, initials FROM clients WHERE residence_id = $1 ORDER BY initials",
      [req.user!.residenceId],
    );
    res.json({ clients: rows });
  });

  // The supervisor's house and its location check. Set it standing at the house; staff
  // then have to be within the radius to use the app. DELETE turns the check off.
  const HouseLocation = z.object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    radius_m: z.number().int().min(50).max(2000).default(150),
    accuracy_m: z.number().min(0).max(100, "Location isn't precise enough to set the house. Step outside or near a window and try again."),
  }).strict();
  const house = async (id: string) =>
    (await db.query("SELECT id, name, latitude, longitude, geofence_radius_m AS radius_m FROM residences WHERE id = $1", [id])).rows[0];
  app.get("/residence", auth, requireRole("supervisor"), async (req, res) => {
    res.json(await house(req.user!.residenceId));
  });
  app.put("/residence/location", auth, requireRole("supervisor"), async (req, res) => {
    const body = HouseLocation.safeParse(req.body);
    if (!body.success) throw new HttpError(400, "invalid_request", body.error.issues[0]?.message ?? "Invalid location");
    await db.query("UPDATE residences SET latitude = $2, longitude = $3, geofence_radius_m = $4 WHERE id = $1", [
      req.user!.residenceId, body.data.latitude, body.data.longitude, body.data.radius_m,
    ]);
    await audit(db, { userId: req.user!.id, action: "residence.location_set", ip: req.ip });
    res.json(await house(req.user!.residenceId));
  });
  app.delete("/residence/location", auth, requireRole("supervisor"), async (req, res) => {
    await db.query("UPDATE residences SET latitude = NULL, longitude = NULL WHERE id = $1", [req.user!.residenceId]);
    await audit(db, { userId: req.user!.id, action: "residence.location_cleared", ip: req.ip });
    res.json(await house(req.user!.residenceId));
  });

  // Staff in the supervisor's own residence: who sent each report, and adding new staff accounts.
  app.use("/staff", auth, requireRole("supervisor"), staffRouter(db, { passwords: config.AUTH_MODE !== "entra" }));

  // Staff shifts in the supervisor's house. A shift is what lets a staff member sign in.
  app.use("/shifts", auth, requireRole("supervisor"), shiftsRouter(db, now));

  // Each recording costs money on Azure, so it has its own tighter limit per signed in user.
  app.use(
    "/reports/:id/recording",
    auth,
    rateLimit({
      windowMs: 60_000,
      limit: config.RECORDINGS_PER_MINUTE,
      keyGenerator: (req) => req.user!.id,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: { error: { code: "rate_limited", message: "That's a lot of recordings in a minute. Wait a moment and try again." } },
    }),
  );
  app.use("/reports", auth, reportsRouter(db, cipher, { service: voice, maxMb: config.MAX_RECORDING_MB, now }));

  app.use((_req, _res, next) => next(new HttpError(404, "not_found", "Not found")));
  app.use(errorHandler);
  return app;
}
