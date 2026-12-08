import type { PoolClient } from "pg";
import type { Role } from "../auth/middleware.js";
import { hashPassword, temporaryPassword } from "../auth/passwords.js";
import type { Db } from "../db/pool.js";
import { HttpError } from "../errors.js";

export type NewAccount = { agencyId: string; residenceId: string; role: Role; displayName: string; email: string };

// Postgres's code for a unique index refusing a row: here, users_email on lower(email).
const UNIQUE_VIOLATION = "23505";

export const emailTaken = () =>
  new HttpError(409, "email_taken", "There's already an account with that email. Each person needs their own email.");

// Creates a password account and returns the temporary password. Only its hash is stored, so
// this is the one moment anyone can see it. Shared by the supervisor screen and `npm run user:add`.
export async function createAccount(db: Db | PoolClient, account: NewAccount): Promise<{ id: string; password: string }> {
  const password = temporaryPassword();
  try {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO users (agency_id, residence_id, role, display_name, email, password_hash)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [account.agencyId, account.residenceId, account.role, account.displayName, account.email, await hashPassword(password)],
    );
    return { id: rows[0]!.id, password };
  } catch (e) {
    if ((e as { code?: string }).code === UNIQUE_VIOLATION) throw emailTaken();
    throw e;
  }
}

// Gives an existing account a new temporary password and clears any lock and wrong tries.
// Like createAccount, the password is returned this once and only its hash is kept.
export async function resetPassword(db: Db | PoolClient, userId: string): Promise<string> {
  const password = temporaryPassword();
  await db.query("UPDATE users SET password_hash = $2, failed_logins = 0, locked_until = NULL WHERE id = $1", [
    userId,
    await hashPassword(password),
  ]);
  return password;
}
