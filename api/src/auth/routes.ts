import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { audit } from "../audit.js";
import type { Db } from "../db/pool.js";
import { HttpError } from "../errors.js";
import { housesFor } from "../staff/houses.js";
import { MIN_PASSWORD_LENGTH, dummyHash, hashPassword, verifyPassword } from "./passwords.js";
import { issueLocalToken } from "./tokens.js";

// After this many wrong passwords in a row the account is locked for LOCK_MINUTES.
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;

// `residence_id` is the house the person is working at today. Left out, it is their home house.
const Login = z
  .object({ email: z.string().trim().min(3).max(254), password: z.string().min(1).max(200), residence_id: z.uuid().optional() })
  .strict();
const ChangePassword = z
  .object({ current_password: z.string().min(1).max(200), new_password: z.string().min(MIN_PASSWORD_LENGTH).max(200) })
  .strict();

type Account = { id: string; password_hash: string | null; failed_logins: number; locked_until: Date | null };

// One message for a wrong email and a wrong password, so the form can't be used to find accounts.
const wrong = () => new HttpError(401, "bad_credentials", "That email and password don't match.");

export function authRouter(db: Db, secret: string, attemptsPerWindow: number): Router {
  const router = Router();

  // Per address, on top of the per account lockout: slows anyone trying many accounts.
  const limiter = rateLimit({
    windowMs: LOCK_MINUTES * 60_000,
    limit: attemptsPerWindow,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: { code: "rate_limited", message: "Too many sign in attempts. Wait 15 minutes and try again." } },
  });

  router.post("/login", limiter, async (req, res) => {
    const body = Login.safeParse(req.body);
    if (!body.success) throw new HttpError(400, "invalid_request", "Enter your email and password.");
    const { rows } = await db.query<Account>(
      "SELECT id, password_hash, failed_logins, locked_until FROM users WHERE lower(email) = lower($1) AND active",
      [body.data.email],
    );
    const account = rows[0];

    if (!account?.password_hash) {
      await verifyPassword(body.data.password, await dummyHash());
      throw wrong();
    }
    if (account.locked_until && account.locked_until > new Date()) {
      throw new HttpError(423, "locked", `Too many wrong passwords. Try again in ${LOCK_MINUTES} minutes, or ask your supervisor.`);
    }

    if (!(await verifyPassword(body.data.password, account.password_hash))) {
      const failed = account.failed_logins + 1;
      const lock = failed >= MAX_FAILED;
      // Locking resets the count, so after the lock ends the person gets a fresh five tries.
      await db.query(
        lock
          ? "UPDATE users SET failed_logins = 0, locked_until = now() + make_interval(mins => $2::int) WHERE id = $1"
          : "UPDATE users SET failed_logins = $2::int WHERE id = $1",
        [account.id, lock ? LOCK_MINUTES : failed],
      );
      await audit(db, { userId: account.id, action: lock ? "auth.locked" : "auth.failed", ip: req.ip });
      throw wrong();
    }

    // Checked only after the password, so this can't be used to learn who works where.
    const houses = await housesFor(db, account.id);
    const house = body.data.residence_id ? houses.find((h) => h.id === body.data.residence_id) : houses.find((h) => h.home);
    if (!house) throw new HttpError(403, "not_your_house", "You aren't set up to work at that house. Ask your supervisor.");

    await db.query("UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = $1", [account.id]);
    await audit(db, { userId: account.id, action: "auth.login", ip: req.ip });
    // The list lets the app ask which house, for people who work at more than one.
    res.json({
      token: await issueLocalToken(secret, account.id, house.id),
      residence_id: house.id,
      residences: houses.map(({ id, name }) => ({ id, name })),
    });
  });

  return router;
}

// Mounted behind authentication: changes the signed in person's own password.
export function passwordRouter(db: Db): Router {
  const router = Router();
  router.post("/", async (req, res) => {
    const body = ChangePassword.safeParse(req.body);
    if (!body.success) {
      throw new HttpError(400, "invalid_request", `The new password needs at least ${MIN_PASSWORD_LENGTH} characters.`);
    }
    const { rows } = await db.query<{ password_hash: string | null }>("SELECT password_hash FROM users WHERE id = $1", [req.user!.id]);
    if (!rows[0]?.password_hash || !(await verifyPassword(body.data.current_password, rows[0].password_hash))) {
      throw new HttpError(401, "bad_credentials", "Your current password isn't right.");
    }
    await db.query("UPDATE users SET password_hash = $2 WHERE id = $1", [req.user!.id, await hashPassword(body.data.new_password)]);
    await audit(db, { userId: req.user!.id, action: "auth.password_changed", ip: req.ip });
    res.json({ ok: true });
  });
  return router;
}
