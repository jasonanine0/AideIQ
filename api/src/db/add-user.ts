// Creates a real staff or supervisor account and prints a temporary password to hand over.
// npm run user:add -- --email jane@agency.org --name "Jane Doe" --role staff --residence <residence id>
// Run with no --residence to list residences.
import { parseArgs } from "node:util";
import { loadConfig } from "../config.js";
import { HttpError } from "../errors.js";
import { createAccount } from "../staff/accounts.js";
import { migrate } from "./migrate.js";
import { createPool } from "./pool.js";

const { values } = parseArgs({
  options: { email: { type: "string" }, name: { type: "string" }, role: { type: "string" }, residence: { type: "string" } },
});
const db = createPool(loadConfig().DATABASE_URL);
await migrate(db);

if (!values.residence) {
  const { rows } = await db.query("SELECT r.id, r.name, a.name AS agency FROM residences r JOIN agencies a ON a.id = r.agency_id ORDER BY a.name, r.name");
  console.log("Residences:");
  for (const r of rows) console.log(`  ${r.id}  ${r.agency} / ${r.name}`);
  await db.end();
  process.exit(values.email ? 1 : 0);
}
if (!values.email || !values.name || (values.role !== "staff" && values.role !== "supervisor")) {
  console.error('Needs --email, --name, --role staff|supervisor and --residence');
  process.exit(1);
}

const house = (await db.query<{ agency_id: string }>("SELECT agency_id FROM residences WHERE id = $1", [values.residence])).rows[0];
if (!house) {
  console.error("No residence with that id. Run without --residence to list them.");
  process.exit(1);
}
let password: string;
try {
  ({ password } = await createAccount(db, {
    agencyId: house.agency_id,
    residenceId: values.residence,
    role: values.role,
    displayName: values.name,
    email: values.email.trim(),
  }));
} catch (e) {
  if (!(e instanceof HttpError)) throw e;
  console.error(e.message);
  process.exit(1);
}
console.log(`Created ${values.role} ${values.name} <${values.email}>`);
console.log(`Temporary password: ${password}`);
console.log("Hand it over in person. They can change it from the app.");
await db.end();
