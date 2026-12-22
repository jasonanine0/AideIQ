import { randomUUID } from "node:crypto";
import type { Request, RequestHandler } from "express";

// One JSON object per line, so Azure's log tools can filter by any field without parsing text.
//
// What goes in a log line is limited on purpose. Fields are plain values only, never objects,
// so nobody can pass a whole request body or report by accident. Callers name what happened
// (an event, a status, an error's name or code) and never pass anything a person typed or said:
// report answers, transcripts, notes, names, emails and passwords stay out. test/log.test.ts
// drives every kind of report request and checks that none of it reaches the log.

export type LogLevel = "info" | "warn" | "error";
export type LogFields = Record<string, string | number | boolean | null | undefined>;

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
    }
  }
}

let write: (line: string) => void = (line) => void process.stdout.write(`${line}\n`);

// Lets tests read the log instead of the terminal. Returns the writer it replaced.
export function setLogWriter(next: (line: string) => void) {
  const previous = write;
  write = next;
  return previous;
}

export function log(level: LogLevel, event: string, fields: LogFields = {}) {
  // undefined is left out by JSON.stringify, so fields that don't apply simply don't appear.
  write(JSON.stringify({ time: new Date().toISOString(), level, event, ...fields }));
}

// Names and codes like TypeError, ECONNRESET or Postgres's 23505. Anything else is left out,
// since an error made elsewhere can put any text in its name or code.
export function codeLike(value: unknown): string | undefined {
  const text = typeof value === "number" ? String(value) : value;
  return typeof text === "string" && /^[A-Za-z0-9_.-]{1,40}$/.test(text) ? text : undefined;
}

export const errorName = (err: unknown) => codeLike((err as { name?: unknown } | null)?.name) ?? "Error";

// An id from Azure's front end or another service is kept so one request can be followed
// across them, but only if it looks like an id. Anything else could be used to write text into
// the log, so it is replaced.
const PASSED_ID = /^[A-Za-z0-9_.:-]{8,64}$/;

// The route as written in the code, such as /reports/:id/submit, never the address asked for.
// The address carries ids, which would split one route into thousands of lines to search, a
// query string, and for a path nothing matched, whatever was typed. When an error leaves a router, Express has already forgotten where it was mounted, so
// the mount is worked out from the address by dropping as many parts as the route has.
export function routeOf(req: Request): string | null {
  const path = req.route?.path;
  if (typeof path !== "string") return null;
  let base = req.baseUrl;
  if (!base) {
    const asked = req.originalUrl.split("?")[0]!.split("/").filter(Boolean);
    const own = path.split("/").filter(Boolean).length;
    base = asked.length >= own ? `/${asked.slice(0, asked.length - own).join("/")}` : "";
  }
  const joined = `${base}${path}`.replace(/\/+/g, "/");
  return joined.length > 1 ? joined.replace(/\/$/, "") : joined;
}

// Gives each request an id, sends it back in X-Request-Id so staff can quote it when something
// goes wrong, and writes one line when the response has gone: method, route, status, time taken
// and who asked. Never the body, the query string or the response.
export const requestLog: RequestHandler = (req, res, next) => {
  const passed = req.get("x-request-id");
  const requestId = passed && PASSED_ID.test(passed) ? passed : randomUUID();
  req.requestId = requestId;
  res.set("X-Request-Id", requestId);
  const started = process.hrtime.bigint();
  res.on("finish", () => {
    log(res.statusCode >= 500 ? "error" : "info", "request", {
      request_id: requestId,
      method: req.method,
      route: routeOf(req),
      status: res.statusCode,
      ms: Number((process.hrtime.bigint() - started) / 1_000_000n),
      user_id: req.user?.id,
      role: req.user?.role,
    });
  });
  next();
};
