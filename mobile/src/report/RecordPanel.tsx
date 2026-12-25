import { requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from "expo-audio";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Linking, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { ApiError } from "../api/client";
import { color, radius, space, touch, type } from "../theme";
import { Mic, RotateCcw, Square } from "lucide-react-native";
import { Button, Notice } from "../ui";
import { Waveform, barHeight, pushLevel } from "../ui/voice";
import { MAX_RECORDING_MS, formatDuration } from "./duration";
import type { RecordingAccepted, RecordingStatus } from "../api/types";
import { CANCELLED, LOST_CONTACT, isAccepted, waitForRecording, type RecordingResult } from "./processing";
import { RECORDING_OPTIONS } from "./recording";

type Stage =
  | { kind: "ready" }
  | { kind: "no_mic" }
  | { kind: "recording" }
  | { kind: "sending"; uri: string }
  // On the server. The recording stays on the phone until this ends, in case it fails.
  | { kind: "processing"; uri: string }
  // `checkOn` is set when the server has the recording but the phone lost touch while it
  // was processed. Try again then asks about that one instead of sending it a second time.
  | { kind: "failed"; uri: string | null; message: string; canRetry: boolean; checkOn?: string }
  | { kind: "done"; filled: number };

type Props = {
  // Saves any typed answers first, so the recording fills only what is still blank.
  beforeSend: () => Promise<boolean>;
  send: (uri: string) => Promise<RecordingResult | RecordingAccepted>;
  check: (recordingId: string) => Promise<RecordingStatus>;
  onResult: (r: RecordingResult) => void;
  onAuthError: (e: unknown) => boolean;
  hasTranscript: boolean;
};

export function RecordPanel({ beforeSend, send, check, onResult, onAuthError, hasTranscript }: Props) {
  const recorder = useAudioRecorder(RECORDING_OPTIONS);
  const state = useAudioRecorderState(recorder, 250);
  const [stage, setStage] = useState<Stage>({ kind: "ready" });
  const [levels, setLevels] = useState<number[]>([]);
  const stopping = useRef(false);
  // Stops checking on a recording once staff leave the report. The server still fills the
  // answers, and they show the next time the report opens.
  const waiting = useRef<AbortController>(undefined);
  useEffect(() => () => waiting.current?.abort(), []);

  const start = async () => {
    const permission = await requestRecordingPermissionsAsync();
    if (!permission.granted) {
      setStage({ kind: "no_mic" });
      return;
    }
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    await recorder.prepareToRecordAsync();
    recorder.record();
    stopping.current = false;
    setLevels([]);
    setStage({ kind: "recording" });
  };

  const upload = async (uri: string, checkOn?: string) => {
    waiting.current?.abort();
    const controller = new AbortController();
    waiting.current = controller;
    let recordingId = checkOn;
    setStage(checkOn ? { kind: "processing", uri } : { kind: "sending", uri });
    try {
      if (!recordingId) {
        if (!(await beforeSend())) {
          setStage({ kind: "failed", uri, message: "Your typed answers couldn't be saved, so the recording wasn't sent.", canRetry: true });
          return;
        }
        const sent = await send(uri);
        if (!isAccepted(sent)) return finish(sent, controller);
        recordingId = sent.id;
        if (controller.signal.aborted) return;
        setStage({ kind: "processing", uri });
      }
      const id = recordingId;
      finish(await waitForRecording(() => check(id), { signal: controller.signal }), controller);
    } catch (e) {
      if (controller.signal.aborted || (e instanceof ApiError && e.code === CANCELLED)) return;
      if (onAuthError(e)) return;
      const err = e instanceof ApiError ? e : undefined;
      // A silent or too long recording won't get better by sending it again.
      const canRetry = !err || !["no_speech", "too_large", "voice_unavailable", "not_editable"].includes(err.code);
      setStage({
        kind: "failed",
        uri: canRetry ? uri : null,
        message: err?.message ?? "Something went wrong with the recording.",
        canRetry,
        checkOn: err?.code === LOST_CONTACT ? recordingId : undefined,
      });
    }
  };

  const finish = (result: RecordingResult, controller: AbortController) => {
    if (controller.signal.aborted) return;
    onResult(result);
    setStage({ kind: "done", filled: result.filled_from_recording.length });
  };

  const stop = async () => {
    if (stopping.current) return;
    stopping.current = true;
    await recorder.stop();
    await setAudioModeAsync({ allowsRecording: false });
    const uri = recorder.uri;
    if (!uri) {
      setStage({ kind: "failed", uri: null, message: "The recording didn't save. Try recording again.", canRetry: false });
      return;
    }
    await upload(uri);
  };

  // Stop on its own at the limit rather than cutting staff off mid sentence with no warning.
  useEffect(() => {
    if (stage.kind === "recording" && state.durationMillis >= MAX_RECORDING_MS) void stop();
  });

  // One bar for each reading of the microphone.
  useEffect(() => {
    if (stage.kind === "recording") setLevels((l) => pushLevel(l, barHeight(state.metering)));
  }, [stage.kind, state.durationMillis, state.metering]);

  if (stage.kind === "recording") {
    const left = MAX_RECORDING_MS - state.durationMillis;
    return (
      <View style={[s.card, s.night]}>
        <View style={s.recRow}>
          <View style={s.dot} />
          <Text style={[type.heading, { color: color.onNight }]} accessibilityLiveRegion="polite">
            Recording {formatDuration(state.durationMillis)}
          </Text>
        </View>
        <Waveform levels={levels} />
        <Text style={[type.hint, { color: color.onNightMuted }]}>
          {left < 60_000 ? `Stops by itself in ${Math.ceil(left / 1000)} seconds.` : "Take your time. Tap Done when you've covered everything."}
        </Text>
        <Button kind="voice" label="Done" icon={Square} onPress={stop} />
      </View>
    );
  }

  if (stage.kind === "sending" || stage.kind === "processing") {
    return (
      <View style={[s.card, s.night]}>
        <View style={s.recRow} accessibilityLiveRegion="polite">
          <ActivityIndicator color={color.highlight} />
          <Text style={[type.body, { flex: 1, color: color.onNight }]}>
            {stage.kind === "sending" ? "Sending your recording." : "Filling in your answers. This takes about half a minute."}
          </Text>
        </View>
        {stage.kind === "processing" ? (
          <Text style={[type.hint, { color: color.onNightMuted }]}>The recording stays on this phone until your answers are in, so nothing is lost if it fails.</Text>
        ) : null}
      </View>
    );
  }

  // Dark until there is a recording. After that the answers below are what matters.
  const first = !hasTranscript && stage.kind !== "done";
  return (
    <View style={[s.card, first && s.night]}>
      <Text style={[type.heading, first && { color: color.onNight }]}>{hasTranscript ? "Add to your recording" : "Tell it in your own words"}</Text>
      <Text style={[type.hint, first && { color: color.onNightMuted }]}>
        Say what happened, when and where, what you did, whether anyone was hurt, and when you told the guardian. Your
        answers fill in below for you to check.
      </Text>

      {stage.kind === "no_mic" ? (
        <Notice tone="warning" title="Microphone is off for AideIQ">
          <Text style={type.body}>Turn it on in Settings to record, or type your answers below.</Text>
          {Platform.OS !== "web" ? (
            <Pressable onPress={() => void Linking.openSettings()} accessibilityRole="link" style={{ marginTop: space.sm }}>
              <Text style={[type.label, { color: color.brand }]}>Open Settings</Text>
            </Pressable>
          ) : null}
        </Notice>
      ) : null}

      {stage.kind === "failed" ? (
        <Notice tone="danger">
          <Text style={type.body}>{stage.message}</Text>
        </Notice>
      ) : null}

      {stage.kind === "done" ? (
        <Notice tone="info">
          <Text style={type.body}>
            {stage.filled === 0
              ? "Nothing new to fill in from that recording. Check your answers below."
              : `Filled in ${stage.filled} answer${stage.filled === 1 ? "" : "s"} from your recording. Check each one marked below before you send.`}
          </Text>
        </Notice>
      ) : null}

      <View style={{ gap: space.sm }}>
        {stage.kind === "failed" && stage.canRetry && stage.uri ? (
          <Button kind={first ? "voice" : "primary"} label="Try again" icon={RotateCcw} onPress={() => void upload(stage.uri!, stage.checkOn)} />
        ) : null}
        <Button
          label={stage.kind === "failed" && stage.canRetry ? "Record again" : hasTranscript || stage.kind === "done" ? "Record more" : "Record"}
          // Once answers are filled in, sending the report is the main action, not recording.
          kind={(stage.kind === "failed" && stage.canRetry) || stage.kind === "done" || hasTranscript ? "secondary" : "voice"}
          icon={Mic}
          onPress={() => void start()}
        />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.brandEdge,
    boxShadow: "0 1px 3px rgba(0,0,0,0.05)",
    padding: space.lg,
    gap: space.md,
    marginBottom: space.xl,
  },
  recRow: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: touch },
  night: { backgroundColor: color.night, borderColor: color.night, borderRadius: radius.xl, padding: space.xl },
  dot: { width: 12, height: 12, borderRadius: 6, backgroundColor: "#FF6B5E" },
});
