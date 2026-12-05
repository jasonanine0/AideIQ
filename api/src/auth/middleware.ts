import type { RequestHandler } from "express";
import type { Db } from "../db/pool.js";
import { HttpError, forbidden } from "../errors.js";
import type { TokenVerifier } from "./tokens.js";

export type Role = "staff" | "supervisor";

export type AuthUser = {
  id: string;
  agencyId: string;
  residenceId: string;
  role: Role;
  displayName: string;
};

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

const unauthorized = () => new HttpError(401, "unauthorized", "Sign in required");

type UserRow = { id: string; agency_id: string; residence_id: string; role: Role; display_name: string };

export function authenticate(db: Db, verifier: TokenVerifier, shiftGraceMinutes: number): RequestHandler {
  return async (req, _res, next) => {
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) return next(unauthorized());

    let identity;
    try {
      identity = await verifier.verify(header.slice(7));
    } catch {
      return next(unauthorized());
    }

    const { rows } =
      identity.kind === "entra"
        ? await db.query<UserRow>("SELECT * FROM users WHERE entra_oid = $1 AND active", [identity.oid])
        : await db.query<UserRow>("SELECT * FROM users WHERE id = $1 AND active", [identity.userId]);

    const row = rows[0];
    if (!row) return next(unauthorized());

    // Staff can only use the app around a scheduled shift. Supervisors are not limited.
    if (row.role === "staff") {
      const onShift = await db.query(
        `SELECT 1 FROM shifts
          WHERE user_id = $1
            AND now() BETWEEN starts_at - make_interval(mins => $2) AND ends_at + make_interval(mins => $2)
          LIMIT 1`,
        [row.id, shiftGraceMinutes],
      );
      if (onShift.rowCount === 0) {
        return next(new HttpError(403, "off_shift", "You can only use the app during your scheduled shift"));
      }
    }

    req.user = {
      id: row.id,
      agencyId: row.agency_id,
      residenceId: row.residence_id,
      role: row.role,
      displayName: row.display_name,
    };
    next();
  };
}

export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) return next(unauthorized());
    if (!roles.includes(req.user.role)) return next(forbidden());
    next();
  };
}
