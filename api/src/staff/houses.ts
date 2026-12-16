import type { PoolClient } from "pg";
import type { Db } from "../db/pool.js";

export type House = { id: string; name: string; home: boolean };

// The houses a person may sign in to, home house first, then by name.
export async function housesFor(db: Db | PoolClient, userId: string): Promise<House[]> {
  const { rows } = await db.query<House>(
    `SELECT h.id, h.name, h.id = u.residence_id AS home
       FROM user_residences ur
       JOIN users u ON u.id = ur.user_id
       JOIN residences h ON h.id = ur.residence_id
      WHERE ur.user_id = $1
      ORDER BY h.id = u.residence_id DESC, h.name, h.id`,
    [userId],
  );
  return rows;
}

// Lets a person sign in to one more house in their agency. Adding a house twice is fine.
// The database refuses a house in another agency.
export async function linkHouse(db: Db | PoolClient, userId: string, residenceId: string): Promise<void> {
  await db.query("INSERT INTO user_residences (user_id, residence_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [userId, residenceId]);
}

// Takes a house off the list. Sign ins for that house stop working on their next request.
// The database refuses to take off the home house.
export async function unlinkHouse(db: Db | PoolClient, userId: string, residenceId: string): Promise<boolean> {
  const { rowCount } = await db.query("DELETE FROM user_residences WHERE user_id = $1 AND residence_id = $2", [userId, residenceId]);
  return (rowCount ?? 0) > 0;
}
