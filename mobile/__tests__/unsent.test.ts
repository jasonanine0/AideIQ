import { ApiError } from "../src/api/client";
import type { Report } from "../src/api/types";
import type { KeyValue } from "../src/auth/storage";
import { KEEP_MS, overlay, sendUnsent, split, unsentStore } from "../src/report/unsent";

// The API client pulls in the recorder and the PDF download, whose native modules jest can't load.
// These tests only need its error type.
jest.mock("../src/report/recording", () => ({}));
jest.mock("../src/report/pdf", () => ({}));

// The keychain, as a plain map we can look inside.
function fakeKeychain() {
  const items = new Map<string, string>();
  const kv: KeyValue = {
    get: async (k) => items.get(k) ?? null,
    set: async (k, v) => void items.set(k, v),
    remove: async (k) => void items.delete(k),
  };
  return { items, kv };
}

const offline = () => new ApiError(0, "network", "Can't reach AideIQ.");

describe("split", () => {
  it("keeps every part small enough for the keychain", () => {
    const parts = split("x".repeat(1201));
    expect(parts.map((p) => p.length)).toEqual([500, 500, 201]);
  });

  it("never cuts a character in half", () => {
    const text = "🙂".repeat(600);
    const parts = split(text);
    expect(parts.join("")).toBe(text);
    for (const p of parts) expect(new TextEncoder().encode(p).length).toBeLessThanOrEqual(2048);
  });
});

describe("overlay", () => {
  it("puts unsent answers over the server's and removes cleared ones", () =>
    expect(overlay({ location: "Kitchen", called_911: false, antecedent: "Loud TV" }, { location: "Hall", antecedent: null })).toEqual({
      location: "Hall",
      called_911: false,
    }));
});

describe("unsentStore", () => {
  it("gives back exactly what was kept, including a long account", async () => {
    const { kv } = fakeKeychain();
    const store = unsentStore("staff-1", kv);
    const changes = { description: "A.B. lost balance near the stairs. ".repeat(80), injury_occurred: true, antecedent: null };
    await store.keep("r1", changes);
    expect(await store.read("r1")).toEqual(changes);
    expect(await store.reportIds()).toEqual(["r1"]);
  });

  it("removes leftover parts when a shorter version replaces a longer one", async () => {
    const { items, kv } = fakeKeychain();
    const store = unsentStore("staff-1", kv);
    await store.keep("r1", { description: "y".repeat(2000) });
    await store.keep("r1", { location: "Hall" });
    expect(await store.read("r1")).toEqual({ location: "Hall" });
    expect([...items.keys()].filter((k) => k.includes("r1"))).toHaveLength(1);
  });

  it("forgets a report when there is nothing left to send, and leaves nothing behind", async () => {
    const { items, kv } = fakeKeychain();
    const store = unsentStore("staff-1", kv);
    await store.keep("r1", { location: "Hall" });
    await store.keep("r1", {});
    expect(await store.read("r1")).toBeNull();
    expect(items.size).toBe(0);
  });

  it("keeps one person's answers away from the next person on a shared phone", async () => {
    const { kv } = fakeKeychain();
    await unsentStore("staff-1", kv).keep("r1", { location: "Hall" });
    const other = unsentStore("staff-2", kv);
    expect(await other.reportIds()).toEqual([]);
    expect(await other.read("r1")).toBeNull();
  });

  it("drops answers kept longer than a week", async () => {
    const { items, kv } = fakeKeychain();
    let now = Date.parse("2026-12-01T03:00:00Z");
    const store = unsentStore("staff-1", kv, () => now);
    await store.keep("r1", { location: "Hall" });
    now += KEEP_MS - 60_000;
    expect(await store.read("r1")).toEqual({ location: "Hall" });
    now += 120_000;
    expect(await store.reportIds()).toEqual([]);
    expect(items.size).toBe(0);
  });

  it("drops a half written report instead of sending part of it", async () => {
    const { items, kv } = fakeKeychain();
    const store = unsentStore("staff-1", kv);
    await store.keep("r1", { description: "z".repeat(1200) });
    items.delete("aideiq.unsent.staff-1.r1.1");
    expect(await store.read("r1")).toBeNull();
    expect(await store.reportIds()).toEqual([]);
  });

  it("doesn't lose one report when two are kept at the same moment", async () => {
    const { kv } = fakeKeychain();
    const store = unsentStore("staff-1", kv);
    await Promise.all([store.keep("r1", { location: "Hall" }), store.keep("r2", { location: "Porch" })]);
    expect((await store.reportIds()).sort()).toEqual(["r1", "r2"]);
  });
});

describe("sendUnsent", () => {
  it("sends each report's answers and forgets them once the server has them", async () => {
    const { kv } = fakeKeychain();
    const store = unsentStore("staff-1", kv);
    await store.keep("r1", { location: "Hall", antecedent: null });
    await store.keep("r2", { called_911: false });
    const save = jest.fn().mockResolvedValue({});
    expect(await sendUnsent(save, store)).toEqual({ sent: 2, left: 0, rejected: 0 });
    expect(save).toHaveBeenCalledWith("r1", { location: "Hall", antecedent: null });
    expect(save).toHaveBeenCalledWith("r2", { called_911: false });
    expect(await store.reportIds()).toEqual([]);
  });

  it("keeps everything and stops trying while still offline", async () => {
    const { kv } = fakeKeychain();
    const store = unsentStore("staff-1", kv);
    await store.keep("r1", { location: "Hall" });
    await store.keep("r2", { location: "Porch" });
    const save = jest.fn().mockRejectedValue(offline());
    expect(await sendUnsent(save, store)).toEqual({ sent: 0, left: 2, rejected: 0 });
    expect(save).toHaveBeenCalledTimes(1);
    expect((await store.reportIds()).sort()).toEqual(["r1", "r2"]);
  });

  it("keeps answers when the session has ended, to send after signing in again", async () => {
    const { kv } = fakeKeychain();
    const store = unsentStore("staff-1", kv);
    await store.keep("r1", { location: "Hall" });
    const save = jest.fn().mockRejectedValue(new ApiError(401, "unauthorized", "Sign in again"));
    expect(await sendUnsent(save, store)).toEqual({ sent: 0, left: 1, rejected: 0 });
    expect(await store.read("r1")).toEqual({ location: "Hall" });
  });

  it("forgets answers for a report that was already sent or can't be found", async () => {
    const { kv } = fakeKeychain();
    const store = unsentStore("staff-1", kv);
    await store.keep("sent", { location: "Hall" });
    await store.keep("gone", { location: "Porch" });
    const save = jest.fn((id: string) =>
      Promise.reject(id === "sent" ? new ApiError(409, "not_editable", "Report is submitted") : new ApiError(404, "not_found", "Not found")),
    );
    expect(await sendUnsent(save, store)).toEqual({ sent: 0, left: 0, rejected: 0 });
    expect(await store.reportIds()).toEqual([]);
  });

  it("keeps rejected answers for staff to fix, and carries on with the rest", async () => {
    const { kv } = fakeKeychain();
    const store = unsentStore("staff-1", kv);
    await store.keep("bad", { incident_time: "25:99" });
    await store.keep("good", { location: "Hall" });
    const save = jest.fn((id: string) =>
      id === "bad" ? Promise.reject(new ApiError(400, "invalid_request", "Request did not pass validation")) : Promise.resolve({} as Report),
    );
    expect(await sendUnsent(save, store)).toEqual({ sent: 1, left: 0, rejected: 1 });
    expect(await store.reportIds()).toEqual(["bad"]);
  });
});
