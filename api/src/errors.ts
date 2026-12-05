import type { ErrorRequestHandler } from "express";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = () => new HttpError(404, "not_found", "Not found");
export const forbidden = (message = "Not allowed") => new HttpError(403, "forbidden", message);

// Logs only the error type, route and status. Never the request body or report contents,
// because those can carry client information.
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
    return;
  }
  if (err?.type === "entity.too.large") {
    res.status(413).json({ error: { code: "too_large", message: "That recording is too long. Keep it under ten minutes." } });
    return;
  }
  if (err?.type === "entity.parse.failed") {
    res.status(400).json({ error: { code: "bad_json", message: "Request body is not valid JSON" } });
    return;
  }
  console.error(`[error] ${req.method} ${req.route?.path ?? req.path} ${err?.name ?? "Error"}: ${err?.code ?? ""}`);
  res.status(500).json({ error: { code: "internal", message: "Something went wrong" } });
};
