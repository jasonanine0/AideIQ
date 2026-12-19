import type { FieldKey, InjuryLevel, ReportFields, Warning } from "../api/types";

// The plain question staff see for each field. Written the way a supervisor would ask it.
export const QUESTIONS: Record<FieldKey, string> = {
  incident_date: "What day did it happen?",
  incident_time: "What time did it happen?",
  discovered_date: "What day was it found out?",
  discovered_time: "What time was it found out?",
  location: "Where did it happen?",
  incident_type: "What kind of incident was it?",
  ddd_code: "Which DDD incident code applies?",
  description: "What happened?",
  antecedent: "What was going on just before?",
  actions_taken: "What did you do?",
  injury_occurred: "Was anyone hurt?",
  injury_level: "How serious was the injury?",
  injury_description: "Describe the injury.",
  medical_attention: "Did anyone get medical attention?",
  called_911: "Did you call 911?",
  guardian_notified_at: "When was the guardian told?",
  guardian_notified_by: "How was the guardian told?",
  law_enforcement_notified: "Were the police contacted?",
  notifications: "Who else was notified?",
  witnesses: "Who saw it happen?",
};

// How serious an injury was, in the words the supervisor sees.
export const INJURY_TEXT: Record<InjuryLevel, string> = {
  none: "None",
  minor: "Minor: first aid only",
  moderate: "Moderate: seen by a nurse or doctor",
  major: "Major: needs a hospital",
};

// The API can flag both "not told yet" and "over 2 hours" at once. That means the call is
// overdue, so it becomes one message rather than two that seem to disagree.
export function guardianWarning(warnings: Warning[], audience: "staff" | "supervisor"): string | null {
  const notTold = warnings.includes("guardian_not_yet_notified");
  const late = warnings.includes("guardian_notice_over_2_hours");
  if (notTold && late) {
    return audience === "staff"
      ? "It's been more than 2 hours and the guardian hasn't been told. Call them now, and say why it was late in what you did."
      : "No guardian call is recorded and the 2 hour limit has passed. Check with staff when the guardian was told.";
  }
  if (notTold) {
    return audience === "staff"
      ? "The guardian hasn't been told yet. They must hear by phone or in person within 2 hours."
      : "No guardian call is recorded yet. It's due within 2 hours of the incident.";
  }
  if (late) {
    return audience === "staff"
      ? "The guardian was told more than 2 hours after the incident. Say why in what you did."
      : "The guardian was told more than 2 hours after the incident. Check that the report says why.";
  }
  return null;
}

// Incident categories as listed in the DDD guide to Circular #14. The supervisor assigns
// the exact code. https://nj.gov/humanservices/ddd/assets/documents/services/sc_guide_to_incident_reporting.pdf
// INCIDENT_TYPES in api/src/reports/fields.ts is the same list (it decides what the API counts
// by type); a test there keeps the two equal.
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

// What the form should still ask for, given what has been filled in so far.
// Mirrors missingForSubmit in the API; the API is the final word.
export function stillNeeded(f: ReportFields): FieldKey[] {
  const required: FieldKey[] = [
    "incident_date",
    "incident_time",
    "location",
    "incident_type",
    "description",
    "actions_taken",
    "injury_occurred",
    "medical_attention",
  ];
  const out = required.filter((k) => f[k] === undefined || f[k] === "");
  if (f.injury_occurred) {
    if (!f.injury_level) out.push("injury_level");
    if (!f.injury_description) out.push("injury_description");
  }
  return out;
}

// Local date and time helpers. Incident times are entered as the time on the wall clock.
const pad = (n: number) => String(n).padStart(2, "0");
export const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const localTime = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const yesterday = () => localDate(new Date(Date.now() - 86_400_000));

export const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
export const isTime = (s: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

// Accepts "2:30", "230", "14:30" and returns "HH:MM", or null if it isn't a time.
export function normalizeTime(raw: string): string | null {
  const digits = raw.replace(/[^\d]/g, "");
  if (digits.length < 3 || digits.length > 4) return isTime(raw) ? raw : null;
  const t = `${digits.slice(0, -2).padStart(2, "0")}:${digits.slice(-2)}`;
  return isTime(t) ? t : null;
}

export function toIso(date: string, time: string): string {
  return new Date(`${date}T${time}:00`).toISOString();
}

export function splitIso(iso: string): { date: string; time: string } {
  const d = new Date(iso);
  return { date: localDate(d), time: localTime(d) };
}

export function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
