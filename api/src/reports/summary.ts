import { z } from "zod";
import type { FieldCipher } from "../crypto.js";
import type { Db } from "../db/pool.js";
import { dddCode } from "./dddCodes.js";
import { INCIDENT_TYPES, type ReportFields } from "./fields.js";

// The answers kept in plain columns on reports, so counts don't need the key. Nothing here
// may ever say who was involved, which is why each value is checked against a fixed list
// rather than copied.
export type Summary = {
  incident_type: string | null;
  incident_date: string | null;
  ddd_code: string | null;
};

const KNOWN_TYPES = new Set<string>(INCIDENT_TYPES);
const realDate = z.iso.date();

export function summaryOf(fields: ReportFields): Summary {
  const type = fields.incident_type;
  return {
    // The API takes any short text here (a recording may say "Fall"), and free text could
    // hold a name, so anything off the list is counted as "Other" instead of copied.
    incident_type: type === undefined ? null : KNOWN_TYPES.has(type) ? type : "Other",
    // Checked again because a report saved long ago may hold a date today's rules refuse,
    // and Postgres would then refuse the whole update.
    incident_date: realDate.safeParse(fields.incident_date).success ? fields.incident_date! : null,
    // A code saved before the list existed may be a typo, so only real codes are kept.
    ddd_code: fields.ddd_code && dddCode(fields.ddd_code) ? fields.ddd_code : null,
  };
}

// Reports saved before the summary columns existed, filled in a batch at a time. Runs at
// start up after the migrations. Safe to run again and from two instances at once: each
// row is claimed with SKIP LOCKED and only touched while summary_filled is false.
export async function fillMissingSummaries(db: Db, cipher: FieldCipher, batch = 200): Promise<number> {
  let filled = 0;
  for (;;) {
    const client = await db.connect();
    let count = 0;
    try {
      await client.query("BEGIN");
      const { rows } = await client.query<{ id: string; fields_enc: string }>(
        "SELECT id, fields_enc FROM reports WHERE NOT summary_filled ORDER BY created_at LIMIT $1 FOR UPDATE SKIP LOCKED",
        [batch],
      );
      for (const row of rows) {
        const s = summaryOf(cipher.decryptJson<ReportFields>(row.fields_enc));
        // updated_at is left alone: nobody changed the report.
        await client.query(
          `UPDATE reports SET incident_type = $2, incident_date = $3, ddd_code = $4, summary_filled = true
            WHERE id = $1`,
          [row.id, s.incident_type, s.incident_date, s.ddd_code],
        );
      }
      await client.query("COMMIT");
      count = rows.length;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
    filled += count;
    if (count < batch) return filled;
  }
}
