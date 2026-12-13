import { ApiError, type Api } from "../api/client";
import type { ReportFields } from "../api/types";
import { deviceStore, type KeyValue } from "../auth/storage";

// Answers staff changed that the server hasn't taken yet, kept on the device so a lost signal on a
// night shift doesn't lose them. They are stored as the same changes a save sends (null clears an
// answer), under the person signed in, so on a shared house phone one person's answers are never
// shown to or sent as someone else.

export type Changes = Record<string, unknown>;
type Index = Record<string, { parts: number; at: number }>;

const PREFIX = "aideiq.unsent";
// The keychain may refuse a value over 2048 bytes, and a long account of what happened is more than
// that, so each report is kept in parts. 500 characters fit even if every one takes four bytes.
const PART = 500;
// Unsent answers this old are dropped rather than left on the phone for good. Reports are due within
// a day, so a week covers a long outage without client details lingering.
export const KEEP_MS = 7 * 24 * 60 * 60_000;

export function split(text: string, size = PART): string[] {
  const parts: string[] = [];
  // Array.from walks whole characters, so an emoji is never cut in half across two parts.
  const chars = Array.from(text);
  for (let i = 0; i < chars.length; i += size) parts.push(chars.slice(i, i + size).join(""));
  return parts.length ? parts : [""];
}

// The report as staff last left it: the server's answers with the unsent changes on top.
export function overlay(server: ReportFields, changes: Changes): ReportFields {
  const out: Record<string, unknown> = { ...server };
  for (const [k, v] of Object.entries(changes)) {
    if (v === null) delete out[k];
    else out[k] = v;
  }
  return out as ReportFields;
}

// The report screen and the reports list both write here, so one change finishes before the next
// starts. Otherwise two writers could each read the index and one would undo the other.
let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(work);
  queue = next.catch(() => undefined);
  return next;
}

export function unsentStore(userId: string, kv: KeyValue = deviceStore, now: () => number = Date.now) {
  const indexKey = `${PREFIX}.${userId}`;
  const partKey = (reportId: string, n: number) => `${PREFIX}.${userId}.${reportId}.${n}`;

  const readIndex = async (): Promise<Index> => {
    try {
      return JSON.parse((await kv.get(indexKey)) ?? "{}") as Index;
    } catch {
      return {};
    }
  };
  const writeIndex = (index: Index) => (Object.keys(index).length ? kv.set(indexKey, JSON.stringify(index)) : kv.remove(indexKey));

  const drop = async (index: Index, reportId: string) => {
    const entry = index[reportId];
    if (!entry) return;
    for (let n = 0; n < entry.parts; n++) await kv.remove(partKey(reportId, n));
    delete index[reportId];
  };

  const forget = (reportId: string) =>
    inTurn(async () => {
      const index = await readIndex();
      if (!index[reportId]) return;
      await drop(index, reportId);
      await writeIndex(index);
    });

  return {
    // Replaces whatever was kept for this report. Nothing to keep forgets it.
    keep: (reportId: string, changes: Changes) =>
      inTurn(async () => {
        const index = await readIndex();
        const old = index[reportId]?.parts ?? 0;
        if (Object.keys(changes).length === 0) {
          await drop(index, reportId);
        } else {
          const parts = split(JSON.stringify(changes));
          for (let n = 0; n < parts.length; n++) await kv.set(partKey(reportId, n), parts[n]);
          for (let n = parts.length; n < old; n++) await kv.remove(partKey(reportId, n));
          index[reportId] = { parts: parts.length, at: now() };
        }
        await writeIndex(index);
      }),

    read: (reportId: string) =>
      inTurn(async (): Promise<Changes | null> => {
        const index = await readIndex();
        const entry = index[reportId];
        if (!entry) return null;
        try {
          if (now() - entry.at > KEEP_MS) throw new Error("too old");
          const parts: string[] = [];
          for (let n = 0; n < entry.parts; n++) {
            const part = await kv.get(partKey(reportId, n));
            if (part === null) throw new Error("part missing");
            parts.push(part);
          }
          return JSON.parse(parts.join("")) as Changes;
        } catch {
          // Too old, or only half written when the app was closed: neither can be trusted.
          await drop(index, reportId);
          await writeIndex(index);
          return null;
        }
      }),

    forget,

    reportIds: () =>
      inTurn(async () => {
        const index = await readIndex();
        const stale = Object.keys(index).filter((id) => now() - index[id].at > KEEP_MS);
        for (const id of stale) await drop(index, id);
        if (stale.length) await writeIndex(index);
        return Object.keys(index);
      }),
  };
}
export type UnsentStore = ReturnType<typeof unsentStore>;

// The server will never take these, so keeping them would only retry forever: the report is gone,
// not ours to see, or already sent and locked.
export function hopeless(e: unknown): boolean {
  return e instanceof ApiError && (e.status === 404 || e.code === "not_editable");
}

// Sends every report's unsent answers. Stops at the first failure that suggests the connection or
// the session is the problem, since the rest would fail the same way, and counts those as left.
// Answers the server rejected stay on the device but aren't counted, since waiting won't help:
// staff see why when they open that report.
export async function sendUnsent(save: Api["save"], store: UnsentStore): Promise<{ sent: number; left: number; rejected: number }> {
  const ids = await store.reportIds();
  let sent = 0;
  let left = 0;
  let rejected = 0;
  for (let i = 0; i < ids.length; i++) {
    const changes = await store.read(ids[i]);
    if (!changes) continue;
    try {
      await save(ids[i], changes as ReportFields);
      await store.forget(ids[i]);
      sent++;
    } catch (e) {
      if (hopeless(e)) {
        await store.forget(ids[i]);
      } else if (e instanceof ApiError && e.status === 400) {
        rejected++;
      } else {
        left += ids.length - i;
        break;
      }
    }
  }
  return { sent, left, rejected };
}
