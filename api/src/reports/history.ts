import { ReportFields } from "./fields.js";

type FieldKey = keyof ReportFields;
const FIELD_ORDER = Object.keys(ReportFields.shape) as FieldKey[];

export type FieldChange = { field: FieldKey; before: unknown; after: unknown };

// One saved copy of the report, already decrypted.
export type Version = {
  kind: "sent" | "returned";
  by: string;
  at: Date;
  fields: ReportFields;
  transcript: string | null;
  reason: string | null;
};

export type Send = {
  number: number;
  sent_at: Date;
  sent_by: string;
  // The send back this send answers, or null for the first time it was sent.
  sent_back: { at: Date; by: string; reason: string } | null;
  // What staff changed between that send back and this send. Empty on the first send.
  changed: FieldChange[];
  transcript_changed: boolean;
};

// Answers that differ, in the order the form asks them. A missing answer is null on its side.
export function fieldChanges(before: ReportFields, after: ReportFields): FieldChange[] {
  const changes: FieldChange[] = [];
  for (const field of FIELD_ORDER) {
    if (JSON.stringify(before[field]) === JSON.stringify(after[field])) continue;
    changes.push({ field, before: before[field] ?? null, after: after[field] ?? null });
  }
  return changes;
}

// Each send is compared with the send back before it, not the send before it. Anything a
// supervisor filled in while reviewing (the DDD code, the guardian call) is already in the
// send back's copy, so only what staff changed in answer to the note shows up.
export function sendsFrom(versions: Version[]): Send[] {
  const sends: Send[] = [];
  let lastReturn: Version | null = null;
  for (const v of versions) {
    if (v.kind === "returned") {
      lastReturn = v;
      continue;
    }
    sends.push({
      number: sends.length + 1,
      sent_at: v.at,
      sent_by: v.by,
      sent_back: lastReturn ? { at: lastReturn.at, by: lastReturn.by, reason: lastReturn.reason ?? "" } : null,
      changed: lastReturn ? fieldChanges(lastReturn.fields, v.fields) : [],
      transcript_changed: lastReturn ? lastReturn.transcript !== v.transcript : false,
    });
    lastReturn = null;
  }
  return sends;
}
