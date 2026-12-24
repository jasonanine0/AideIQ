// Mirrors the AideIQ API (aideiq-api/src/reports). Keep the two in step.

export type Role = "staff" | "supervisor";
export type ReportStatus = "draft" | "submitted" | "returned" | "approved";
export type InjuryLevel = "none" | "minor" | "moderate" | "major";
export type NoticeMethod = "phone" | "in_person";
export type Level = "A+" | "A" | "B";
export type Warning = "guardian_notice_over_2_hours" | "guardian_not_yet_notified";

export type ReportFields = Partial<{
  incident_date: string; // YYYY-MM-DD, New Jersey local
  incident_time: string; // HH:MM, 24 hour
  discovered_date: string;
  discovered_time: string;
  location: string;
  incident_type: string;
  ddd_code: string;
  description: string;
  antecedent: string;
  actions_taken: string;
  injury_occurred: boolean;
  injury_level: InjuryLevel;
  injury_description: string;
  medical_attention: boolean;
  called_911: boolean;
  guardian_notified_at: string; // ISO timestamp
  guardian_notified_by: NoticeMethod;
  law_enforcement_notified: boolean;
  notifications: { who: string; at: string }[];
  witnesses: string[];
}>;

export type FieldKey = keyof ReportFields;

export type Report = {
  id: string;
  client_id: string;
  created_by: string;
  status: ReportStatus;
  fields: ReportFields;
  transcript: string | null;
  // The words from the recording behind each answer it filled, until someone edits that answer.
  evidence: Partial<Record<FieldKey, string>>;
  return_reason: string | null;
  suggested_level: Level | null;
  confirmed_level: Level | null;
  missing_fields: FieldKey[];
  warnings: Warning[];
  submitted_at: string | null;
  approved_at: string | null;
  approved_by: string | null;
  created_at: string;
  updated_at: string;
};

// POST /reports/:id/recording with `Prefer: respond-async` answers with this at once.
export type RecordingAccepted = { id: string; status: "processing" };

// From GET /reports/:id/recordings/:recordingId. `report` is set once done, unless the
// report was sent in the meantime and staff can no longer see it.
export type RecordingStatus = {
  id: string;
  status: "processing" | "done" | "failed";
  filled_from_recording: FieldKey[] | null;
  error: { code: string; message: string; stage: string | null } | null;
  report: Report | null;
};

// From GET /reports/:id/history. Each time staff sent the report. For a send that answered a
// send back, the note and which answers staff changed since it, before and after.
export type FieldChange = { field: FieldKey; before: unknown; after: unknown };
export type ReportSend = {
  number: number;
  sent_at: string;
  sent_by: string;
  sent_back: { at: string; by: string; reason: string } | null;
  changed: FieldChange[];
  transcript_changed: boolean;
};

// From GET /reports/:id/audit. One row of the audit log for the report, oldest first.
export type AuditEvent = { at: string; action: string; by: { id: string; name: string; role: Role } };

export type Me = {
  id: string;
  role: Role;
  display_name: string;
  residence_id: string;
  house_name: string;
  // Every house this person may sign in to, home house first.
  residences: HouseChoice[];
  location_required: boolean;
  voice_enabled: boolean;
  // Minutes either side of a shift that staff may still sign in.
  shift_grace_minutes: number;
  // False when the agency signs in with Microsoft: staff are added there, not in the app.
  password_sign_in: boolean;
};
// A house someone may sign in to. Most people have one; staff who cover others have more.
export type HouseChoice = { id: string; name: string };
// From POST /auth/login: a token for `residence_id`, and every house the person may pick.
export type Login = { token: string; residence_id: string; residences: HouseChoice[] };
export type House = { id: string; name: string; latitude: number | null; longitude: number | null; radius_m: number };
export type Client = { id: string; agency_client_id: string; initials: string };
export type DemoUser = { id: string; display_name: string; role: Role; email: string | null };
// What the review list polls each minute: counts and a time only, never which reports.
export type WaitingSummary = { waiting: number; suggested_a_plus: number; suggested_a: number; latest_submitted_at: string | null };
// The pilot numbers for the house over the last `days` days, counting each report once by its
// first send. The minutes and share are null when nothing was sent.
export type PilotNumbers = {
  days: number;
  since: string;
  until: string;
  sent: number;
  average_minutes_to_send: number | null;
  median_minutes_to_send: number | null;
  sent_back: number;
  sent_back_share: number | null;
};
export type SubmitReceipt = { id: string; status: "submitted"; submitted_at: string };
// Includes removed accounts, so older reports still show who sent them. Only active staff can be scheduled.
// `locked` means too many wrong passwords: no sign in until the lock runs out or a supervisor lifts it.
export type StaffMember = { id: string; display_name: string; email: string | null; active: boolean; locked: boolean };
// From adding an account or resetting its password. The temporary password is only ever in
// this one response. The server keeps just its hash.
export type NewStaffAccount = { staff: StaffMember; temporary_password: string };
// A shift is at one house and lets its person sign in there only.
export type Shift = {
  id: string;
  user_id: string;
  display_name: string;
  residence_id: string;
  house_name: string;
  starts_at: string;
  ends_at: string;
};
// Someone who can be put on a shift at the supervisor's house. `home_house` names the house a
// visiting staff member comes from, and is null for the house's own staff.
export type ShiftStaff = { id: string; display_name: string; home_house: string | null };
// Removing a shift that hasn't started deletes it. One under way is ended now and returned.
export type ShiftRemoval = { removed: true; shift: null } | { removed: false; shift: Shift };
