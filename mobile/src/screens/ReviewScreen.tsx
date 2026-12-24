import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View, type ScrollViewInstance } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ApiError } from "../api/client";
import type { AuditEvent, FieldKey, Level, NoticeMethod, Report, ReportFields, ReportSend } from "../api/types";
import { useSignedIn } from "../auth/session";
import type { SupervisorRoutes } from "../navigation";
import { INJURY_TEXT, QUESTIONS, guardianWarning, formatWhen, localDate } from "../report/questions";
import { typed } from "../houseTime";
import { WhenInput } from "../report/WhenInput";
import { Check, ClipboardCheck, FileDown, FileText, HeartPulse, MapPin, Phone, Undo2 } from "lucide-react-native";
import { color, space, type } from "../theme";
import { Button, Choice, Detail, Field, Input, Loading, Notice, Section } from "../ui";
import { CodePicker } from "../review/CodePicker";
import { findCode, levelMismatch } from "../review/dddCodes";
import { StaffChanges } from "../review/StaffChanges";
import { WhoOpened } from "../review/WhoOpened";

// From NJ DDD Circular #14 and the DDD quick reference guide (see api/src/reports/fields.ts).
const LEVEL_HELP: Record<Level, string> = {
  "A+": "Phone DDD right away. Written report the same working day.",
  A: "Phone DDD right away. Written report the same working day, or the next if after hours.",
  B: "Written report by the next working day.",
};

const yesNo = (v?: boolean) => (v === undefined ? undefined : v ? "Yes" : "No");
// Incident times are kept as typed, so they are shown as typed, never moved by a zone.
const when = (date?: string, time?: string) => (date && time ? formatWhen(typed(date, time)) : date ?? undefined);

type Outcome = { kind: "approved"; level: Level } | { kind: "returned" };

