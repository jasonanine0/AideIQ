import type { RequestHandler } from "express";
import type { Db } from "../db/pool.js";
import { HttpError, forbidden } from "../errors.js";
import { LOCATION_HEADER, checkFix, farAway, parseFix } from "./geofence.js";
import type { TokenVerifier } from "./tokens.js";

export type Role = "staff" | "supervisor";

export type AuthUser = {
  id: string;
  agencyId: string;
  // The house this sign in is for: the one picked at sign in, or the person's home house.
  // Everything house shaped (clients, reports, the location check) goes by this one.
  residenceId: string;
  role: Role;
  displayName: string;
  houseName: string;
  // True when staff must be at the house to use the app.
  locationRequired: boolean;
};

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

const unauthorized = () => new HttpError(401, "unauthorized", "Sign in required");

type UserRow = {
  id: string;
  agency_id: string;
  residence_id: string;
  role: Role;
  display_name: string;
  house_name: string;
  latitude: number | null;
  longitude: number | null;
  geofence_radius_m: number;
};

// Joined through user_residences, so a token for a house the person has since been taken
// off finds nobody and stops working at once.
const USER = `SELECT u.id, u.agency_id, h.id AS residence_id, u.role, u.display_name,
                     h.name AS house_name, h.latitude, h.longitude, h.geofence_radius_m
                FROM users u
                JOIN user_residences ur ON ur.user_id = u.id
                JOIN residences h ON h.id = ur.residence_id`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

    // Microsoft tokens don't carry a house yet, so those sign ins use the home house.
    const picked = identity.kind === "local" ? identity.residenceId : undefined;
    if (picked !== undefined && !UUID.test(picked)) return next(unauthorized());

    const { rows } =
      identity.kind === "entra"
        ? await db.query<UserRow>(`${USER} WHERE u.entra_oid = $1 AND u.active AND h.id = u.residence_id`, [identity.oid])
        : await db.query<UserRow>(`${USER} WHERE u.id = $1 AND u.active AND h.id = COALESCE($2::uuid, u.residence_id)`, [
            identity.userId,
            picked ?? null,
          ]);

    const row = rows[0];
    if (!row) return next(unauthorized());

    // Staff can only use the app around a scheduled shift at the house they signed in to, so a
    // shift at one house never opens another. Supervisors are not limited.
    if (row.role === "staff") {
      const onShift = await db.query(
        `SELECT 1 FROM shifts
          WHERE user_id = $1 AND residence_id = $3
            AND now() BETWEEN starts_at - make_interval(mins => $2) AND ends_at + make_interval(mins => $2)
          LIMIT 1`,
        [row.id, shiftGraceMinutes, row.residence_id],
      );
      if (onShift.rowCount === 0) {
        return next(new HttpError(403, "off_shift", `You can only use the app during a scheduled shift at ${row.house_name}`));
      }

      // And only at their house, when the house's location has been set.
      if (row.latitude !== null && row.longitude !== null) {
        const verdict = checkFix(parseFix(req.get(LOCATION_HEADER)), { lat: row.latitude, lng: row.longitude, radiusM: row.geofence_radius_m });
        if (!verdict.ok) {
          const message = {
            location_needed: `AideIQ needs your location to check you're at ${row.house_name}. Turn on location for AideIQ and try again.`,
            location_unclear: "Your phone can't pin down where you are. Step near a window or turn on WiFi, then try again.",
            off_site: `You can only use AideIQ at ${row.house_name}. You're ${farAway(verdict.distanceM ?? 0)} away.`,
          }[verdict.reason];
          return next(new HttpError(403, verdict.reason, message));
        }
      }
    }

    req.user = {
      id: row.id,
      agencyId: row.agency_id,
      residenceId: row.residence_id,
      role: row.role,
      displayName: row.display_name,
      houseName: row.house_name,
      locationRequired: row.latitude !== null,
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
