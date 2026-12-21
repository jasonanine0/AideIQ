import { Router } from "express";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit } from "../audit.js";
import type { AuthUser } from "../auth/middleware.js";
import { inTransaction, type Db } from "../db/pool.js";
import { HttpError, notFound } from "../errors.js";
import { typedOrInstant } from "../houseTime.js";

// A double is 16 hours and an overnight with a sleep shift can reach 24. Anything longer is
// almost certainly a typo, and it would leave the app open to that person for days.
export const MAX_SHIFT_HOURS = 24;
// Far enough ahead for a monthly rota, near enough that a wrong year is caught.
export const MAX_DAYS_AHEAD = 90;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

// Times come as typed on the house clock ("2026-12-21T23:00"), or as an instant with an offset.
// An overnight's end is sent with the next day's date, so the API never has to guess it.
const When = typedOrInstant(true);
const AddBody = z.object({ user_id: z.uuid(), starts_at: When, ends_at: When }).strict();
const ChangeBody = z.object({ starts_at: When.optional(), ends_at: When.optional() }).strict();
const ListQuery = z.object({ days: z.coerce.number().int().min(1).max(MAX_DAYS_AHEAD).default(14) });

type ShiftRow = {
  id: string;
  user_id: string;
  display_name: string;
  residence_id: string;
  house_name: string;
  starts_at: Date;
  ends_at: Date;
};

const SHIFT = `SELECT s.id, s.user_id, u.display_name, s.residence_id, h.name AS house_name, s.starts_at, s.ends_at
                 FROM shifts s
                 JOIN users u ON u.id = s.user_id
                 JOIN residences h ON h.id = s.residence_id`;

// Active staff set up to work at the house: its own staff, and staff from other houses in the
// agency who cover it too. These are the people its supervisor can put on the rota.
const SCHEDULABLE = `FROM users u
                     JOIN user_residences ur ON ur.user_id = u.id AND ur.residence_id = $1
                    WHERE u.role = 'staff' AND u.active`;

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
  residence_id: r.residence_id,
  house_name: r.house_name,
  starts_at: r.starts_at.toISOString(),
  ends_at: r.ends_at.toISOString(),
});

// Supervisors manage the shifts at their own house, for anyone set up to work there, including
// staff whose home is another house. A shift is at one house and lets that person sign in there
// only (see src/auth/middleware.ts), so every change is in the audit log, naming whose shift it
// was. A shift that has ended is a record of when someone had access and never changes.
export function shiftsRouter(db: Db, now: () => Date = () => new Date()): Router {
  const router = Router();

  // Locks the staff member's row so two supervisors saving at once, even at different houses,
  // can't both slip in an overlapping shift. Staff not set up for this house, supervisors and
  // inactive accounts are 404.
  async function lockStaff(tx: PoolClient, sup: AuthUser, userId: string) {
    const { rows } = await tx.query<{ id: string; display_name: string }>(
      `SELECT u.id, u.display_name ${SCHEDULABLE} AND u.id = $2 FOR UPDATE OF u`,
      [sup.residenceId, userId],
    );
    if (!rows[0]) throw new HttpError(404, "not_found", "That staff member isn't set up to work in your house.");
    return rows[0];
  }

  // The shift with its staff member locked, or 404 if it isn't at the supervisor's house.
  // A shift the same person has at another house belongs to that house's supervisor.
  async function lockShift(tx: PoolClient, sup: AuthUser, id: string): Promise<ShiftRow> {
    if (!z.uuid().safeParse(id).success) throw notFound();
    const owner = await tx.query<{ user_id: string }>("SELECT user_id FROM shifts WHERE id = $1 AND residence_id = $2", [
      id,
      sup.residenceId,
    ]);
    if (!owner.rows[0]) throw notFound();
    await lockStaff(tx, sup, owner.rows[0].user_id);
    const { rows } = await tx.query<ShiftRow>(`${SHIFT} WHERE s.id = $1 FOR UPDATE OF s`, [id]);
    if (!rows[0]) throw notFound();
    return rows[0];
  }

  async function refuseOverlap(tx: PoolClient, here: string, userId: string, name: string, start: Date, end: Date, except?: string) {
    const { rows } = await tx.query<ShiftRow>(
      `${SHIFT} WHERE s.user_id = $1 AND s.starts_at < $3 AND s.ends_at > $2 AND s.id IS DISTINCT FROM $4
        ORDER BY s.starts_at LIMIT 1`,
      [userId, start, end, except ?? null],
    );
    // Checked across every house: nobody can be on at two houses at once. The message names the
    // other house so the supervisor knows to ask its supervisor rather than hunt for it here.
    const other = rows[0];
    if (other) {
      const where = other.residence_id === here ? "" : ` at ${other.house_name}`;
      throw new HttpError(409, "overlap", `That overlaps another shift for ${name}${where}. Change or remove that one first.`, {
        shift: present(other),
      });
    }
  }

  function check(start: Date, end: Date) {
    const problem = shiftProblem(start, end, now());
    if (problem) throw new HttpError(400, "invalid_shift", problem);
  }

  // Shifts at this house that haven't ended yet and start within the next `days` days, soonest
  // first. Someone since taken off the house drops out, since those shifts can't let them in.
  router.get("/", async (req, res) => {
    const { days } = parse(ListQuery, req.query);
    const at = now();
    const { rows } = await db.query<ShiftRow>(
      `${SHIFT} JOIN user_residences ur ON ur.user_id = s.user_id AND ur.residence_id = s.residence_id
        WHERE s.residence_id = $1 AND u.active AND s.ends_at > $2 AND s.starts_at < $3
        ORDER BY s.starts_at, u.display_name`,
      [req.user!.residenceId, at, new Date(at.getTime() + days * DAY)],
    );
    res.json({ shifts: rows.map(present) });
  });

  // Who can be put on a shift here. `home_house` names the house a visiting staff member
  // comes from, and is null for the house's own staff, who come first.
  router.get("/staff", async (req, res) => {
    const { rows } = await db.query<{ id: string; display_name: string; home_house: string | null }>(
      `SELECT u.id, u.display_name,
              CASE WHEN u.residence_id = $1 THEN NULL ELSE (SELECT name FROM residences WHERE id = u.residence_id) END AS home_house
         ${SCHEDULABLE}
        ORDER BY u.residence_id = $1 DESC, u.display_name`,
      [req.user!.residenceId],
    );
    res.json({ staff: rows });
  });

  router.post("/", async (req, res) => {
    const body = parse(AddBody, req.body);
    const start = new Date(body.starts_at);
    const end = new Date(body.ends_at);
    const shift = await inTransaction(db, async (tx) => {
      const staff = await lockStaff(tx, req.user!, body.user_id);
      check(start, end);
      await refuseOverlap(tx, req.user!.residenceId, staff.id, staff.display_name, start, end);
      const { rows } = await tx.query<{ id: string }>(
        "INSERT INTO shifts (user_id, residence_id, starts_at, ends_at) VALUES ($1, $2, $3, $4) RETURNING id",
        [staff.id, req.user!.residenceId, start, end],
      );
      await audit(tx, { userId: req.user!.id, action: "shift.added", subjectUserId: staff.id, ip: req.ip });
      return {
        id: rows[0]!.id,
        user_id: staff.id,
        display_name: staff.display_name,
        residence_id: req.user!.residenceId,
        house_name: req.user!.houseName,
        starts_at: start,
        ends_at: end,
      };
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
      await refuseOverlap(tx, old.residence_id, old.user_id, old.display_name, start, end, old.id);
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
