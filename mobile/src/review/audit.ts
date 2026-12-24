import type { AuditEvent } from "../api/types";
import { formatWhen } from "../report/questions";

// What each audit action means, said the way a supervisor would. Matches AuditAction in
// api/src/audit.ts for the actions that are about a report.
const ACTIONS: Record<string, string> = {
  "report.create": "started the report",
  "report.view": "opened it",
  "report.history": "looked at what staff changed",
  "report.audit": "looked at who opened it",
  "report.edit": "changed answers",
  "report.record": "recorded answers",
  "report.submit": "sent it for review",
  "report.return": "sent it back",
  "report.approve": "approved it",
  "report.export": "downloaded the PDF",
};

// An action this build doesn't know yet is still shown, by its name, rather than hidden.
export function actionText(action: string): string {
  return ACTIONS[action] ?? action;
}

export type TrailRow = {
  key: string;
  who: string;
  role: string;
  did: string;
  times: number;
  last: string;
};

// The trail newest first, with runs of the same person doing the same thing folded into one
// row, so opening a report five times in a shift reads as one line and not five. Runs are
// only folded when nothing else happened in between, so the order of events stays true.
export function trailRows(events: AuditEvent[], meId?: string): TrailRow[] {
  const rows: TrailRow[] = [];
  let prev: AuditEvent | undefined;
  for (const e of events) {
    const top = rows[rows.length - 1];
    if (top && prev && prev.by.id === e.by.id && prev.action === e.action) {
      top.times += 1;
      top.last = e.at;
    } else {
      rows.push({
        key: `${rows.length}-${e.at}`,
        who: e.by.id === meId ? "You" : e.by.name,
        role: e.by.role,
        did: actionText(e.action),
        times: 1,
        last: e.at,
      });
    }
    prev = e;
  }
  return rows.reverse();
}

// When, in words: "Dec 24, 4:10 PM", or "3 times, last Dec 24, 4:10 PM" for a folded run.
export function whenText(row: TrailRow): string {
  return row.times === 1 ? formatWhen(row.last) : `${row.times} times, last ${formatWhen(row.last)}`;
}

// Everyone in the trail, once each, so the card can say who has been in the report at a glance.
export function people(events: AuditEvent[]): number {
  return new Set(events.map((e) => e.by.id)).size;
}
