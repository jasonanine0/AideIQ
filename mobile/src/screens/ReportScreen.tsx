import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View, type ScrollViewInstance } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ApiError } from "../api/client";
import type { FieldKey, Report, ReportFields } from "../api/types";
import { useSignedIn } from "../auth/session";
import { deviceStoreLasts } from "../auth/storage";
import type { Routes } from "../navigation";
import { INCIDENT_TYPES, QUESTIONS, guardianWarning, localDate, stillNeeded } from "../report/questions";
import { HOUSE_TIME_ZONE, typed, wallOf } from "../houseTime";
import { RecordPanel } from "../report/RecordPanel";
import { withUnsaved, type RecordingResult } from "../report/processing";
import { WhenInput } from "../report/WhenInput";
import { Send, Clock, FileText, HandHelping, HeartPulse, Phone } from "lucide-react-native";
import { diff } from "../report/diff";
import { hopeless, overlay, unsentStore } from "../report/unsent";
import { useEvery } from "../review/useEvery";
import { color, space, type } from "../theme";
import { Button, Choice, Field, Input, Loading, Notice, Section } from "../ui";

const AUTOSAVE_MS = 1200;
// How often to try again while answers are waiting on the device for a connection.
const RETRY_MS = 20_000;
const YES_NO = [
  { label: "Yes", value: true },
  { label: "No", value: false },
];

type SaveState =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved"; at: Date }
  // Kept on the device and tried again every RETRY_MS.
  | { kind: "waiting"; message: string }
  // The server refused an answer. Trying again would get the same answer.
  | { kind: "failed"; message: string };

const WAITING = deviceStoreLasts
  ? "Saved on this phone. It will send when you're back online."
  : "Not saved yet. You're offline or the server is down. Keep this tab open and it will try again.";

const editable = (r: Report) => r.status === "draft" || r.status === "returned";

