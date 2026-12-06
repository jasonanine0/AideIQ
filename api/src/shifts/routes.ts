import { Router } from "express";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit } from "../audit.js";
import type { AuthUser } from "../auth/middleware.js";
import { inTransaction, type Db } from "../db/pool.js";
import { HttpError, notFound } from "../errors.js";

// A double is 16 hours and an overnight with a sleep shift can reach 24. Anything longer is
// almost certainly a typo, and it would leave the app open to that person for days.
export const MAX_SHIFT_HOURS = 24;
// Far enough ahead for a monthly rota, near enough that a wrong year is caught.
export const MAX_DAYS_AHEAD = 90;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const When = z.iso.datetime({ offset: true });
const AddBody = z.object({ user_id: z.uuid(), starts_at: When, ends_at: When }).strict();
const ChangeBody = z.object({ starts_at: When.optional(), ends_at: When.optional() }).strict();
const ListQuery = z.object({ days: z.coerce.number().int().min(1).max(MAX_DAYS_AHEAD).default(14) });

type ShiftRow = { id: string; user_id: string; display_name: string; starts_at: Date; ends_at: Date };

const SHIFT = `SELECT s.id, s.user_id, u.display_name, s.starts_at, s.ends_at
                 FROM shifts s JOIN users u ON u.id = s.user_id`;

// What's wrong with a proposed shift, in words a supervisor can act on, or null if it's fine.
export function shiftProblem(start: Date, end: Date, now: Date): string | null {
  if (end <= start) return "The shift has to end after it starts.";
  if (end.getTime() - start.getTime() > MAX_SHIFT_HOURS * HOUR) {
    return `A shift can be at most ${MAX_SHIFT_HOURS} hours. Add a second shift for longer cover.`;
  }
  if (end <= now) return "That shift would already be over. Pick a time that hasn't passed.";
  if (start.getTime() > now.getTime() + MAX_DAYS_AHEAD * DAY) return `Shifts can be added up to ${MAX_DAYS_AHEAD} days ahead.`;
  return null;
}

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new HttpError(400, "invalid_request", "Request did not pass validation",
      result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
  }
  return result.data;
}

const present = (r: ShiftRow) => ({
  id: r.id,
  user_id: r.user_id,
  display_name: r.display_name,
  starts_at: r.starts_at.toISOString(),
  ends_at: r.ends_at.toISOString(),
});

