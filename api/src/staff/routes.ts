import { Router } from "express";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit } from "../audit.js";
import { inTransaction, type Db } from "../db/pool.js";
import { HttpError, notFound } from "../errors.js";
import { createAccount, emailTaken, resetPassword } from "./accounts.js";

const AddBody = z
  .object({
    display_name: z.string().trim().min(2, "Enter their full name.").max(100, "That name is too long."),
    email: z.string().trim().max(254).pipe(z.email("That doesn't look like an email address.")),
  })
  .strict();

type StaffRow = { id: string; display_name: string; email: string | null; active: boolean; locked: boolean };

// `locked` is worked out from locked_until, so a lock that has run out reads as unlocked.
const STAFF = `SELECT id, display_name, email, active, coalesce(locked_until > now(), false) AS locked FROM users`;

const passwordSignInOff = () =>
  new HttpError(409, "password_sign_in_off", "Your agency signs in with Microsoft. Manage staff accounts in Microsoft 365 instead.");

// Holds a staff account's row in the supervisor's own house for the rest of the transaction. Anyone
// else, a supervisor included, is a 404, so a supervisor can't touch accounts outside their house.
async function staffForUpdate(tx: PoolClient, residenceId: string, id: string): Promise<StaffRow> {
  if (!z.uuid().safeParse(id).success) throw notFound();
  const { rows } = await tx.query<StaffRow>(`${STAFF} WHERE id = $1 AND residence_id = $2 AND role = 'staff' FOR UPDATE`, [id, residenceId]);
  const staff = rows[0];
  if (!staff) throw notFound();
  if (!staff.active) throw new HttpError(409, "account_removed", "That account has been removed, so it can't sign in.");
  return staff;
}

// Supervisors see and add staff in their own house, and can reset a staff password or lift a
// lock. A staff account is the one kind a supervisor can create or reset: never another
// supervisor, and never in another house, so nobody can widen their own reach or take over a
// colleague's account. Supervisor accounts are still made with `npm run user:add`.
export function staffRouter(db: Db, { passwords }: { passwords: boolean }): Router {
  const router = Router();

  // Everyone who has worked in the house, including removed accounts, so the review list can
  // still say who sent an older report. `active` tells the screens who can still be scheduled.
  router.get("/", async (req, res) => {
    const { rows } = await db.query<StaffRow>(`${STAFF} WHERE residence_id = $1 AND role = 'staff' ORDER BY active DESC, display_name`, [
      req.user!.residenceId,
    ]);
    res.json({ staff: rows });
  });

  router.post("/", async (req, res) => {
    // An agency on Microsoft sign in adds people in Entra; a password here could never be used.
    if (!passwords) {
      throw new HttpError(409, "password_sign_in_off", "Your agency signs in with Microsoft. Add staff in Microsoft 365 instead.");
    }
    const body = AddBody.safeParse(req.body);
    if (!body.success) throw new HttpError(400, "invalid_request", body.error.issues[0]?.message ?? "Check the name and email.");
    const sup = req.user!;

    // Checked up front for a clean message; the unique index still catches two saves at once.
    const taken = await db.query("SELECT 1 FROM users WHERE lower(email) = lower($1)", [body.data.email]);
    if (taken.rowCount) throw emailTaken();

    const created = await inTransaction(db, async (tx) => {
      const account = await createAccount(tx, {
        agencyId: sup.agencyId,
        residenceId: sup.residenceId,
        role: "staff",
        displayName: body.data.display_name,
        email: body.data.email,
      });
      await audit(tx, { userId: sup.id, action: "user.added", subjectUserId: account.id, ip: req.ip });
      return account;
    });

    // The password is in this response and nowhere else, so nothing along the way may keep a copy.
    res.set("Cache-Control", "no-store");
    res.status(201).json({
      staff: { id: created.id, display_name: body.data.display_name, email: body.data.email, active: true, locked: false },
      temporary_password: created.password,
    });
  });

  // For someone who has forgotten their password: a new temporary one, shown once, like a new
  // account. It also lifts any lock, since the person is about to sign in with the new one.
  router.post("/:id/password", async (req, res) => {
    if (!passwords) throw passwordSignInOff();
    const sup = req.user!;
    const result = await inTransaction(db, async (tx) => {
      const staff = await staffForUpdate(tx, sup.residenceId, req.params.id);
      // Sign in is by email, so a password on an account without one could never be used.
      if (!staff.email) throw new HttpError(409, "no_email", "That account has no email to sign in with.");
      const password = await resetPassword(tx, staff.id);
      await audit(tx, { userId: sup.id, action: "user.password_reset", subjectUserId: staff.id, ip: req.ip });
      return { staff: { ...staff, locked: false }, password };
    });
    res.set("Cache-Control", "no-store");
    res.json({ staff: result.staff, temporary_password: result.password });
  });

  // For someone who remembers their password but locked themselves out with wrong tries. They
  // keep their password and get a fresh five tries. If the lock has already run out there is
  // nothing to lift, so nothing is written to the audit log, but the answer is the same.
  router.post("/:id/unlock", async (req, res) => {
    if (!passwords) throw passwordSignInOff();
    const sup = req.user!;
    const staff = await inTransaction(db, async (tx) => {
      const staff = await staffForUpdate(tx, sup.residenceId, req.params.id);
      await tx.query("UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = $1", [staff.id]);
      if (staff.locked) await audit(tx, { userId: sup.id, action: "user.unlocked", subjectUserId: staff.id, ip: req.ip });
      return { ...staff, locked: false };
    });
    res.json({ staff });
  });

  return router;
}
