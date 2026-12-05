// Demo data only. Every client and person here is made up.
// Refuses to run unless AUTH_MODE=dev, so it can never touch a real agency database.
import { loadConfig } from "../config.js";
import { migrate } from "./migrate.js";
import { createPool } from "./pool.js";

const config = loadConfig();
if (config.AUTH_MODE !== "dev") {
  console.error("seed only runs with AUTH_MODE=dev");
  process.exit(1);
}

const db = createPool(config.DATABASE_URL);
await migrate(db);

const one = async <T>(sql: string, params: unknown[]) => (await db.query(sql, params)).rows[0] as T;

const agency = await one<{ id: string }>("INSERT INTO agencies (name) VALUES ($1) RETURNING id", ["Demo Care Agency"]);
const house = await one<{ id: string }>(
  "INSERT INTO residences (agency_id, name) VALUES ($1, $2) RETURNING id",
  [agency.id, "Maple House (demo)"],
);

const users = [
  { name: "Demo Supervisor", role: "supervisor" },
  { name: "Demo DSP One", role: "staff" },
  { name: "Demo DSP Two", role: "staff" },
];

console.log("Demo users (POST /dev/token with user_id):");
for (const u of users) {
  const row = await one<{ id: string }>(
    "INSERT INTO users (agency_id, residence_id, role, display_name) VALUES ($1, $2, $3, $4) RETURNING id",
    [agency.id, house.id, u.role, u.name],
  );
  if (u.role === "staff") {
    // A 12 hour shift that started two hours ago, so demo staff can log in right away.
    await db.query(
      "INSERT INTO shifts (user_id, starts_at, ends_at) VALUES ($1, now() - interval '2 hours', now() + interval '10 hours')",
      [row.id],
    );
  }
  console.log(`  ${u.role.padEnd(10)} ${u.name.padEnd(16)} ${row.id}`);
}

console.log("Demo clients:");
for (const [code, initials] of [["DEMO-001", "A.B."], ["DEMO-002", "C.D."]] as const) {
  const row = await one<{ id: string }>(
    "INSERT INTO clients (agency_id, residence_id, agency_client_id, initials) VALUES ($1, $2, $3, $4) RETURNING id",
    [agency.id, house.id, code, initials],
  );
  console.log(`  ${code} ${initials} ${row.id}`);
}

await db.end();