export function ReportScreen({ navigation, route }: NativeStackScreenProps<Routes, "Report">) {
  const { api, me, handleAuthError } = useSignedIn();
  const [report, setReport] = useState<Report>();
  const [fields, setFields] = useState<ReportFields>({});
  const [clientLabel, setClientLabel] = useState("");
  const [loadError, setLoadError] = useState<string>();
  const [save, setSave] = useState<SaveState>({ kind: "idle" });
  const [sending, setSending] = useState(false);
  const [triedToSend, setTriedToSend] = useState(false);
  const [sendError, setSendError] = useState<string>();
  const [guardianTold, setGuardianTold] = useState<boolean>();
  // The guardian call date is held here until a time is entered, since the API stores one timestamp.
  const [guardianDate, setGuardianDate] = useState<string>();
  // Answers the recording filled in. The marker goes away once staff change the answer.
  const [recorded, setRecorded] = useState<Set<FieldKey>>(new Set());
  const [showTranscript, setShowTranscript] = useState(false);

  const serverFields = useRef<ReportFields>({});
  const latest = useRef<ReportFields>({});
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const scroll = useRef<ScrollViewInstance>(null);
  const unsent = useMemo(() => unsentStore(me.id), [me.id]);
  latest.current = fields;

  const flush = useCallback(async (): Promise<boolean> => {
    clearTimeout(timer.current);
    const changes = diff(serverFields.current, latest.current);
    if (Object.keys(changes).length === 0) {
      setSave((s) => (s.kind === "waiting" ? { kind: "saved", at: new Date() } : s));
      return true;
    }
    setSave({ kind: "saving" });
    // Keep the answers on the device before trying, so a dropped signal, a sign out or the app
    // being closed mid save can't lose them. A full keychain shouldn't stop the save itself.
    await unsent.keep(route.params.id, changes).catch(() => undefined);
    try {
      const r = await api.save(route.params.id, changes as ReportFields);
      serverFields.current = r.fields;
      setReport(r);
      // Anything typed while the save was on its way is still unsent.
      await unsent.keep(route.params.id, diff(r.fields, latest.current)).catch(() => undefined);
      setSave({ kind: "saved", at: new Date() });
      return true;
    } catch (e) {
      if (hopeless(e)) await unsent.forget(route.params.id).catch(() => undefined);
      if (handleAuthError(e)) return false;
      if (e instanceof ApiError && e.status === 400) setSave({ kind: "failed", message: "Some answers weren't accepted." });
      else if (e instanceof ApiError && e.code !== "network" && e.status < 500) setSave({ kind: "failed", message: e.message });
      else setSave({ kind: "waiting", message: WAITING });
      return false;
    }
  }, [api, route.params.id, handleAuthError, unsent]);

  useEffect(() => {
    Promise.all([api.report(route.params.id), api.clients()])
      .then(async ([r, clients]) => {
        // Answers left on the device by an earlier save that didn't reach the server go back on top,
        // and are sent straight away. A report that can't be edited any more has no use for them.
        const kept = editable(r) ? await unsent.read(r.id).catch(() => null) : null;
        if (!editable(r)) await unsent.forget(r.id).catch(() => undefined);
        const shown = kept ? overlay(r.fields, kept) : r.fields;
        setReport(r);
        setFields(shown);
        serverFields.current = r.fields;
        latest.current = shown;
        setGuardianTold(shown.guardian_notified_at ? true : undefined);
        const c = clients.find((x) => x.id === r.client_id);
        setClientLabel(c ? `${c.initials}, ID ${c.agency_client_id}` : "");
        if (kept) void flush();
      })
      .catch((e) => {
        if (!handleAuthError(e)) setLoadError(e instanceof ApiError ? e.message : "Couldn't open this report.");
      });
  }, [api, route.params.id, handleAuthError, unsent, flush]);

  useEvery(() => void flush(), RETRY_MS, save.kind === "waiting");

  // Save shortly after the last change, and again when leaving the screen.
  const update = (patch: ReportFields) => {
    setFields((f) => ({ ...f, ...patch }));
    setRecorded((r) => {
      const keys = Object.keys(patch) as FieldKey[];
      if (!keys.some((k) => r.has(k))) return r;
      const next = new Set(r);
      keys.forEach((k) => next.delete(k));
      return next;
    });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), AUTOSAVE_MS);
  };
  useEffect(() => navigation.addListener("beforeRemove", () => void flush()), [navigation, flush]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const applyRecording = (r: RecordingResult) => {
    const { fields: shown, unsaved, filled } = withUnsaved(r, serverFields.current, latest.current);
    serverFields.current = r.fields;
    latest.current = shown;
    setReport(r);
    setFields(shown);
    setRecorded((prev) => new Set([...prev, ...filled]));
    if (shown.guardian_notified_at) setGuardianTold(true);
    clearTimeout(timer.current);
    if (unsaved) timer.current = setTimeout(() => void flush(), AUTOSAVE_MS);
  };

  const send = async () => {
    setTriedToSend(true);
    setSendError(undefined);
    if (stillNeeded(fields).length > 0) {
      scroll.current?.scrollTo({ y: 0, animated: true });
      return;
    }
    setSending(true);
    try {
      if (!(await flush())) {
        setSendError("Your latest answers couldn't be saved, so the report wasn't sent.");
        return;
      }
      const receipt = await api.submit(route.params.id);
      navigation.replace("Sent", { id: receipt.id, submittedAt: receipt.submitted_at });
    } catch (e) {
      if (handleAuthError(e)) return;
      if (e instanceof ApiError && e.code === "missing_fields") {
        scroll.current?.scrollTo({ y: 0, animated: true });
      } else {
        setSendError(e instanceof ApiError ? e.message : "The report wasn't sent. Try again.");
      }
    } finally {
      setSending(false);
    }
  };

  if (loadError) {
    return (
      <View style={{ flex: 1, padding: space.lg, backgroundColor: color.canvas }}>
        <Notice tone="danger">{loadError}</Notice>
      </View>
    );
  }
  if (!report) return <Loading />;

  const needed = new Set(stillNeeded(fields));
  const show = (k: FieldKey) => triedToSend && needed.has(k);
  const guardianWhen = fields.guardian_notified_at ? wallOf(fields.guardian_notified_at) : undefined;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.canvas }} edges={["bottom", "left", "right"]}>
      <ScrollView ref={scroll} contentContainerStyle={{ padding: space.lg, paddingTop: space.xl }} keyboardShouldPersistTaps="handled">
        <View style={{ width: "100%", maxWidth: 560, alignSelf: "center" }}>
          <Text style={type.title} accessibilityRole="header">
            Incident report
          </Text>
          <Text style={[type.hint, { marginTop: space.xs, marginBottom: space.xl }]}>
            {clientLabel}
            {report.status === "returned" ? "  ·  Sent back" : "  ·  Draft"}
          </Text>

          {report.status === "returned" && report.return_reason ? (
            <Notice tone="warning" title="Your supervisor sent this back">
              {report.return_reason}
            </Notice>
          ) : null}

          {triedToSend && needed.size > 0 ? (
            <Notice tone="danger" title={`Answer ${needed.size === 1 ? "this" : `these ${needed.size}`} before sending`}>
              <View style={{ gap: space.xs }}>
                {[...needed].map((k) => (
                  <Text key={k} style={type.body}>
                    {QUESTIONS[k]}
                  </Text>
                ))}
              </View>
            </Notice>
          ) : null}

          {me.voice_enabled ? (
            <RecordPanel
              beforeSend={flush}
              send={(uri) => api.record(route.params.id, uri)}
              check={(recordingId) => api.recording(route.params.id, recordingId)}
              onResult={applyRecording}
              onAuthError={handleAuthError}
              hasTranscript={!!report.transcript}
            />
          ) : null}

          {report.transcript ? (
            <View style={{ marginTop: -space.md, marginBottom: space.xl }}>
              <Pressable onPress={() => setShowTranscript((v) => !v)} accessibilityRole="button" style={{ paddingVertical: space.sm }}>
                <Text style={[type.label, { color: color.brand }]}>{showTranscript ? "Hide what you said" : "Show what you said"}</Text>
              </Pressable>
              {showTranscript ? <Text style={[type.body, { color: color.inkMuted }]}>{report.transcript}</Text> : null}
            </View>
          ) : null}

          {guardianWarning(report.warnings, "staff") ? <Notice tone="warning">{guardianWarning(report.warnings, "staff")!}</Notice> : null}

          <Section title="When" icon={Clock}>
            <WhenInput
              dateLabel={QUESTIONS.incident_date}
              timeLabel={QUESTIONS.incident_time}
              date={fields.incident_date}
              time={fields.incident_time}
              neededDate={show("incident_date")}
              neededTime={show("incident_time")}
              recordedDate={recorded.has("incident_date")}
              recordedTime={recorded.has("incident_time")}
              onChange={({ date, time }) =>
                update({ ...(date ? { incident_date: date } : {}), ...(time ? { incident_time: time } : {}) })
              }
            />
          </Section>

          <Section title="What happened" icon={FileText}>
            <Field label={QUESTIONS.incident_type} recorded={recorded.has("incident_type")} quote={report.evidence?.incident_type} hint="Your supervisor picks the exact DDD code." needed={show("incident_type")}>
              <Choice
                wrap
                options={INCIDENT_TYPES.map((t) => ({ label: t, value: t as string }))}
                value={fields.incident_type}
                onChange={(t) => update({ incident_type: t })}
              />
            </Field>
            <Field label={QUESTIONS.location} recorded={recorded.has("location")} quote={report.evidence?.location} needed={show("location")}>
              <Input value={fields.location ?? ""} onChangeText={(t) => update({ location: t })} placeholder="For example, kitchen" maxLength={200} />
            </Field>
            <Field label={QUESTIONS.description} recorded={recorded.has("description")} quote={report.evidence?.description} hint="Say it the way it happened, in order. Use initials, not full names." needed={show("description")}>
              <Input multiline value={fields.description ?? ""} onChangeText={(t) => update({ description: t })} maxLength={5000} />
            </Field>
            <Field label={QUESTIONS.antecedent} recorded={recorded.has("antecedent")} quote={report.evidence?.antecedent} hint="Optional">
              <Input multiline value={fields.antecedent ?? ""} onChangeText={(t) => update({ antecedent: t })} maxLength={2000} />
            </Field>
          </Section>

          <Section title="What you did" icon={HandHelping}>
            <Field label={QUESTIONS.actions_taken} recorded={recorded.has("actions_taken")} quote={report.evidence?.actions_taken} needed={show("actions_taken")}>
              <Input multiline value={fields.actions_taken ?? ""} onChangeText={(t) => update({ actions_taken: t })} maxLength={3000} />
            </Field>
            <Field label={QUESTIONS.called_911} recorded={recorded.has("called_911")} quote={report.evidence?.called_911} hint="Danielle's Law: always call 911 in a life threatening emergency.">
              <Choice options={YES_NO} value={fields.called_911} onChange={(v) => update({ called_911: v })} />
            </Field>
            <Field label={QUESTIONS.law_enforcement_notified} recorded={recorded.has("law_enforcement_notified")} quote={report.evidence?.law_enforcement_notified}>
              <Choice options={YES_NO} value={fields.law_enforcement_notified} onChange={(v) => update({ law_enforcement_notified: v })} />
            </Field>
          </Section>

          <Section title="Injury" icon={HeartPulse}>
            <Field label={QUESTIONS.injury_occurred} recorded={recorded.has("injury_occurred")} quote={report.evidence?.injury_occurred} needed={show("injury_occurred")}>
              <Choice options={YES_NO} value={fields.injury_occurred} onChange={(v) => update({ injury_occurred: v })} />
            </Field>
            {fields.injury_occurred ? (
              <>
                <Field label={QUESTIONS.injury_level} recorded={recorded.has("injury_level")} quote={report.evidence?.injury_level} needed={show("injury_level")}>
                  <View style={{ gap: space.sm }}>
                    <Choice
                      wrap
                      options={[
                        { label: "Minor: first aid only", value: "minor" as const },
                        { label: "Moderate: seen by a nurse or doctor", value: "moderate" as const },
                        { label: "Major: needs a hospital", value: "major" as const },
                      ]}
                      value={fields.injury_level === "none" ? undefined : fields.injury_level}
                      onChange={(v) => update({ injury_level: v })}
                    />
                  </View>
                </Field>
                <Field label={QUESTIONS.injury_description} recorded={recorded.has("injury_description")} quote={report.evidence?.injury_description} hint="What it looks like and where on the body." needed={show("injury_description")}>
                  <Input multiline value={fields.injury_description ?? ""} onChangeText={(t) => update({ injury_description: t })} maxLength={2000} />
                </Field>
              </>
            ) : null}
            <Field label={QUESTIONS.medical_attention} recorded={recorded.has("medical_attention")} quote={report.evidence?.medical_attention} needed={show("medical_attention")}>
              <Choice options={YES_NO} value={fields.medical_attention} onChange={(v) => update({ medical_attention: v })} />
            </Field>
          </Section>

          <Section title="Guardian" icon={Phone}>
            <Field label="Have you told the guardian?" hint="By phone or in person, within 2 hours of the incident.">
              <Choice
                options={[
                  { label: "Yes", value: true },
                  { label: "Not yet", value: false },
                ]}
                value={guardianTold}
                onChange={(v) => {
                  setGuardianTold(v);
                  if (v && !guardianDate) setGuardianDate(fields.incident_date ?? localDate());
                  if (!v) update({ guardian_notified_at: undefined, guardian_notified_by: undefined });
                }}
              />
            </Field>
            {guardianTold ? (
              <>
                <Field label={QUESTIONS.guardian_notified_by} recorded={recorded.has("guardian_notified_by")} quote={report.evidence?.guardian_notified_by}>
                  <Choice
                    options={[
                      { label: "Phone", value: "phone" as const },
                      { label: "In person", value: "in_person" as const },
                    ]}
                    value={fields.guardian_notified_by}
                    onChange={(v) => update({ guardian_notified_by: v })}
                  />
                </Field>
                <WhenInput
                  dateLabel="What day?"
                  timeLabel="What time?"
                  recordedTime={recorded.has("guardian_notified_at")}
                  date={guardianWhen?.date ?? guardianDate}
                  time={guardianWhen?.time}
                  onChange={({ date, time }) => {
                    if (date) setGuardianDate(date);
                    const d = date ?? guardianDate ?? guardianWhen?.date ?? fields.incident_date ?? localDate();
                    const t = time ?? guardianWhen?.time;
                    if (t) update({ guardian_notified_at: typed(d, t) });
                  }}
                />
              </>
            ) : null}
          </Section>
        </View>
      </ScrollView>

      <View style={{ borderTopWidth: 1, borderTopColor: color.line, backgroundColor: color.surface, padding: space.lg, paddingTop: space.md }}>
        <View style={{ width: "100%", maxWidth: 560, alignSelf: "center", gap: space.sm }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Text style={type.small}>
              {needed.size === 0 ? "All required questions answered" : `${needed.size} required question${needed.size === 1 ? "" : "s"} left`}
            </Text>
            <Text
              style={[type.small, { flexShrink: 1, textAlign: "right" }, save.kind === "failed" && { color: color.danger }, save.kind === "waiting" && { color: color.warning }]}
              accessibilityLiveRegion="polite"
            >
              {save.kind === "saving"
                ? "Saving…"
                : save.kind === "saved"
                  ? `Saved ${save.at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: HOUSE_TIME_ZONE })}`
                  : save.kind === "failed" || save.kind === "waiting"
                    ? save.message
                    : ""}
            </Text>
          </View>
          {sendError ? <Text style={[type.hint, { color: color.danger }]}>{sendError}</Text> : null}
          <Button label="Send to supervisor" icon={Send} onPress={send} busy={sending} />
        </View>
      </View>
    </SafeAreaView>
  );
}
