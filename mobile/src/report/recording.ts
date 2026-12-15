import { IOSOutputFormat, AudioQuality, type RecordingOptions } from "expo-audio";
import { FileSystemUploadType, uploadAsync } from "expo-file-system/legacy";
import { Platform } from "react-native";
import { API_URL, ApiError } from "../api/client";
import { locationHeaders } from "../auth/location";
import type { RecordingAccepted } from "../api/types";
import type { RecordingResult } from "./processing";

// Speech recognition works best on 16 kHz mono. Each platform uses a format Azure
// fast transcription accepts: WAV on iPhone, AAC on Android, WebM in a browser.
export const RECORDING_OPTIONS: RecordingOptions = {
  extension: ".wav",
  sampleRate: 16_000,
  numberOfChannels: 1,
  bitRate: 64_000,
  isMeteringEnabled: true,
  ios: {
    extension: ".wav",
    outputFormat: IOSOutputFormat.LINEARPCM,
    audioQuality: AudioQuality.HIGH,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  android: {
    extension: ".aac",
    outputFormat: "aac_adts",
    audioEncoder: "aac",
  },
  web: {
    mimeType: "audio/webm",
    bitsPerSecond: 64_000,
  },
};

export function recordingMimeType(): string {
  if (Platform.OS === "ios") return "audio/wav";
  if (Platform.OS === "android") return "audio/aac";
  return "audio/webm";
}

const UPLOAD_TIMEOUT_MS = 3 * 60_000;

// Sends the recording straight from disk. The file stays on the phone until the answers are
// in, so a failed upload or a failed recording can be retried without recording again.
//
// The server is asked to answer as soon as it has the audio and process it in the background
// (`Prefer: respond-async`), so a weak connection only has to last for the upload. The app
// then checks on it with waitForRecording.
export async function uploadRecording(token: string, reportId: string, uri: string): Promise<RecordingResult | RecordingAccepted> {
  const url = `${API_URL}/reports/${reportId}/recording`;
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": recordingMimeType(),
    Accept: "application/json",
    Prefer: "respond-async",
    ...(await locationHeaders().catch(() => ({}))),
  };

  let status: number;
  let text: string;
  try {
    if (Platform.OS === "web") {
      const audio = await (await fetch(uri)).blob();
      const res = await fetch(url, { method: "POST", headers, body: audio, signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS) });
      status = res.status;
      text = await res.text();
    } else {
      const res = await uploadAsync(url, uri, { httpMethod: "POST", uploadType: FileSystemUploadType.BINARY_CONTENT, headers });
      status = res.status;
      text = res.body;
    }
  } catch {
    throw new ApiError(0, "network", "Couldn't send the recording. Check your connection and try again.");
  }

  let data: unknown = null;
  try {
    data = JSON.parse(text);
  } catch {
    // Falls through to the generic error below.
  }
  if (status < 200 || status >= 300) {
    const e = (data as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error ?? {};
    throw new ApiError(status, e.code ?? "unknown", e.message ?? "Something went wrong with the recording.", e.details);
  }
  return data as RecordingResult | RecordingAccepted;
}
