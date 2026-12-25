import express, { Router, type Request } from "express";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit } from "../audit.js";
import { requireRole, type AuthUser } from "../auth/middleware.js";
import type { FieldCipher } from "../crypto.js";
import { inTransaction, type Db } from "../db/pool.js";
import { HttpError, notFound } from "../errors.js";
import { HOUSE_TIME_ZONE } from "../houseTime.js";
import { errorName, log } from "../log.js";
import { VoiceError, type Voice } from "../voice/service.js";
import { fillBlanks, toFields } from "../voice/extract.js";
import { sendsFrom, type Version } from "./history.js";
import { renderReportPdf } from "./pdf.js";
import { pilotNumbers } from "./pilotNumbers.js";
import { summaryOf } from "./summary.js";
import { INCIDENT_LEVELS, ReportFields, complianceWarnings, missingForApproval, missingForSubmit } from "./fields.js";

type Evidence = Partial<Record<keyof ReportFields, string>>;

type Status = "draft" | "submitted" | "returned" | "approved";

type ReportRow = {
  id: string;
  agency_id: string;
  residence_id: string;
  client_id: string;
  created_by: string;
  status: Status;
  fields_enc: string;
  transcript_enc: string | null;
  evidence_enc: string | null;
  return_reason_enc: string | null;
  suggested_level: string | null;
  confirmed_level: string | null;
  submitted_at: Date | null;
  approved_at: Date | null;
  approved_by: string | null;
  created_at: Date;
  updated_at: Date;
};

// Staff see only their own reports while they can still work on them. Once submitted,
// a report leaves their view, so there is nothing to browse from home. Staff who work at
// more than one house see a report only while signed in to the house it is about, so it
// is finished where the location check says they are.
// Supervisors see everything past draft in their own residence.
function canView(user: AuthUser, r: ReportRow): boolean {
  if (user.role === "staff") {
    return r.created_by === user.id && r.residence_id === user.residenceId && (r.status === "draft" || r.status === "returned");
  }
  return r.residence_id === user.residenceId && r.status !== "draft";
}

function canEdit(user: AuthUser, r: ReportRow): boolean {
  if (user.role === "staff") {
    return r.created_by === user.id && r.residence_id === user.residenceId && (r.status === "draft" || r.status === "returned");
  }
  return r.residence_id === user.residenceId && r.status === "submitted";
}

const CreateBody = z.object({
  client_id: z.uuid(),
  fields: ReportFields.default({}),
  transcript: z.string().max(50_000).optional(),
}).strict();

// A field set to null in a PATCH is cleared, so staff can erase an answer they typed by mistake.
const FieldKeys = Object.keys(ReportFields.shape) as (keyof ReportFields)[];
const PatchBody = z.object({
  fields: z
    .record(z.string(), z.unknown())
    .transform((raw, ctx) => {
      const clear = Object.keys(raw).filter((k) => raw[k] === null);
      const unknown = clear.filter((k) => !FieldKeys.includes(k as keyof ReportFields));
      if (unknown.length) ctx.addIssue({ code: "custom", message: `unknown fields: ${unknown.join(", ")}` });
      const set = ReportFields.safeParse(Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== null)));
      if (!set.success) for (const i of set.error.issues) ctx.addIssue({ ...i, code: "custom", message: i.message });
      return { set: set.success ? set.data : {}, clear: clear as (keyof ReportFields)[] };
    })
    .optional(),
  transcript: z.string().max(50_000).optional(),
  suggested_level: z.enum(INCIDENT_LEVELS).optional(),
}).strict();

const ReturnBody = z.object({ reason: z.string().trim().min(1).max(2000) }).strict();
const ApproveBody = z.object({ confirmed_level: z.enum(INCIDENT_LEVELS) }).strict();
const ListQuery = z.object({ status: z.enum(["draft", "submitted", "returned", "approved"]).optional() });
// The pilot is reviewed on the last 30 days; up to a quarter back for a longer look.
const PilotQuery = z.object({ days: z.coerce.number().int().min(1).max(90).default(30) });

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new HttpError(400, "invalid_request", "Request did not pass validation",
      result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
  }
  return result.data;
}

