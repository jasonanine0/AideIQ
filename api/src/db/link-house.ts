// Lets a staff member sign in to another house in their agency, or takes one away.
// npm run user:house -- --email jane@agency.org                          lists their houses and the others in the agency
// npm run user:house -- --email jane@agency.org --add <residence id>
// npm run user:house -- --email jane@agency.org --remove <residence id>
// Their home house, the one whose supervisor manages the account, can't be removed.
import { parseArgs } from "node:util";
import { loadConfig } from "../config.js";
import { housesFor, linkHouse, unlinkHouse } from "../staff/houses.js";
import { migrate } from "./migrate.js";
import { createPool } from "./pool.js";

const { values } = parseArgs({ options: { email: { type: "string" }, add: { type: "string" }, remove: { type: "string" } } });
const db = createPool(loadConfig().DATABASE_URL);
await migrate(db);

const fail = async (message: string) => {
  console.error(message);
  await db.end();
  process.exit(1);
};

if (!values.email) await fail("Needs --email, and --add or --remove with a residence id to change anything.");
if (values.add && values.remove) await fail("Pick one of --add and --remove.");

const user = (
  await db.query<{ id: string; agency_id: string; residence_id: string; role: string; display_name: string }>(
    "SELECT id, agency_id, residence_id, role, display_name FROM users WHERE lower(email) = lower($1) AND active",
    [values.email!.trim()],
  )
).rows[0];
if (!user) await fail("No active account with that email.");
// Supervisors manage one house; giving them more would widen what they can see and approve.
if (user!.role !== "staff") await fail("Only staff accounts work at more than one house.");

const target = values.add ?? values.remove;
if (target) {
  const house = (await db.query("SELECT id FROM residences WHERE id::text = $1 AND agency_id = $2", [target, user!.agency_id])).rows[0];
  if (!house) await fail("No house with that id in their agency. Run with just --email to list them.");
  if (values.add) {
    await linkHouse(db, user!.id, target);
  } else if (target === user!.residence_id) {
    await fail("That's their home house, which can't be removed.");
  } else if (!(await unlinkHouse(db, user!.id, target))) {
    await fail("They weren't set up for that house.");
  }
}

const mine = await housesFor(db, user!.id);
const others = (
  await db.query<{ id: string; name: string }>("SELECT id, name FROM residences WHERE agency_id = $1 ORDER BY name", [user!.agency_id])
).rows.filter((h) => !mine.some((m) => m.id === h.id));
console.log(`${user!.display_name} can sign in to:`);
for (const h of mine) console.log(`  ${h.id}  ${h.name}${h.home ? "  (home)" : ""}`);
if (others.length) {
  console.log("Other houses in the agency:");
  for (const h of others) console.log(`  ${h.id}  ${h.name}`);
}
await db.end();
