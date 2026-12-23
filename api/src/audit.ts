import type { PoolClient } from "pg";
import type { Db } from "./db/pool.js";

export type AuditAction =
  | "report.create"
  | "report.view"
  | "report.history"
  | "report.audit"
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
  | "residence.location_cleared"
  | "shift.added"
  | "shift.changed"
  | "shift.ended_early"
  | "shift.removed"
  | "user.added"
  | "user.password_reset"
  | "user.unlocked";

// Pass the transaction client when the audit row must commit or roll back with the change itself.
export async function audit(
  db: Db | PoolClient,
  entry: { userId: string; action: AuditAction; reportId?: string; subjectUserId?: string; ip?: string },
): Promise<void> {
  await db.query("INSERT INTO audit_log (user_id, action, report_id, subject_user_id, ip) VALUES ($1, $2, $3, $4, $5)", [
    entry.userId,
    entry.action,
    entry.reportId ?? null,
    entry.subjectUserId ?? null,
    entry.ip ?? null,
  ]);
}