// Formats the phone apps and browsers record in, all accepted by Azure fast transcription.
const AUDIO_TYPES = ["audio/wav", "audio/x-wav", "audio/aac", "audio/mp4", "audio/m4a", "audio/x-m4a", "audio/mpeg", "audio/webm", "audio/ogg", "audio/amr", "video/webm"];

// What staff are told when a recording can't be used. Background recordings keep only
// the code, and the message comes from here when the app asks.
const RECORDING_ERRORS = {
  no_speech: "We couldn't hear anything in that recording. Try again a little closer to the phone.",
  voice_failed: "We couldn't process that recording. It's still on your phone, so try again.",
  not_editable: "This report was sent before the recording was done, so nothing was added from it.",
  timed_out: "That recording took too long to process. It's still on your phone, so try again.",
  internal: "Something went wrong with that recording. It's still on your phone, so try again.",
} as const;
const isRecordingError = (code: string): code is keyof typeof RECORDING_ERRORS => code in RECORDING_ERRORS;

// Azure speech can take 90 seconds and its writer 60 (see voice/azure.ts). Anything still processing
// well after that is not coming back.
const RECORDING_STALE_SECONDS = 5 * 60;

type RecordingRow = {
  id: string;
  report_id: string;
  created_by: string;
  status: "processing" | "done" | "failed";
  filled: string[] | null;
  error_code: string | null;
  error_stage: string | null;
};

export type VoiceOptions = { service: Voice | null; maxMb: number; now?: () => Date };

