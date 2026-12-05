import type { PoolClient } from "pg";
import type { Db } from "./db/pool.js";

export type AuditAction =
  | "report.create"
  | "report.view"
  | "report.edit"
  | "report.record"
  | "report.submit"
  | "report.return"
  | "report.approve"
  | "report.export"
  | "auth.login"
  | "auth.failed"
  | "auth.locked"
  | "auth.password_changed"
  | "residence.location_set"
  | "residence.location_cleared";

// Pass the transaction client when the audit row must commit or roll back with the change itself.
export async function audit(
  db: Db | PoolClient,
  entry: { userId: string; action: AuditAction; reportId?: string; ip?: string },
): Promise<void> {
  await db.query("INSERT INTO audit_log (user_id, action, report_id, ip) VALUES ($1, $2, $3, $4)", [
    entry.userId,
    entry.action,
    entry.reportId ?? null,
    entry.ip ?? null,
  ]);
}
