import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { ApiError } from "../src/api/client";
import type { RecordingStatus, Report } from "../src/api/types";
import { CHECK_EVERY_MS, GIVE_UP_AFTER_MS, LOST_CONTACT, isAccepted, waitForRecording, withUnsaved } from "../src/report/processing";
import { RecordPanel } from "../src/report/RecordPanel";

// The API client pulls in the PDF download, whose native module jest can't load, and lucide
// ships ES modules only. Neither matters here.
jest.mock("../src/report/pdf", () => ({}));
jest.mock("lucide-react-native", () => new Proxy({}, { get: (_, name) => (name === "__esModule" ? false : () => null) }));
jest.mock("expo-file-system/legacy", () => ({ FileSystemUploadType: {}, uploadAsync: jest.fn() }));

// A recorder that "records" instantly and leaves a file behind.
jest.mock("expo-audio", () => {
  const recorder = { uri: "file:///cache/recording.wav", prepareToRecordAsync: async () => {}, record: () => {}, stop: async () => {} };
  return {
    IOSOutputFormat: {},
    AudioQuality: {},
    requestRecordingPermissionsAsync: async () => ({ granted: true }),
    setAudioModeAsync: async () => {},
    useAudioRecorder: () => recorder,
    useAudioRecorderState: () => ({ durationMillis: 1000, metering: -20 }),
  };
});

const report: Report = {
  id: "r1",
  client_id: "c1",
  created_by: "u1",
  status: "draft",
  fields: { location: "Hallway" },
  transcript: "She tripped in the hallway.",
  evidence: { location: "tripped in the hallway" },
  return_reason: null,
  suggested_level: "B",
  confirmed_level: null,
  missing_fields: [],
  warnings: [],
  submitted_at: null,
  approved_at: null,
  approved_by: null,
  created_at: "2026-12-15T15:00:00.000Z",
  updated_at: "2026-12-15T15:01:00.000Z",
};

const processing: RecordingStatus = { id: "rec1", status: "processing", filled_from_recording: null, error: null, report: null };
const done: RecordingStatus = { ...processing, status: "done", filled_from_recording: ["location"], report };
const failed = (code: string, message: string): RecordingStatus => ({ ...processing, status: "failed", error: { code, message, stage: null } });
const offline = () => new ApiError(0, "network", "Can't reach AideIQ.");

// Answers each check in turn, then keeps giving the last answer.
function server(...answers: (RecordingStatus | Error)[]) {
  const check = jest.fn(async () => {
    const next = answers.length > 1 ? answers.shift()! : answers[0]!;
    if (next instanceof Error) throw next;
    return next;
  });
  return check;
}

// A clock that moves forward by however long the code asks to wait.
function clock() {
  let at = 0;
  return { now: () => at, wait: async (ms: number) => void (at += ms) };
}

describe("waitForRecording", () => {
  it("keeps checking until the recording is done, and gives back the report with what it filled", async () => {
    const check = server(processing, processing, done);
    const result = await waitForRecording(check, clock());
    expect(check).toHaveBeenCalledTimes(3);
    expect(result.id).toBe("r1");
    expect(result.filled_from_recording).toEqual(["location"]);
  });

  it("waits a few seconds between checks", async () => {
    const waits: number[] = [];
    await waitForRecording(server(processing, done), { now: () => 0, wait: async (ms) => void waits.push(ms) });
    expect(waits).toEqual([CHECK_EVERY_MS]);
  });

  it("turns a failed recording into the server's code and message", async () => {
    const err = await waitForRecording(server(processing, failed("no_speech", "We couldn't hear anything.")), clock()).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe("no_speech");
    expect(err.message).toBe("We couldn't hear anything.");
  });

  it("rides out a dropped signal while it waits", async () => {
    const result = await waitForRecording(server(offline(), offline(), done), clock());
    expect(result.filled_from_recording).toEqual(["location"]);
  });

  it("stops at once when signed out rather than asking again", async () => {
    const check = server(new ApiError(401, "session_expired", "Signed out."));
    await expect(waitForRecording(check, clock())).rejects.toMatchObject({ code: "session_expired" });
    expect(check).toHaveBeenCalledTimes(1);
  });

  it("gives up as timed out if the server is still working after the wait", async () => {
    const check = server(processing);
    await expect(waitForRecording(check, clock())).rejects.toMatchObject({ code: "timed_out" });
    expect(check.mock.calls.length).toBe(Math.floor(GIVE_UP_AFTER_MS / CHECK_EVERY_MS) + 1);
  });

  it("says contact was lost, not that the recording failed, when the server couldn't be reached at the end", async () => {
    await expect(waitForRecording(server(processing, offline()), clock())).rejects.toMatchObject({ code: LOST_CONTACT });
  });

  it("does not show a report that was sent while the recording was processed", async () => {
    await expect(waitForRecording(server({ ...done, report: null }), clock())).rejects.toMatchObject({ code: "not_editable" });
  });

  it("stops when staff leave the report", async () => {
    const controller = new AbortController();
    const check = server(processing);
    const waiting = waitForRecording(check, {
      signal: controller.signal,
      wait: async () => controller.abort(),
    });
    await expect(waiting).rejects.toMatchObject({ code: "cancelled" });
    expect(check).toHaveBeenCalledTimes(1);
  });
});

describe("isAccepted", () => {
  it("tells a 202 from a server that answered with the report straight away", () => {
    expect(isAccepted({ id: "rec1", status: "processing" })).toBe(true);
    expect(isAccepted({ ...report, filled_from_recording: [] })).toBe(false);
  });
});

