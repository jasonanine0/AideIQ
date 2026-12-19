import { createApp } from "./app.js";
import { loadConfig, oldKeys } from "./config.js";
import { FieldCipher } from "./crypto.js";
import { migrate } from "./db/migrate.js";
import { createPool } from "./db/pool.js";
import { fillMissingSummaries } from "./reports/summary.js";

const config = loadConfig();
const db = createPool(config.DATABASE_URL);

const applied = await migrate(db);
if (applied.length) console.log(`applied migrations: ${applied.join(", ")}`);

// Reports from before the plain summary columns get them now. A failure here only means
// some counts are missing those reports, so it is logged and the API starts anyway. Only the
// error's name and code are logged, since a database error can quote the value it refused.
try {
  const cipher = new FieldCipher(config.DATA_ENCRYPTION_KEY, config.DATA_ENCRYPTION_KEY_ID, oldKeys(config));
  const filled = await fillMissingSummaries(db, cipher);
  if (filled) console.log(`filled the summary of ${filled} older reports`);
} catch (err) {
  const e = err as { name?: string; code?: string };
  console.error(`could not fill older report summaries: ${e?.name ?? "Error"}${e?.code ? ` (${e.code})` : ""}`);
}

createApp(config, db).listen(config.PORT, () => {
  console.log(`AideIQ API on :${config.PORT} (auth: ${config.AUTH_MODE})`);
});
