import { requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from "expo-audio";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Linking, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { ApiError } from "../api/client";
import { color, radius, space, touch, type } from "../theme";
import { Mic, RotateCcw, Square } from "lucide-react-native";
import { Button, Notice } from "../ui";
import { MAX_RECORDING_MS, formatDuration } from "./duration";
import { RECORDING_OPTIONS, type RecordingResult } from "./recording";

type Stage =
  | { kind: "ready" }
  | { kind: "no_mic" }
  | { kind: "recording" }
  | { kind: "sending"; uri: string }
  | { kind: "failed"; uri: string | null; message: string; canRetry: boolean }
  | { kind: "done"; filled: number };

type Props = {
  // Saves any typed answers first, so the recording fills only what is still blank.
  beforeSend: () => Promise<boolean>;
  send: (uri: string) => Promise<RecordingResult>;
  onResult: (r: RecordingResult) => void;
  onAuthError: (e: unknown) => boolean;
  hasTranscript: boolean;
};

export function RecordPanel({ beforeSend, send, onResult, onAuthError, hasTranscript }: Props) {
  const recorder = useAudioRecorder(RECORDING_OPTIONS);
  const state = useAudioRecorderState(recorder, 250);
  const [stage, setStage] = useState<Stage>({ kind: "ready" });
  const stopping = useRef(false);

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
    setStage({ kind: "recording" });
  };

  const upload = async (uri: string) => {
    setStage({ kind: "sending", uri });
    try {
      if (!(await beforeSend())) {
        setStage({ kind: "failed", uri, message: "Your typed answers couldn't be saved, so the recording wasn't sent.", canRetry: true });
        return;
      }
      const result = await send(uri);
      onResult(result);
      setStage({ kind: "done", filled: result.filled_from_recording.length });
    } catch (e) {
      if (onAuthError(e)) return;
      const err = e instanceof ApiError ? e : undefined;
      // A silent or too long recording won't get better by sending it again.
      const canRetry = !err || !["no_speech", "too_large", "voice_unavailable", "not_editable"].includes(err.code);
      setStage({ kind: "failed", uri: canRetry ? uri : null, message: err?.message ?? "Something went wrong with the recording.", canRetry });
    }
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

  if (stage.kind === "recording") {
    const left = MAX_RECORDING_MS - state.durationMillis;
    return (
      <View style={s.card}>
        <View style={s.recRow}>
          <View style={s.dot} />
          <Text style={type.heading} accessibilityLiveRegion="polite">
            Recording {formatDuration(state.durationMillis)}
          </Text>
        </View>
        <Level metering={state.metering} />
        <Text style={type.hint}>
          {left < 60_000 ? `Stops by itself in ${Math.ceil(left / 1000)} seconds.` : "Take your time. Tap Done when you've covered everything."}
        </Text>
        <Button label="Done" icon={Square} onPress={stop} />
      </View>
    );
  }

  if (stage.kind === "sending") {
    return (
      <View style={[s.card, s.recRow]}>
        <ActivityIndicator color={color.brand} />
        <Text style={type.body}>Filling in your answers. This takes about half a minute.</Text>
      </View>
    );
  }

  return (
    <View style={s.card}>
      <Text style={type.heading}>{hasTranscript ? "Add to your recording" : "Tell it in your own words"}</Text>
      <Text style={type.hint}>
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
          <Button label="Try again" icon={RotateCcw} onPress={() => void upload(stage.uri!)} />
        ) : null}
        <Button
          label={stage.kind === "failed" && stage.canRetry ? "Record again" : hasTranscript || stage.kind === "done" ? "Record more" : "Record"}
          // Once answers are filled in, sending the report is the main action, not recording.
          kind={(stage.kind === "failed" && stage.canRetry) || stage.kind === "done" || hasTranscript ? "secondary" : "primary"}
          icon={Mic}
          onPress={() => void start()}
        />
      </View>
    </View>
  );
}

// A simple input level so staff can see the phone is hearing them.
function Level({ metering }: { metering?: number }) {
  const db = metering ?? -160;
  const fill = Math.max(0.04, Math.min(1, (db + 60) / 60));
  return (
    <View style={s.levelTrack} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={[s.levelFill, { width: `${fill * 100}%` }]} />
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
  dot: { width: 12, height: 12, borderRadius: 6, backgroundColor: color.danger },
  levelTrack: { height: 6, borderRadius: 3, backgroundColor: color.canvas, overflow: "hidden" },
  levelFill: { height: 6, borderRadius: 3, backgroundColor: color.brand },
});