describe("withUnsaved", () => {
  const result = { ...report, fields: { location: "Hallway", description: "She tripped.", antecedent: "Loud TV" }, filled_from_recording: ["location" as const, "description" as const] };

  it("shows the recording's answers when nothing was typed meanwhile", () =>
    expect(withUnsaved(result, {}, {})).toEqual({ fields: result.fields, unsaved: false, filled: ["location", "description"] }));

  it("keeps what staff typed during the wait on top, unmarked, and says it still needs saving", () => {
    const merged = withUnsaved(result, { antecedent: "Loud TV" }, { antecedent: "Loud TV", location: "Kitchen" });
    expect(merged.fields).toEqual({ location: "Kitchen", description: "She tripped.", antecedent: "Loud TV" });
    expect(merged.unsaved).toBe(true);
    expect(merged.filled).toEqual(["description"]);
  });

  it("keeps an answer cleared during the wait cleared", () => {
    const merged = withUnsaved(result, { antecedent: "Loud TV" }, {});
    expect(merged.fields).not.toHaveProperty("antecedent");
    expect(merged.unsaved).toBe(true);
  });
});

describe("RecordPanel", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const panel = (send: jest.Mock, check: jest.Mock, onResult = jest.fn()) =>
    render(
      <RecordPanel beforeSend={async () => true} send={send} check={check} onResult={onResult} onAuthError={() => false} hasTranscript={false} />,
    );

  // Lets the panel's checks run, then lets React catch up with what they changed.
  async function later(ms: number) {
    await jest.advanceTimersByTimeAsync(ms);
    await act(async () => {});
  }

  // Pressing Done starts a wait that only ends when the fake clock moves, so it isn't awaited.
  async function recordAndStop() {
    await fireEvent.press(screen.getByText("Record"));
    void fireEvent.press(screen.getByText("Done"));
    await later(0);
  }

  it("says the answers are being filled in while the server works, then shows how many were filled", async () => {
    const send = jest.fn(async () => ({ id: "rec1", status: "processing" as const }));
    const check = server(processing, done);
    const onResult = jest.fn();
    await panel(send, check, onResult);
    await recordAndStop();

    expect(send).toHaveBeenCalledWith("file:///cache/recording.wav");
    expect(screen.getByText("Filling in your answers. This takes about half a minute.")).toBeTruthy();
    expect(screen.getByText(/stays on this phone/)).toBeTruthy();
    expect(onResult).not.toHaveBeenCalled();

    await later(CHECK_EVERY_MS);
    expect(check).toHaveBeenCalledWith("rec1");
    expect(onResult).toHaveBeenCalledWith(expect.objectContaining({ id: "r1", filled_from_recording: ["location"] }));
    expect(screen.getByText(/Filled in 1 answer from your recording/)).toBeTruthy();
  });

  it("keeps the recording for Try again when processing fails, and sends it again", async () => {
    const send = jest.fn(async () => ({ id: "rec1", status: "processing" as const }));
    const check = server(failed("voice_failed", "We couldn't process that recording. It's still on your phone, so try again."));
    await panel(send, check);
    await recordAndStop();

    expect(screen.getByText(/couldn't process that recording/)).toBeTruthy();
    await fireEvent.press(screen.getByText("Try again"));
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenLastCalledWith("file:///cache/recording.wav");
  });

  it("doesn't offer Try again for a recording with nothing to hear", async () => {
    const send = jest.fn(async () => ({ id: "rec1", status: "processing" as const }));
    await panel(send, server(failed("no_speech", "We couldn't hear anything in that recording.")));
    await recordAndStop();

    expect(screen.getByText(/couldn't hear anything/)).toBeTruthy();
    expect(screen.queryByText("Try again")).toBeNull();
  });

  it("checks on the same recording after losing contact, instead of sending it twice", async () => {
    const send = jest.fn(async () => ({ id: "rec1", status: "processing" as const }));
    const check = server(offline());
    const onResult = jest.fn();
    await panel(send, check, onResult);
    await recordAndStop();
    await later(GIVE_UP_AFTER_MS + CHECK_EVERY_MS);

    expect(screen.getByText(/Couldn't check on your recording/)).toBeTruthy();
    check.mockImplementation(async () => done);
    await fireEvent.press(screen.getByText("Try again"));

    expect(send).toHaveBeenCalledTimes(1);
    expect(check).toHaveBeenLastCalledWith("rec1");
    expect(onResult).toHaveBeenCalledWith(expect.objectContaining({ filled_from_recording: ["location"] }));
  });

  it("still works with a server that answers with the report straight away", async () => {
    const send = jest.fn(async () => ({ ...report, filled_from_recording: ["location" as const] }));
    const check = jest.fn();
    const onResult = jest.fn();
    await panel(send, check, onResult);
    await recordAndStop();

    expect(check).not.toHaveBeenCalled();
    expect(onResult).toHaveBeenCalled();
    expect(screen.getByText(/Filled in 1 answer/)).toBeTruthy();
  });

  it("stops checking once staff leave the report", async () => {
    const send = jest.fn(async () => ({ id: "rec1", status: "processing" as const }));
    const check = server(processing);
    const view = await panel(send, check);
    await recordAndStop();
    const calls = check.mock.calls.length;

    await view.unmount();
    await later(CHECK_EVERY_MS * 5);
    expect(check.mock.calls.length).toBe(calls);
  });
});
