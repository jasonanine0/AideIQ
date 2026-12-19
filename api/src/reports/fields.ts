import { z } from "zod";
import { dddCode } from "./dddCodes.js";

// Sources (checked 2026-11-05):
// NJ DDD Division Circular #14, "Reporting Unusual Incidents", effective 2007-11-01
//   https://www.nj.gov/humanservices/ddd/assets/documents/circulars/DC14.pdf
// DDD "Your Quick Reference Guide to Incident Reporting"
//   https://nj.gov/humanservices/ddd/assets/documents/providers/incident-reporting-guide.pdf
//
// Levels: A+ and A are phoned in immediately, written report the same working day
// (next working day if after hours). B is due by the next working day. Level C exists
// but applies only to developmental centers, so community providers use A+, A and B.
// The AI may suggest a level; the supervisor always confirms it.
export const INCIDENT_LEVELS = ["A+", "A", "B"] as const;

// Circular #14 injury levels: none; minor = basic first aid only; moderate = treatment
// by a medical professional beyond first aid; major = treatment only a hospital can give.
export const INJURY_LEVELS = ["none", "minor", "moderate", "major"] as const;

// Stephen Komninos' Law: guardians must be told in person or by phone within two hours
// of every incident. This is stricter than the "next working day" in Circular #14.
export const GUARDIAN_NOTICE_MINUTES = 120;
export const GUARDIAN_NOTICE_METHODS = ["phone", "in_person"] as const;

// The incident types staff pick from, as listed in the DDD guide to Circular #14:
//   https://nj.gov/humanservices/ddd/assets/documents/services/sc_guide_to_incident_reporting.pdf
// The answer itself still takes any short text, since a recording may describe the type in
// its own words. This list decides what is counted by type (see summary.ts).
// mobile/src/report/questions.ts carries the same list for the picker; a test keeps the two equal.
export const INCIDENT_TYPES = [
  "Injury",
  "Medical",
  "Elopement",
  "Walk away",
  "Restraint use",
  "Rights violation",
  "Danielle's Law (911 call)",
  "Abuse (alleged)",
  "Neglect (alleged)",
  "Exploitation (alleged)",
  "Sexual contact",
  "Sexual conduct",
  "Sexual assault (alleged)",
  "Suicide attempt",
  "Death",
  "Operational",
] as const;

const text = (max: number) => z.string().trim().min(1).max(max);

// Every field is optional while a report is a draft. The AI extraction step (build step 3)
// fills these from the transcript; staff and supervisors can edit them.
export const ReportFields = z
  .object({
    incident_date: z.iso.date(),
    incident_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "use 24 hour HH:MM"),
    location: text(200),
    discovered_date: z.iso.date(),
    discovered_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "use 24 hour HH:MM"),
    incident_type: text(100),
    // A Circular #14 community incident code (for example IN216), from the list in dddCodes.ts.
    ddd_code: z.string().refine((c) => dddCode(c) !== undefined, "not a Circular #14 community incident code"),
    description: text(5000),
    antecedent: text(2000),
    actions_taken: text(3000),
    injury_occurred: z.boolean(),
    injury_level: z.enum(INJURY_LEVELS),
    injury_description: text(2000),
    medical_attention: z.boolean(),
    // Danielle's Law: 911 must be called in a life threatening emergency.
    called_911: z.boolean(),
    guardian_notified_at: z.iso.datetime(),
    guardian_notified_by: z.enum(GUARDIAN_NOTICE_METHODS),
    law_enforcement_notified: z.boolean(),
    notifications: z.array(z.object({ who: text(200), at: z.iso.datetime() })).max(20),
    witnesses: z.array(text(200)).max(20),
  })
  .partial()
  .strict();

export type ReportFields = z.infer<typeof ReportFields>;

const ALWAYS_REQUIRED: (keyof ReportFields)[] = [
  "incident_date",
  "incident_time",
  "location",
  "incident_type",
  "description",
  "actions_taken",
  "injury_occurred",
  "medical_attention",
];

// Returns the fields a report still needs before staff can submit it.
export function missingForSubmit(fields: ReportFields): (keyof ReportFields)[] {
  const missing = ALWAYS_REQUIRED.filter((key) => fields[key] === undefined);
  if (fields.injury_occurred === true) {
    if (!fields.injury_level) missing.push("injury_level");
    if (!fields.injury_description) missing.push("injury_description");
  }
  return missing;
}

// Checked when the supervisor approves. Guardian notification is recorded, not invented:
// if it happened late, the report still says so truthfully and carries a warning.
export function missingForApproval(fields: ReportFields): (keyof ReportFields)[] {
  const missing = missingForSubmit(fields);
  // A code saved before the list existed may be a typo, so it has to be picked again.
  if (!fields.ddd_code || !dddCode(fields.ddd_code)) missing.push("ddd_code");
  if (!fields.guardian_notified_at) missing.push("guardian_notified_at");
  if (!fields.guardian_notified_by) missing.push("guardian_notified_by");
  return missing;
}

// Incident date and time are entered as New Jersey local time.
export function incidentInstant(date: string, time: string): Date {
  const asUtc = new Date(`${date}T${time}:00Z`);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(asUtc);
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const shownAsLocal = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  return new Date(asUtc.getTime() - (shownAsLocal - asUtc.getTime()));
}

export type ComplianceWarning = "guardian_notice_over_2_hours" | "guardian_not_yet_notified";

// Shown to staff and supervisors so problems are caught while there is still time to act.
export function complianceWarnings(fields: ReportFields, now = new Date()): ComplianceWarning[] {
  if (!fields.incident_date || !fields.incident_time) return [];
  const deadline = incidentInstant(fields.incident_date, fields.incident_time).getTime() + GUARDIAN_NOTICE_MINUTES * 60_000;
  if (fields.guardian_notified_at) {
    return new Date(fields.guardian_notified_at).getTime() > deadline ? ["guardian_notice_over_2_hours"] : [];
  }
  return now.getTime() > deadline ? ["guardian_notice_over_2_hours", "guardian_not_yet_notified"] : ["guardian_not_yet_notified"];
}