export function reportsRouter(db: Db, cipher: FieldCipher, voice: VoiceOptions = { service: null, maxMb: 25 }): Router {
  const router = Router();

  const present = (r: ReportRow) => {
    const fields = cipher.decryptJson<ReportFields>(r.fields_enc);
    return {
    id: r.id,
    client_id: r.client_id,
    created_by: r.created_by,
    status: r.status,
    fields,
    transcript: r.transcript_enc ? cipher.decrypt(r.transcript_enc) : null,
    // The words from the recording behind each answer it filled, until someone edits that answer.
    evidence: r.evidence_enc ? cipher.decryptJson<Evidence>(r.evidence_enc) : {},
    return_reason: r.return_reason_enc ? cipher.decrypt(r.return_reason_enc) : null,
    suggested_level: r.suggested_level,
    confirmed_level: r.confirmed_level,
    missing_fields: r.status === "submitted" ? missingForApproval(fields) : missingForSubmit(fields),
    warnings: r.status === "approved" && !fields.guardian_notified_at ? [] : complianceWarnings(fields),
    submitted_at: r.submitted_at,
    approved_at: r.approved_at,
    approved_by: r.approved_by,
    created_at: r.created_at,
    updated_at: r.updated_at,
    };
  };

  const inTx = <T>(fn: (tx: PoolClient) => Promise<T>) => inTransaction(db, fn);

  // Locks the row for the rest of the transaction. Returns 404 for anything the caller
  // may not see, so the API never confirms that someone else's report exists.
  async function lockVisible(tx: PoolClient, user: AuthUser, id: string): Promise<ReportRow> {
    if (!z.uuid().safeParse(id).success) throw notFound();
    const { rows } = await tx.query<ReportRow>("SELECT * FROM reports WHERE id = $1 AND agency_id = $2 FOR UPDATE", [
      id,
      user.agencyId,
    ]);
    const row = rows[0];
    if (!row || !canView(user, row)) throw notFound();
    return row;
  }

  const who = (req: Request) => ({ userId: req.user!.id, ip: req.ip });

  // Keeps a copy of the report as it stands, so a later send can be compared with it.
  // The encrypted columns are copied as they are, so nothing is decrypted to do it.
  async function keepVersion(tx: PoolClient, row: ReportRow, kind: Version["kind"], by: string, reasonEnc: string | null = null) {
    await tx.query(
      `INSERT INTO report_versions (report_id, kind, by_user, fields_enc, transcript_enc, reason_enc)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [row.id, kind, by, row.fields_enc, row.transcript_enc, reasonEnc],
    );
  }

  router.post("/", requireRole("staff"), async (req, res) => {
    const user = req.user!;
    const body = parse(CreateBody, req.body);

    const client = await db.query("SELECT 1 FROM clients WHERE id = $1 AND residence_id = $2", [
      body.client_id,
      user.residenceId,
    ]);
    if (client.rowCount === 0) throw new HttpError(400, "unknown_client", "Client is not in your residence");

    const row = await inTx(async (tx) => {
      const s = summaryOf(body.fields);
      const { rows } = await tx.query<ReportRow>(
        `INSERT INTO reports (agency_id, residence_id, client_id, created_by, fields_enc, transcript_enc,
                              incident_type, incident_date, ddd_code, summary_filled)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true) RETURNING *`,
        [
          user.agencyId,
          user.residenceId,
          body.client_id,
          user.id,
          cipher.encryptJson(body.fields),
          body.transcript ? cipher.encrypt(body.transcript) : null,
          s.incident_type,
          s.incident_date,
          s.ddd_code,
        ],
      );
      await audit(tx, { ...who(req), action: "report.create", reportId: rows[0]!.id });
      return rows[0]!;
    });
    res.status(201).json(present(row));
  });

  router.get("/", async (req, res) => {
    const user = req.user!;
    const { status } = parse(ListQuery, req.query);

    const { rows } =
      user.role === "staff"
        ? await db.query<ReportRow>(
            `SELECT * FROM reports WHERE created_by = $1 AND residence_id = $3 AND status IN ('draft', 'returned')
               AND ($2::report_status IS NULL OR status = $2) ORDER BY updated_at DESC`,
            [user.id, status ?? null, user.residenceId],
          )
        : await db.query<ReportRow>(
            `SELECT * FROM reports WHERE residence_id = $1 AND status <> 'draft'
               AND ($2::report_status IS NULL OR status = $2) ORDER BY updated_at DESC LIMIT 200`,
            [user.residenceId, status ?? null],
          );
    res.json({ reports: rows.map(present) });
  });

  // What the supervisor's review list polls every minute. Status, level and times are plain
  // columns, so this answers without decrypting anything and carries no client details.
  // Not in the audit log: it says how many reports are waiting, never which.
  router.get("/waiting", requireRole("supervisor"), async (req, res) => {
    const { rows } = await db.query<{ waiting: number; suggested_a_plus: number; suggested_a: number; latest_submitted_at: Date | null }>(
      `SELECT count(*)::int AS waiting,
              (count(*) FILTER (WHERE suggested_level = 'A+'))::int AS suggested_a_plus,
              (count(*) FILTER (WHERE suggested_level = 'A'))::int AS suggested_a,
              max(submitted_at) AS latest_submitted_at
         FROM reports WHERE residence_id = $1 AND status = 'submitted'`,
      [req.user!.residenceId],
    );
    res.json(rows[0]);
  });

  // The pilot numbers for the supervisor's house: time from start to send, and how often
  // reports are sent back. Counts and times only, so like /waiting it isn't in the audit log.
  router.get("/pilot-numbers", requireRole("supervisor"), async (req, res) => {
    const { days } = parse(PilotQuery, req.query);
    res.json(await pilotNumbers(db, req.user!.residenceId, days, voice.now?.() ?? new Date()));
  });

  router.get("/:id", async (req, res) => {
    const row = await inTx(async (tx) => {
      const r = await lockVisible(tx, req.user!, req.params.id as string);
      await audit(tx, { ...who(req), action: "report.view", reportId: r.id });
      return r;
    });
    res.json(present(row));
  });

  // Every time staff sent the report, and for each send after a send back, which answers
  // they changed and the note they were answering. Supervisors only: staff already see
  // their own returned report, and nothing once it is sent.
  router.get("/:id/history", requireRole("supervisor"), async (req, res) => {
    const versions = await inTx(async (tx) => {
      const r = await lockVisible(tx, req.user!, req.params.id as string);
      const { rows } = await tx.query<{
        kind: Version["kind"]; by_user: string; at: Date; fields_enc: string; transcript_enc: string | null; reason_enc: string | null;
      }>("SELECT kind, by_user, at, fields_enc, transcript_enc, reason_enc FROM report_versions WHERE report_id = $1 ORDER BY id", [r.id]);
      await audit(tx, { ...who(req), action: "report.history", reportId: r.id });
      return rows;
    });
    const sends = sendsFrom(
      versions.map((v) => ({
        kind: v.kind,
        by: v.by_user,
        at: v.at,
        fields: cipher.decryptJson<ReportFields>(v.fields_enc),
        transcript: v.transcript_enc ? cipher.decrypt(v.transcript_enc) : null,
        reason: v.reason_enc ? cipher.decrypt(v.reason_enc) : null,
      })),
    );
    res.json({ sends });
  });

  // Who opened, edited, sent, sent back, approved or exported the report, and when, for the
  // supervisor answering "who touched this?". Supervisors of the report's house only, like
  // history. Looking is itself logged first, so the answer includes this look. The address
  // each action came from stays in the log for an investigation and isn't sent here.
  router.get("/:id/audit", requireRole("supervisor"), async (req, res) => {
    const rows = await inTx(async (tx) => {
      const r = await lockVisible(tx, req.user!, req.params.id as string);
      await audit(tx, { ...who(req), action: "report.audit", reportId: r.id });
      const { rows } = await tx.query<{ at: Date; action: string; user_id: string; display_name: string; role: string }>(
        `SELECT a.at, a.action, a.user_id, u.display_name, u.role
           FROM audit_log a JOIN users u ON u.id = a.user_id
          WHERE a.report_id = $1 ORDER BY a.id`,
        [r.id],
      );
      return rows;
    });
    res.json({
      events: rows.map((e) => ({
        at: e.at,
        action: e.action,
        by: { id: e.user_id, name: e.display_name, role: e.role },
      })),
    });
  });

  router.patch("/:id", async (req, res) => {
    const user = req.user!;
    const body = parse(PatchBody, req.body);
    if (user.role === "supervisor" && body.transcript !== undefined) {
      throw new HttpError(400, "invalid_request", "Supervisors edit fields, not the original transcript");
    }

    const row = await inTx(async (tx) => {
      const current = await lockVisible(tx, user, req.params.id as string);
      if (!canEdit(user, current)) throw new HttpError(409, "not_editable", `Report is ${current.status}`);

      const before = cipher.decryptJson<ReportFields>(current.fields_enc);
      const merged: ReportFields = { ...before, ...(body.fields?.set ?? {}) };
      for (const k of body.fields?.clear ?? []) delete merged[k];
      // A quote only vouches for the answer it was checked against. Once a person changes it, drop it.
      const evidence: Evidence = current.evidence_enc ? cipher.decryptJson<Evidence>(current.evidence_enc) : {};
      for (const k of Object.keys(evidence) as (keyof ReportFields)[]) {
        if (JSON.stringify(before[k]) !== JSON.stringify(merged[k])) delete evidence[k];
      }
      const s = summaryOf(merged);
      const { rows } = await tx.query<ReportRow>(
        `UPDATE reports SET fields_enc = $2, evidence_enc = $5,
            transcript_enc = COALESCE($3, transcript_enc),
            suggested_level = COALESCE($4, suggested_level),
            incident_type = $6, incident_date = $7, ddd_code = $8, summary_filled = true,
            updated_at = now()
          WHERE id = $1 RETURNING *`,
        [
          current.id,
          cipher.encryptJson(merged),
          body.transcript !== undefined ? cipher.encrypt(body.transcript) : null,
          body.suggested_level ?? null,
          cipher.encryptJson(evidence),
          s.incident_type,
          s.incident_date,
          s.ddd_code,
        ],
      );
      await audit(tx, { ...who(req), action: "report.edit", reportId: current.id });
      return rows[0]!;
    });
    res.json(present(row));
  });

  // Turns a recording into answers and fills the questions still blank. Throws an
  // HttpError and leaves the report exactly as it was if anything fails.
  async function applyRecording(
    user: AuthUser, by: { userId: string; ip?: string }, reportId: string, audio: Buffer, contentType: string,
    requestId: string | undefined,
  ): Promise<{ row: ReportRow; filled: (keyof ReportFields)[] }> {
    const { transcriber, writer } = voice.service!;
    const now = voice.now?.() ?? new Date();

    // Each half fails on its own terms: the stage comes from which call failed, not from
    // the error, so a provider can't report its failure as the other half's.
    const step = async <T>(stage: "transcribe" | "extract", provider: string, call: () => Promise<T>): Promise<T> => {
      try {
        return await call();
      } catch (err) {
        if (!(err instanceof VoiceError)) throw err;
        // The message is one of the fixed ones a provider writes: a status or an error's
        // name, never what the service sent back, which could quote the recording.
        log("error", "voice_failed", { request_id: requestId, report_id: reportId, stage, provider, reason: err.message });
        throw new HttpError(502, "voice_failed", RECORDING_ERRORS.voice_failed, { stage });
      }
    };

    const transcript = await step("transcribe", transcriber.name, () => transcriber.transcribe(audio, contentType));
    if (!transcript) throw new HttpError(422, "no_speech", RECORDING_ERRORS.no_speech);
    const raw = await step("extract", writer.name, () => writer.extract(transcript, now));
    const found = toFields(raw, now, transcript);
    // Which questions, never the values or quotes that were dropped.
    if (found.rejected.length) {
      log("warn", "voice_dropped_invalid", { request_id: requestId, report_id: reportId, questions: found.rejected.join(",") });
    }
    if (found.unsupported.length) {
      log("warn", "voice_dropped_unquoted", { request_id: requestId, report_id: reportId, questions: found.unsupported.join(",") });
    }

    return inTx(async (tx) => {
      const current = await lockVisible(tx, user, reportId);
      if (!canEdit(user, current)) throw new HttpError(409, "not_editable", `Report is ${current.status}`);
      const { merged, filled } = fillBlanks(cipher.decryptJson<ReportFields>(current.fields_enc), found.fields);
      const previous = current.transcript_enc ? cipher.decrypt(current.transcript_enc) : "";
      const evidence: Evidence = current.evidence_enc ? cipher.decryptJson<Evidence>(current.evidence_enc) : {};
      for (const key of filled) if (found.evidence[key]) evidence[key] = found.evidence[key];
      const s = summaryOf(merged);
      const { rows } = await tx.query<ReportRow>(
        `UPDATE reports SET fields_enc = $2, transcript_enc = $3, evidence_enc = $5,
            suggested_level = COALESCE($4, suggested_level),
            incident_type = $6, incident_date = $7, ddd_code = $8, summary_filled = true,
            updated_at = now()
          WHERE id = $1 RETURNING *`,
        [
          current.id,
          cipher.encryptJson(merged),
          cipher.encrypt(previous ? `${previous}\n\n${transcript}` : transcript),
          found.suggestedLevel,
          cipher.encryptJson(evidence),
          s.incident_type,
          s.incident_date,
          s.ddd_code,
        ],
      );
      await audit(tx, { ...by, action: "report.record", reportId: current.id });
      return { row: rows[0]!, filled };
    });
  }

  // Staff record what happened; the answers it finds fill only the questions still blank.
  // The audio is held in memory until it has been processed and then dropped. If anything
  // fails, the report is left exactly as it was and the app keeps the recording so staff
  // can retry.
  //
  // Speech and extraction can take a minute on a long recording, longer than a weak phone
  // connection stays open. A client that sends `Prefer: respond-async` gets 202 at once
  // with a recording id, and asks GET /:id/recordings/:recordingId for the result. Without
  // the header the request waits and answers with the report, as before.
  router.post(
    "/:id/recording",
    requireRole("staff"),
    express.raw({ type: AUDIO_TYPES, limit: `${voice.maxMb}mb` }),
    async (req, res) => {
      const user = req.user!;
      if (!voice.service) {
        throw new HttpError(503, "voice_unavailable", "Voice reporting is not set up for your agency yet. Type your answers instead.");
      }
      const audio = req.body;
      if (!Buffer.isBuffer(audio) || audio.length === 0) {
        throw new HttpError(415, "bad_audio", "Send the recording as audio, for example audio/wav or audio/webm");
      }
      const reportId = req.params.id as string;
      const contentType = req.get("content-type") ?? "application/octet-stream";

      // Check access before spending time on speech, without holding a lock while we wait.
      await inTx(async (tx) => {
        const current = await lockVisible(tx, user, reportId);
        if (!canEdit(user, current)) throw new HttpError(409, "not_editable", `Report is ${current.status}`);
      });

      if (!/\brespond-async\b/i.test(req.get("prefer") ?? "")) {
        const { row, filled } = await applyRecording(user, who(req), reportId, audio, contentType, req.requestId);
        res.json({ ...present(row), filled_from_recording: filled });
        return;
      }

      const { rows } = await db.query<{ id: string }>(
        "INSERT INTO recordings (report_id, created_by) VALUES ($1, $2) RETURNING id",
        [reportId, user.id],
      );
      const recordingId = rows[0]!.id;
      res.status(202).set("Preference-Applied", "respond-async")
        .location(`${req.baseUrl}/${reportId}/recordings/${recordingId}`)
        .json({ id: recordingId, status: "processing" });

      // Nothing waits on this, so every failure is caught and kept as a code for the app.
      // Only the code and stage are kept, never anything from the recording.
      void applyRecording(user, who(req), reportId, audio, contentType, req.requestId)
        .then(({ filled }) => db.query(
          "UPDATE recordings SET status = 'done', filled = $2, finished_at = now() WHERE id = $1 AND status = 'processing'",
          [recordingId, filled],
        ))
        .catch((err: unknown) => {
          // Reports are never deleted, so a report staff can no longer see was sent meanwhile.
          const code = !(err instanceof HttpError) ? "internal"
            : err.code === "not_found" ? "not_editable"
            : isRecordingError(err.code) ? err.code : "internal";
          if (code === "internal") {
            log("error", "recording_failed", {
              request_id: req.requestId, report_id: reportId, recording_id: recordingId, error: errorName(err),
            });
          }
          const stage = err instanceof HttpError ? (err.details as { stage?: string } | undefined)?.stage ?? null : null;
          return db.query(
            "UPDATE recordings SET status = 'failed', error_code = $2, error_stage = $3, finished_at = now() WHERE id = $1 AND status = 'processing'",
            [recordingId, code, stage],
          );
        })
        .catch((err: unknown) => log("error", "recording_outcome_not_saved", {
          request_id: req.requestId, report_id: reportId, recording_id: recordingId, error: errorName(err),
        }));
    },
  );

  // Where the app checks on a recording sent with `Prefer: respond-async`. Only the person
  // who sent it can see it. Once it is done the answer carries the updated report, so the
  // app doesn't need a second request.
  router.get("/:id/recordings/:recordingId", requireRole("staff"), async (req, res) => {
    const user = req.user!;
    const reportId = req.params.id as string;
    const recordingId = req.params.recordingId as string;
    if (!z.uuid().safeParse(reportId).success || !z.uuid().safeParse(recordingId).success) throw notFound();

    // A recording still processing after the longest speech and extraction calls could
    // take was lost, most likely to a restart. Say so instead of leaving the app waiting.
    await db.query(
      `UPDATE recordings SET status = 'failed', error_code = 'timed_out', finished_at = now()
        WHERE id = $1 AND status = 'processing' AND created_at < now() - make_interval(secs => $2)`,
      [recordingId, RECORDING_STALE_SECONDS],
    );
    const rec = (await db.query<RecordingRow>("SELECT * FROM recordings WHERE id = $1", [recordingId])).rows[0];
    if (!rec || rec.report_id !== reportId || rec.created_by !== user.id) throw notFound();

    let report: ReturnType<typeof present> | null = null;
    if (rec.status === "done") {
      // The report may have been sent since, and then staff no longer see it.
      report = await inTx(async (tx) => {
        try {
          const r = await lockVisible(tx, user, reportId);
          await audit(tx, { ...who(req), action: "report.view", reportId: r.id });
          return present(r);
        } catch (err) {
          if (err instanceof HttpError && err.status === 404) return null;
          throw err;
        }
      });
    }
    res.json({
      id: rec.id,
      status: rec.status,
      filled_from_recording: rec.filled,
      error: rec.error_code
        ? { code: rec.error_code, message: RECORDING_ERRORS[isRecordingError(rec.error_code) ? rec.error_code : "internal"], stage: rec.error_stage }
        : null,
      report,
    });
  });

  router.post("/:id/submit", requireRole("staff"), async (req, res) => {
    const row = await inTx(async (tx) => {
      const current = await lockVisible(tx, req.user!, req.params.id as string);
      const missing = missingForSubmit(cipher.decryptJson<ReportFields>(current.fields_enc));
      if (missing.length > 0) {
        throw new HttpError(422, "missing_fields", "Report is missing required fields", { missing });
      }
      const { rows } = await tx.query<ReportRow>(
        `UPDATE reports SET status = 'submitted', submitted_at = now(), return_reason_enc = NULL, updated_at = now()
          WHERE id = $1 RETURNING *`,
        [current.id],
      );
      await keepVersion(tx, rows[0]!, "sent", req.user!.id);
      await audit(tx, { ...who(req), action: "report.submit", reportId: current.id });
      return rows[0]!;
    });
    // Staff lose sight of the report once it is submitted, so return a receipt only.
    res.json({ id: row.id, status: row.status, submitted_at: row.submitted_at });
  });

  router.post("/:id/return", requireRole("supervisor"), async (req, res) => {
    const { reason } = parse(ReturnBody, req.body);
    const row = await inTx(async (tx) => {
      const current = await lockVisible(tx, req.user!, req.params.id as string);
      if (current.status !== "submitted") throw new HttpError(409, "bad_status", `Report is ${current.status}`);
      const reasonEnc = cipher.encrypt(reason);
      const { rows } = await tx.query<ReportRow>(
        `UPDATE reports SET status = 'returned', return_reason_enc = $2, updated_at = now() WHERE id = $1 RETURNING *`,
        [current.id, reasonEnc],
      );
      await keepVersion(tx, rows[0]!, "returned", req.user!.id, reasonEnc);
      await audit(tx, { ...who(req), action: "report.return", reportId: current.id });
      return rows[0]!;
    });
    res.json(present(row));
  });

  router.post("/:id/approve", requireRole("supervisor"), async (req, res) => {
    const { confirmed_level } = parse(ApproveBody, req.body);
    const row = await inTx(async (tx) => {
      const current = await lockVisible(tx, req.user!, req.params.id as string);
      if (current.status !== "submitted") throw new HttpError(409, "bad_status", `Report is ${current.status}`);
      const missing = missingForApproval(cipher.decryptJson<ReportFields>(current.fields_enc));
      if (missing.length > 0) {
        throw new HttpError(422, "missing_fields", "Report is missing required fields", { missing });
      }
      const { rows } = await tx.query<ReportRow>(
        `UPDATE reports SET status = 'approved', confirmed_level = $2, approved_by = $3, approved_at = now(), updated_at = now()
          WHERE id = $1 RETURNING *`,
        [current.id, confirmed_level, req.user!.id],
      );
      await audit(tx, { ...who(req), action: "report.approve", reportId: current.id });
      return rows[0]!;
    });
    res.json(present(row));
  });

  // The approved report as a PDF, for the agency's records and the state. Only approved
  // reports, so what is exported is exactly what was signed off and can no longer change.
  router.get("/:id/pdf", requireRole("supervisor"), async (req, res) => {
    const user = req.user!;
    const { row, names } = await inTx(async (tx) => {
      const r = await lockVisible(tx, user, req.params.id as string);
      if (r.status !== "approved") throw new HttpError(409, "not_approved", "Only approved reports can be exported");
      const { rows } = await tx.query<{
        agency: string; residence: string; initials: string; agency_client_id: string; staff: string; supervisor: string;
      }>(
        `SELECT a.name AS agency, h.name AS residence, c.initials, c.agency_client_id,
                s.display_name AS staff, v.display_name AS supervisor
           FROM reports r
           JOIN agencies a ON a.id = r.agency_id
           JOIN residences h ON h.id = r.residence_id
           JOIN clients c ON c.id = r.client_id
           JOIN users s ON s.id = r.created_by
           JOIN users v ON v.id = r.approved_by
          WHERE r.id = $1`,
        [r.id],
      );
      await audit(tx, { ...who(req), action: "report.export", reportId: r.id });
      return { row: r, names: rows[0]! };
    });

    const pdf = await renderReportPdf({
      reportId: row.id,
      agency: names.agency,
      residence: names.residence,
      client: { initials: names.initials, agencyClientId: names.agency_client_id },
      staffName: names.staff,
      supervisorName: names.supervisor,
      level: row.confirmed_level ?? "",
      fields: cipher.decryptJson<ReportFields>(row.fields_enc),
      submittedAt: row.submitted_at,
      approvedAt: row.approved_at!,
    });
    // Named by agency client ID and date only, never initials, since file names end up in places reports don't.
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: HOUSE_TIME_ZONE }).format(row.approved_at!);
    const safeId = names.agency_client_id.replace(/[^A-Za-z0-9_-]/g, "");
    res.set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="incident-${safeId}-${day}.pdf"`,
      "Cache-Control": "no-store",
    });
    res.send(pdf);
  });

  return router;
}
