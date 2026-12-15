import { ApiError } from "../api/client";
import type { FieldKey, RecordingAccepted, RecordingStatus, Report, ReportFields } from "../api/types";
import { diff } from "./diff";
import { overlay } from "./unsent";

// Kept apart from recording.ts, which loads the recorder, so this can be tested on its own.

export type RecordingResult = Report & { filled_from_recording: (keyof Report["fields"])[] };

export const CHECK_EVERY_MS = 3_000;
// The server reports a recording as timed out after five minutes. Waiting a minute longer
// lets that answer through even when the phone lost signal for part of the wait.
export const GIVE_UP_AFTER_MS = 6 * 60_000;

// The phone couldn't reach the server for the whole wait. The recording may still be done
// there, so Try again checks on it rather than sending it twice.
export const LOST_CONTACT = "lost_contact";
export const CANCELLED = "cancelled";

// A server that ignores `Prefer: respond-async` answers with the finished report straight away.
export const isAccepted = (r: RecordingResult | RecordingAccepted): r is RecordingAccepted =>
  !("fields" in r) && r.status === "processing";

type Options = {
  signal?: AbortSignal;
  wait?: (ms: number, signal?: AbortSignal) => Promise<void>;
  now?: () => number;
};

// Asks the server about a recording every few seconds until it is done or failed.
// A failed recording comes back as an ApiError with the server's code and message.
export async function waitForRecording(
  check: () => Promise<RecordingStatus>,
  { signal, wait = pause, now = Date.now }: Options = {},
): Promise<RecordingResult> {
  const deadline = now() + GIVE_UP_AFTER_MS;
  for (;;) {
    if (signal?.aborted) throw new ApiError(0, CANCELLED, "Stopped waiting for the recording.");
    let status: RecordingStatus | undefined;
    try {
      status = await check();
    } catch (e) {
      // A dropped signal is normal on a phone, so keep asking. Anything else, like being
      // signed out, stops here.
      if (!(e instanceof ApiError && e.code === "network")) throw e;
    }

    if (status?.status === "done") {
      if (!status.report) {
        throw new ApiError(409, "not_editable", "This report has been sent, so the recording can't be shown here.");
      }
      return { ...status.report, filled_from_recording: status.filled_from_recording ?? [] };
    }
    if (status?.status === "failed") {
      const err = status.error;
      throw new ApiError(422, err?.code ?? "internal", err?.message ?? "Something went wrong with that recording. It's still on your phone, so try again.");
    }
    if (now() >= deadline) {
      throw status
        ? new ApiError(0, "timed_out", "That recording took too long to process. It's still on your phone, so try again.")
        : new ApiError(0, LOST_CONTACT, "Couldn't check on your recording. It's still on your phone. Check your connection and try again.");
    }
    await wait(CHECK_EVERY_MS, signal);
  }
}

// Staff can keep typing while a recording is processed. Anything they typed that wasn't saved
// yet stays on screen over the recording's answers and still needs saving, and isn't marked
// as from the recording.
export function withUnsaved(result: RecordingResult, saved: ReportFields, onScreen: ReportFields) {
  const unsaved = diff(saved, onScreen);
  return {
    fields: overlay(result.fields, unsaved),
    unsaved: Object.keys(unsaved).length > 0,
    filled: result.filled_from_recording.filter((k: FieldKey) => !(k in unsaved)),
  };
}

function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done, { once: true });
    function done() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    }
  });
}