export function ReviewScreen({ navigation, route }: NativeStackScreenProps<SupervisorRoutes, "Review">) {
  const { api, handleAuthError, me } = useSignedIn();
  const [report, setReport] = useState<Report>();
  const [header, setHeader] = useState({ client: "", staff: "" });
  const [loadError, setLoadError] = useState<string>();
  const [sends, setSends] = useState<ReportSend[]>();
  const [historyError, setHistoryError] = useState<string>();
  const [opened, setOpened] = useState(false);
  const [events, setEvents] = useState<AuditEvent[]>();
  const [auditError, setAuditError] = useState<string>();
  const [trailAsked, setTrailAsked] = useState(0);

  const [code, setCode] = useState<string>();
  const [level, setLevel] = useState<Level>();
  const [guardianBy, setGuardianBy] = useState<NoticeMethod>();
  const [guardianDate, setGuardianDate] = useState<string>();
  const [guardianTime, setGuardianTime] = useState<string>();
  const [showTranscript, setShowTranscript] = useState(false);

  const [sendingBack, setSendingBack] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<"approve" | "return">();
  const [actionError, setActionError] = useState<string>();
  const [stillMissing, setStillMissing] = useState<FieldKey[]>([]);
  const [outcome, setOutcome] = useState<Outcome>();
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState<string>();
  const scroll = useRef<ScrollViewInstance>(null);

  useEffect(() => {
    Promise.all([api.report(route.params.id), api.clients(), api.staff()])
      .then(([r, clients, staff]) => {
        setReport(r);
        setOpened(true);
        // A code typed before the picker existed may not be a real one; it has to be picked again.
        setCode(findCode(r.fields.ddd_code)?.code);
        const c = clients.find((x) => x.id === r.client_id);
        setHeader({
          client: c ? `${c.initials}, ID ${c.agency_client_id}` : "",
          staff: staff.find((s) => s.id === r.created_by)?.display_name ?? "Staff",
        });
      })
      .catch((e) => {
        if (!handleAuthError(e)) setLoadError(e instanceof ApiError ? e.message : "Couldn't open this report.");
      });
  }, [api, route.params.id, handleAuthError]);

  // Loaded on its own so the report still opens if this fails; the card just says so.
  useEffect(() => {
    api
      .history(route.params.id)
      .then(setSends)
      .catch((e) => {
        if (!handleAuthError(e)) setHistoryError(e instanceof ApiError ? e.message : "Couldn't load what staff changed.");
      });
  }, [api, route.params.id, handleAuthError]);

  // Asked for only once the report has opened, so this visit's own look is already in the log
  // and the list ends with it. Asked again after a PDF download, which is logged too.
  useEffect(() => {
    if (!opened) return;
    api
      .audit(route.params.id)
      .then((e) => {
        setEvents(e);
        setAuditError(undefined);
      })
      .catch((e) => {
        if (!handleAuthError(e)) setAuditError(e instanceof ApiError ? e.message : "Couldn't load who opened this report.");
      });
  }, [api, route.params.id, handleAuthError, opened, trailAsked]);

  const save = async (fields: ReportFields): Promise<boolean> => {
    try {
      setReport(await api.save(route.params.id, fields));
      return true;
    } catch (e) {
      if (!handleAuthError(e)) setActionError(e instanceof ApiError ? e.message : "Couldn't save. Check your connection.");
      return false;
    }
  };

  // Saved as soon as it's picked. If the save fails the pick is undone, so the screen never
  // shows a code the server doesn't have.
  const pickCode = async (value: string) => {
    if (value === code) return;
    const before = code;
    setCode(value);
    setActionError(undefined);
    if (!(await save({ ddd_code: value }))) setCode(before);
  };

  // Recorded only once both how and when are known, since the API stores them together.
  const saveGuardian = async (by?: NoticeMethod, date?: string, time?: string) => {
    if (by && date && time) await save({ guardian_notified_by: by, guardian_notified_at: typed(date, time) });
  };

  const approve = async () => {
    setActionError(undefined);
    setStillMissing([]);
    if (!level) {
      setActionError("Pick the reporting level first.");
      return;
    }
    setBusy("approve");
    try {
      const r = await api.approve(route.params.id, level);
      setReport(r);
      setOutcome({ kind: "approved", level });
    } catch (e) {
      if (handleAuthError(e)) return;
      if (e instanceof ApiError && e.code === "missing_fields") {
        setStillMissing(e.missingFields as FieldKey[]);
        scroll.current?.scrollTo({ y: 0, animated: true });
      } else {
        setActionError(e instanceof ApiError ? e.message : "Not approved. Try again.");
      }
    } finally {
      setBusy(undefined);
    }
  };

  const sendBack = async () => {
    setActionError(undefined);
    if (!reason.trim()) {
      setActionError("Say what needs fixing, so staff know what to change.");
      return;
    }
    setBusy("return");
    try {
      setReport(await api.sendBack(route.params.id, reason.trim()));
      setOutcome({ kind: "returned" });
    } catch (e) {
      if (!handleAuthError(e)) setActionError(e instanceof ApiError ? e.message : "Not sent back. Try again.");
    } finally {
      setBusy(undefined);
    }
  };

  const downloadPdf = async () => {
    setPdfError(undefined);
    setPdfBusy(true);
    try {
      await api.pdf(route.params.id);
      setTrailAsked((n) => n + 1);
    } catch (e) {
      if (!handleAuthError(e)) setPdfError(e instanceof ApiError ? e.message : "Couldn't make the PDF.");
    } finally {
      setPdfBusy(false);
    }
  };
  const pdfButton = (
    <View style={{ gap: space.sm }}>
      <Button label="Download PDF" icon={FileDown} kind="secondary" onPress={downloadPdf} busy={pdfBusy} />
      {pdfError ? <Text style={[type.hint, { color: color.danger }]}>{pdfError}</Text> : null}
    </View>
  );

  if (loadError) {
    return (
      <View style={{ flex: 1, padding: space.lg, backgroundColor: color.canvas }}>
        <Notice tone="danger">{loadError}</Notice>
      </View>
    );
  }
  if (!report) return <Loading />;

  if (outcome) {
    return (
      <View style={{ flex: 1, padding: space.xl, justifyContent: "center", backgroundColor: color.canvas }}>
        <View style={{ width: "100%", maxWidth: 560, alignSelf: "center", gap: space.lg }}>
          <Text style={type.title} accessibilityRole="header">
            {outcome.kind === "approved" ? `Approved as level ${outcome.level}` : `Sent back to ${header.staff}`}
          </Text>
          <Text style={[type.body, { color: color.inkMuted }]}>
            {outcome.kind === "approved"
              ? "The report is locked and can't be changed. " + LEVEL_HELP[outcome.level]
              : "It shows at the top of their reports with your note. You'll see it here again when they resend it."}
          </Text>
          {outcome.kind === "approved" ? pdfButton : null}
          <Button label="Back to reports" kind={outcome.kind === "approved" ? "quiet" : "primary"} onPress={() => navigation.goBack()} />
        </View>
      </View>
    );
  }

  const f = report.fields;
  const ev = report.evidence ?? {};
  const reviewing = report.status === "submitted";
  const guardianRecorded = !!(f.guardian_notified_at && f.guardian_notified_by);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.canvas }} edges={["bottom", "left", "right"]}>
      <ScrollView ref={scroll} contentContainerStyle={{ padding: space.lg, paddingTop: space.xl }} keyboardShouldPersistTaps="handled">
        <View style={{ width: "100%", maxWidth: 560, alignSelf: "center" }}>
          <Text style={type.title} accessibilityRole="header">
            {f.incident_type ?? "Incident report"}
          </Text>
          <Text style={[type.hint, { marginTop: space.xs, marginBottom: space.xl }]}>
            {header.client}  ·  From {header.staff}
            {report.submitted_at ? `  ·  Sent ${formatWhen(report.submitted_at)}` : ""}
          </Text>

          {report.status === "approved" ? (
            <>
              <Notice tone="info" title={`Approved as level ${report.confirmed_level}`}>
                {report.approved_at ? `Locked ${formatWhen(report.approved_at)}. It can't be changed.` : "Locked. It can't be changed."}
              </Notice>
              <View style={{ marginBottom: space.xl }}>{pdfButton}</View>
            </>
          ) : null}
          {report.status === "returned" ? (
            <Notice tone="warning" title={`Sent back to ${header.staff}`}>
              {report.return_reason ?? ""}
            </Notice>
          ) : null}

          {stillMissing.length > 0 ? (
            <Notice tone="danger" title="Still needed before approving">
              <View style={{ gap: space.xs }}>
                {stillMissing.map((k) => (
                  <Text key={k} style={type.body}>
                    {QUESTIONS[k]}
                  </Text>
                ))}
              </View>
            </Notice>
          ) : null}

          <StaffChanges sends={sends} staff={header.staff} error={historyError} />

          {guardianWarning(report.warnings, "supervisor") ? <Notice tone="warning">{guardianWarning(report.warnings, "supervisor")!}</Notice> : null}

          <Section title="When and where" icon={MapPin}>
            <Detail label="When it happened" value={when(f.incident_date, f.incident_time)} />
            <Detail label="Where" value={f.location} quote={ev.location} last />
          </Section>

          <Section title="What happened" icon={FileText}>
            <Detail label="Staff's account" value={f.description} quote={ev.description} />
            <Detail label="Just before" value={f.antecedent} quote={ev.antecedent} />
            <Detail label="What staff did" value={f.actions_taken} quote={ev.actions_taken} />
            <Detail label="911 called" value={yesNo(f.called_911)} quote={ev.called_911} />
            <Detail label="Police contacted" value={yesNo(f.law_enforcement_notified)} quote={ev.law_enforcement_notified} last />
          </Section>

          <Section title="Injury" icon={HeartPulse}>
            <Detail label="Anyone hurt" value={yesNo(f.injury_occurred)} quote={ev.injury_occurred} />
            {f.injury_occurred ? (
              <>
                <Detail label="How serious" value={f.injury_level ? INJURY_TEXT[f.injury_level] : undefined} />
                <Detail label="Injury" value={f.injury_description} quote={ev.injury_description} />
              </>
            ) : null}
            <Detail label="Medical attention" value={yesNo(f.medical_attention)} quote={ev.medical_attention} last />
          </Section>

          {report.transcript ? (
            <View style={{ marginTop: -space.md, marginBottom: space.xl }}>
              <Pressable onPress={() => setShowTranscript((v) => !v)} accessibilityRole="button" style={{ paddingVertical: space.sm }}>
                <Text style={[type.label, { color: color.brand }]}>
                  {showTranscript ? "Hide what staff said" : "Show what staff said in their recording"}
                </Text>
              </Pressable>
              {showTranscript ? <Text style={[type.body, { color: color.inkMuted }]}>{report.transcript}</Text> : null}
            </View>
          ) : null}

          <Section title="Guardian" icon={Phone}>
            {guardianRecorded || !reviewing ? (
              <Detail
                label="Told"
                value={
                  guardianRecorded
                    ? `${f.guardian_notified_by === "phone" ? "By phone" : "In person"}, ${formatWhen(f.guardian_notified_at!)}`
                    : undefined
                }
                last
              />
            ) : (
              <>
                <Text style={[type.hint, { marginBottom: space.md }]}>
                  Staff didn't record this. Check with them, then fill it in. The report can't be approved without it.
                </Text>
                <Field label={QUESTIONS.guardian_notified_by}>
                  <Choice
                    options={[
                      { label: "Phone", value: "phone" as const },
                      { label: "In person", value: "in_person" as const },
                    ]}
                    value={guardianBy}
                    onChange={(v) => {
                      setGuardianBy(v);
                      void saveGuardian(v, guardianDate ?? f.incident_date ?? localDate(), guardianTime);
                    }}
                  />
                </Field>
                <WhenInput
                  dateLabel="What day?"
                  timeLabel="What time?"
                  date={guardianDate ?? f.incident_date}
                  time={guardianTime}
                  onChange={({ date, time }) => {
                    const d = date ?? guardianDate ?? f.incident_date ?? localDate();
                    const t = time ?? guardianTime;
                    if (date) setGuardianDate(date);
                    if (time) setGuardianTime(time);
                    void saveGuardian(guardianBy, d, t);
                  }}
                />
              </>
            )}
          </Section>

          {reviewing ? (
            <Section title="Your review" icon={ClipboardCheck}>
              <Field
                label={QUESTIONS.ddd_code}
                hint={
                  f.incident_type
                    ? `Staff picked "${f.incident_type}". These are the Circular #14 codes for it, with each code's level.`
                    : "Staff didn't pick a type. These are all the Circular #14 community codes, with each code's level."
                }
              >
                <CodePicker incidentType={f.incident_type} value={code} onPick={(c) => void pickCode(c)} />
              </Field>
              <Field
                label="Reporting level"
                hint={report.suggested_level === "B" ? "Suggested from the recording: B. You decide." : undefined}
              >
                {report.suggested_level === "A+" || report.suggested_level === "A" ? (
                  <Notice tone={report.suggested_level === "A+" ? "danger" : "warning"} title={`The recording suggests ${report.suggested_level}`}>
                    {`If you agree: ${LEVEL_HELP[report.suggested_level]} You decide the level.`}
                  </Notice>
                ) : null}
                <Choice
                  options={(["A+", "A", "B"] as const).map((l) => ({ label: l, value: l }))}
                  value={level}
                  onChange={(l) => {
                    setLevel(l);
                    setActionError(undefined);
                  }}
                />
                {level ? <Text style={[type.hint, { marginTop: space.sm }]}>{LEVEL_HELP[level]}</Text> : null}
                {levelMismatch(code, level) ? (
                  <View style={{ marginTop: space.md }}>
                    <Notice tone="warning">{levelMismatch(code, level)!}</Notice>
                  </View>
                ) : null}
              </Field>
            </Section>
          ) : (
            <Section title="Review" icon={ClipboardCheck}>
              <Detail label="DDD code" value={f.ddd_code ? [f.ddd_code, findCode(f.ddd_code)?.label].filter(Boolean).join(", ") : undefined} />
              <Detail label="Level" value={report.confirmed_level ?? undefined} last />
            </Section>
          )}

          <WhoOpened events={events} meId={me.id} error={auditError} />

          {reviewing && sendingBack ? (
            <Section title="Send back to staff" icon={Undo2}>
              <Field label="What needs fixing?" hint={`${header.staff} sees this at the top of the report.`}>
                <Input
                  multiline
                  value={reason}
                  onChangeText={setReason}
                  placeholder="For example, add what time the nurse checked the knee."
                  maxLength={2000}
                  autoFocus
                />
              </Field>
            </Section>
          ) : null}
        </View>
      </ScrollView>

      {reviewing ? (
        <View style={{ borderTopWidth: 1, borderTopColor: color.line, backgroundColor: color.surface, padding: space.lg, paddingTop: space.md }}>
          <View style={{ width: "100%", maxWidth: 560, alignSelf: "center", gap: space.sm }}>
            {actionError ? <Text style={[type.hint, { color: color.danger }]}>{actionError}</Text> : null}
            {sendingBack ? (
              <>
                <Button label={`Send back to ${header.staff}`} onPress={sendBack} busy={busy === "return"} />
                <Button label="Cancel" kind="quiet" onPress={() => { setSendingBack(false); setActionError(undefined); }} />
              </>
            ) : (
              <>
                <Button label="Approve" icon={Check} onPress={approve} busy={busy === "approve"} disabled={!!busy} />
                <Button label="Send back" icon={Undo2} kind="secondary" onPress={() => { setSendingBack(true); setActionError(undefined); }} disabled={!!busy} />
              </>
            )}
          </View>
        </View>
      ) : null}
    </SafeAreaView>
  );
}
