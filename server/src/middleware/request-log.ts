import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import type { LogContext } from "./auth.js";

/**
 * Gives each request an id (returned in X-Request-Id) and writes one JSON log
 * line when it finishes: request id, method, route, status, duration, user,
 * ticket and action. Bodies, cookies and headers are never logged.
 * These are technical logs; business activity goes to AuditEvent.
 */
export function requestLog(req: Request, res: Response<unknown, { requestId: string; log: LogContext }>, next: NextFunction) {
  const started = process.hrtime.bigint();
  const requestId = randomUUID();
  res.locals.requestId = requestId;
  res.locals.log = {};
  res.setHeader("X-Request-Id", requestId);
  res.on("finish", () => {
    if (process.env.LOG_REQUESTS === "false") return;
    const durationMs = Number(process.hrtime.bigint() - started) / 1e6;
    const line = {
      level: res.statusCode >= 500 ? "error" : "info",
      requestId,
      method: req.method,
      // Path only: query strings may contain search text typed by agents.
      path: req.path,
      status: res.statusCode,
      durationMs: Math.round(durationMs),
      ...res.locals.log,
      result: res.statusCode < 400 ? "ok" : "error",
    };
    console.log(JSON.stringify(line));
  });
  next();
}