// Supervisors manage the shifts of staff in their own house. Shifts are what let staff
// sign in (see src/auth/middleware.ts), so every change is in the audit log, naming whose
// shift it was. A shift that has ended is a record of when someone had access and never changes.
export function shiftsRouter(db: Db, now: () => Date = () => new Date()): Router {
  const router = Router();

  // Locks the staff member's row so two supervisors saving at once can't both slip in an
  // overlapping shift. Staff in other houses, supervisors and inactive accounts are 404.
  async function lockStaff(tx: PoolClient, sup: AuthUser, userId: string) {
    const { rows } = await tx.query<{ id: string; display_name: string }>(
      `SELECT id, display_name FROM users
        WHERE id = $1 AND residence_id = $2 AND role = 'staff' AND active
        FOR UPDATE`,
      [userId, sup.residenceId],
    );
    if (!rows[0]) throw new HttpError(404, "not_found", "That staff member isn't in your house.");
    return rows[0];
  }

  // The shift with its staff member locked, or 404 if it isn't in the supervisor's house.
  async function lockShift(tx: PoolClient, sup: AuthUser, id: string): Promise<ShiftRow> {
    if (!z.uuid().safeParse(id).success) throw notFound();
    const owner = await tx.query<{ user_id: string }>(
      `SELECT s.user_id FROM shifts s JOIN users u ON u.id = s.user_id WHERE s.id = $1 AND u.residence_id = $2`,
      [id, sup.residenceId],
    );
    if (!owner.rows[0]) throw notFound();
    await lockStaff(tx, sup, owner.rows[0].user_id);
    const { rows } = await tx.query<ShiftRow>(`${SHIFT} WHERE s.id = $1 FOR UPDATE OF s`, [id]);
    if (!rows[0]) throw notFound();
    return rows[0];
  }

  async function refuseOverlap(tx: PoolClient, userId: string, name: string, start: Date, end: Date, except?: string) {
    const { rows } = await tx.query<ShiftRow>(
      `${SHIFT} WHERE s.user_id = $1 AND s.starts_at < $3 AND s.ends_at > $2 AND s.id IS DISTINCT FROM $4
        ORDER BY s.starts_at LIMIT 1`,
      [userId, start, end, except ?? null],
    );
    if (rows[0]) {
      throw new HttpError(409, "overlap", `That overlaps another shift for ${name}. Change or remove that one first.`, {
        shift: present(rows[0]),
      });
    }
  }

  function check(start: Date, end: Date) {
    const problem = shiftProblem(start, end, now());
    if (problem) throw new HttpError(400, "invalid_shift", problem);
  }

  // Shifts that haven't ended yet and start within the next `days` days, soonest first.
  router.get("/", async (req, res) => {
    const { days } = parse(ListQuery, req.query);
    const at = now();
    const { rows } = await db.query<ShiftRow>(
      `${SHIFT} WHERE u.residence_id = $1 AND u.active AND s.ends_at > $2 AND s.starts_at < $3
        ORDER BY s.starts_at, u.display_name`,
      [req.user!.residenceId, at, new Date(at.getTime() + days * DAY)],
    );
    res.json({ shifts: rows.map(present) });
  });

  router.post("/", async (req, res) => {
    const body = parse(AddBody, req.body);
    const start = new Date(body.starts_at);
    const end = new Date(body.ends_at);
    const shift = await inTransaction(db, async (tx) => {
      const staff = await lockStaff(tx, req.user!, body.user_id);
      check(start, end);
      await refuseOverlap(tx, staff.id, staff.display_name, start, end);
      const { rows } = await tx.query<{ id: string }>(
        "INSERT INTO shifts (user_id, starts_at, ends_at) VALUES ($1, $2, $3) RETURNING id",
        [staff.id, start, end],
      );
      await audit(tx, { userId: req.user!.id, action: "shift.added", subjectUserId: staff.id, ip: req.ip });
      return { id: rows[0]!.id, user_id: staff.id, display_name: staff.display_name, starts_at: start, ends_at: end };
    });
    res.status(201).json(present(shift));
  });

  router.patch("/:id", async (req, res) => {
    const body = parse(ChangeBody, req.body);
    const shift = await inTransaction(db, async (tx) => {
      const old = await lockShift(tx, req.user!, req.params.id);
      const at = now();
      if (old.ends_at <= at) throw new HttpError(409, "shift_ended", "That shift is over. It stays as a record of who was on.");

      const start = body.starts_at ? new Date(body.starts_at) : old.starts_at;
      const end = body.ends_at ? new Date(body.ends_at) : old.ends_at;
      // Once a shift has begun, its start is history: only how long it runs can change.
      if (old.starts_at <= at && start.getTime() !== old.starts_at.getTime()) {
        throw new HttpError(409, "shift_started", "That shift has already started, so only its end time can change.");
      }
      check(start, end);
      await refuseOverlap(tx, old.user_id, old.display_name, start, end, old.id);
      await tx.query("UPDATE shifts SET starts_at = $2, ends_at = $3 WHERE id = $1", [old.id, start, end]);
      await audit(tx, { userId: req.user!.id, action: "shift.changed", subjectUserId: old.user_id, ip: req.ip });
      return { ...old, starts_at: start, ends_at: end };
    });
    res.json(present(shift));
  });

  // A shift that hasn't started is deleted. One that is under way is ended now instead, so the
  // record of who was on stays true. The sign in grace period still applies after it ends,
  // which gives someone sent home time to finish a report they had open.
  router.delete("/:id", async (req, res) => {
    const result = await inTransaction(db, async (tx) => {
      const old = await lockShift(tx, req.user!, req.params.id);
      const at = now();
      if (old.ends_at <= at) throw new HttpError(409, "shift_ended", "That shift is over. It stays as a record of who was on.");

      if (old.starts_at >= at) {
        await tx.query("DELETE FROM shifts WHERE id = $1", [old.id]);
        await audit(tx, { userId: req.user!.id, action: "shift.removed", subjectUserId: old.user_id, ip: req.ip });
        return { removed: true, shift: null };
      }
      await tx.query("UPDATE shifts SET ends_at = $2 WHERE id = $1", [old.id, at]);
      await audit(tx, { userId: req.user!.id, action: "shift.ended_early", subjectUserId: old.user_id, ip: req.ip });
      return { removed: false, shift: present({ ...old, ends_at: at }) };
    });
    res.json(result);
  });

  return router;
}
