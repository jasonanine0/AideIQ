import type { FieldKey, ReportSend } from "../api/types";
import { INJURY_TEXT, formatWhen } from "../report/questions";
import { findCode } from "./dddCodes";

// The sends that answered a send back, newest first. The first send never has changes to
// show, so a report that was never sent back has nothing here.
export function resends(sends: ReportSend[]): ReportSend[] {
  return sends.filter((s) => s.sent_back).reverse();
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Dates and times the form stores as typed on the wall clock, so they are shown as typed
// rather than run through a time zone.
function wallDate(v: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  return m ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}` : v;
}
function wallTime(v: string): string {
  const m = /^(\d{2}):(\d{2})$/.exec(v);
  if (!m) return v;
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? "AM" : "PM"}`;
}

// One answer in plain words, the way the review screen shows it. A blank or cleared answer
// says so, so "before: Blank" reads as staff adding something rather than a missing value.
export function answerText(field: FieldKey, value: unknown): string {
  if (value === null || value === undefined || value === "" || (Array.isArray(value) && value.length === 0)) return "Blank";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  switch (field) {
    case "incident_date":
    case "discovered_date":
      return wallDate(String(value));
    case "incident_time":
    case "discovered_time":
      return wallTime(String(value));
    case "guardian_notified_at":
      return formatWhen(String(value));
    case "guardian_notified_by":
      return value === "phone" ? "By phone" : value === "in_person" ? "In person" : String(value);
    case "injury_level":
      return INJURY_TEXT[value as keyof typeof INJURY_TEXT] ?? String(value);
    case "ddd_code": {
      const code = findCode(String(value));
      return code ? `${code.code}, ${code.label}` : String(value);
    }
    case "witnesses":
      return Array.isArray(value) ? value.join(", ") : String(value);
    case "notifications":
      return Array.isArray(value)
        ? value.map((n: { who?: string; at?: string }) => (n.at ? `${n.who}, ${formatWhen(n.at)}` : String(n.who))).join("; ")
        : String(value);
    default:
      return String(value);
  }
}
