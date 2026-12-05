import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { migrate } from "./db/migrate.js";
import { createPool } from "./db/pool.js";

const config = loadConfig();
const db = createPool(config.DATABASE_URL);

const applied = await migrate(db);
if (applied.length) console.log(`applied migrations: ${applied.join(", ")}`);

createApp(config, db).listen(config.PORT, () => {
  console.log(`AideIQ API on :${config.PORT} (auth: ${config.AUTH_MODE})`);
});
