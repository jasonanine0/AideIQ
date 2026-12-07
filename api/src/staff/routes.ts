import { Router } from "express";
import { z } from "zod";
import { audit } from "../audit.js";
import { inTransaction, type Db } from "../db/pool.js";
import { HttpError } from "../errors.js";
import { createAccount, emailTaken } from "./accounts.js";

const AddBody = z
  .object({
    display_name: z.string().trim().min(2, "Enter their full name.").max(100, "That name is too long."),
    email: z.string().trim().max(254).pipe(z.email("That doesn't look like an email address.")),
  })
  .strict();

type StaffRow = { id: string; display_name: string; email: string | null; active: boolean };

// Supervisors see and add staff in their own house. Adding a staff account is the one thing a
// supervisor can create: never another supervisor, and never in another house, so nobody can
// widen their own reach. Supervisor accounts are still made with `npm run user:add`.
export function staffRouter(db: Db, { passwords }: { passwords: boolean }): Router {
  const router = Router();

  // Everyone who has worked in the house, including removed accounts, so the review list can
  // still say who sent an older report. `active` tells the screens who can still be scheduled.
  router.get("/", async (req, res) => {
    const { rows } = await db.query<StaffRow>(
      `SELECT id, display_name, email, active FROM users
        WHERE residence_id = $1 AND role = 'staff' ORDER BY active DESC, display_name`,
      [req.user!.residenceId],
    );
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
      staff: { id: created.id, display_name: body.data.display_name, email: body.data.email, active: true },
      temporary_password: created.password,
    });
  });

  return router;
}
