import { renderHook } from "@testing-library/react-native";
import { AppState, type AppStateStatus } from "react-native";
import type { Report, WaitingSummary } from "../src/api/types";
import { CHECK_EVERY_MS, isStale, newReports, suggestionStyle, tabTitle } from "../src/review/alerts";
import { useEvery } from "../src/review/useEvery";

const report = (id: string, submitted_at: string | null): Report => ({
  id,
  client_id: "c1",
  created_by: "u1",
  status: "submitted",
  fields: {},
  transcript: null,
  evidence: {},
  return_reason: null,
  suggested_level: null,
  confirmed_level: null,
  missing_fields: [],
  warnings: [],
  submitted_at,
  approved_at: null,
  approved_by: null,
  created_at: "2026-12-09T14:00:00.000Z",
  updated_at: "2026-12-09T14:00:00.000Z",
});

const summary = (waiting: number, latest: string | null): WaitingSummary => ({
  waiting,
  suggested_a_plus: 0,
  suggested_a: 0,
  latest_submitted_at: latest,
});

describe("suggestionStyle", () => {
  it("makes A+ the loudest, then A, and leaves B quiet", () => {
    expect(suggestionStyle("A+")).toEqual({ label: "Suggested A+", tone: "danger" });
    expect(suggestionStyle("A")).toEqual({ label: "Suggested A", tone: "warning" });
    expect(suggestionStyle("B")).toEqual({ label: "Suggested B", tone: "brand" });
    expect(suggestionStyle(null)).toBeNull();
  });
});

describe("isStale", () => {
  const list = [report("r1", "2026-12-09T14:00:00.000Z"), report("r2", "2026-12-09T15:30:00.000Z")];

  it("leaves the list alone when the server agrees with it", () =>
    expect(isStale(summary(2, "2026-12-09T15:30:00.000Z"), list)).toBe(false));

  it("compares times, not how they are written", () =>
    expect(isStale(summary(2, "2026-12-09T10:30:00-05:00"), list)).toBe(false));

  it("refetches when a report was sent or taken off the list", () => {
    expect(isStale(summary(3, "2026-12-09T16:00:00.000Z"), list)).toBe(true);
    expect(isStale(summary(1, "2026-12-09T15:30:00.000Z"), list)).toBe(true);
  });

  it("refetches when one went and another came in, leaving the count the same", () =>
    expect(isStale(summary(2, "2026-12-09T16:00:00.000Z"), list)).toBe(true));

  it("treats an empty list and an empty server as matching", () => {
    expect(isStale(summary(0, null), [])).toBe(false);
    expect(isStale(summary(1, "2026-12-09T16:00:00.000Z"), [])).toBe(true);
  });
});

describe("newReports", () => {
  it("marks waiting reports the supervisor hasn't seen", () => {
    const seen = new Set(["r1"]);
    expect([...newReports(seen, [report("r1", null), report("r2", null)])]).toEqual(["r2"]);
    expect(newReports(new Set(["r1", "r2"]), [report("r1", null), report("r2", null)]).size).toBe(0);
  });
});

describe("tabTitle", () => {
  it("puts the waiting count first so it shows in a narrow tab", () => {
    expect(tabTitle(3)).toBe("(3) Reports to review · AideIQ");
    expect(tabTitle(0)).toBe("Reports to review · AideIQ");
  });
});

describe("useEvery", () => {
  let changeListener: ((s: AppStateStatus) => void) | undefined;
  const remove = jest.fn();

  beforeEach(() => {
    jest.useFakeTimers();
    changeListener = undefined;
    remove.mockClear();
    jest.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
      changeListener = listener as (s: AppStateStatus) => void;
      return { remove } as unknown as ReturnType<typeof AppState.addEventListener>;
    });
    Object.defineProperty(AppState, "currentState", { value: "active", configurable: true });
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("checks once a minute while the screen is open", async () => {
    const run = jest.fn();
    await renderHook(() => useEvery(run, CHECK_EVERY_MS, true));
    expect(run).not.toHaveBeenCalled();
    jest.advanceTimersByTime(CHECK_EVERY_MS);
    expect(run).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(CHECK_EVERY_MS * 2);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("does nothing until enabled, and stops when the screen closes", async () => {
    const run = jest.fn();
    const { rerender, unmount } = await renderHook(({ on }: { on: boolean }) => useEvery(run, CHECK_EVERY_MS, on), {
      initialProps: { on: false },
    });
    jest.advanceTimersByTime(CHECK_EVERY_MS * 3);
    expect(run).not.toHaveBeenCalled();

    await rerender({ on: true });
    jest.advanceTimersByTime(CHECK_EVERY_MS);
    expect(run).toHaveBeenCalledTimes(1);

    await unmount();
    expect(remove).toHaveBeenCalled();
    jest.advanceTimersByTime(CHECK_EVERY_MS * 3);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("pauses in the background and checks straight away on coming back", async () => {
    const run = jest.fn();
    await renderHook(() => useEvery(run, CHECK_EVERY_MS, true));

    changeListener!("background");
    jest.advanceTimersByTime(CHECK_EVERY_MS * 5);
    expect(run).not.toHaveBeenCalled();

    changeListener!("active");
    expect(run).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(CHECK_EVERY_MS);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("always calls the latest version of the check", async () => {
    const first = jest.fn();
    const second = jest.fn();
    const { rerender } = await renderHook(({ run }: { run: () => void }) => useEvery(run, CHECK_EVERY_MS, true), {
      initialProps: { run: first },
    });
    await rerender({ run: second });
    jest.advanceTimersByTime(CHECK_EVERY_MS);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});
