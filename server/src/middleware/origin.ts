import type { NextFunction, Request, Response } from "express";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF protection for the app's own API. Every write request (POST, PUT,
 * PATCH, DELETE) must come from an allowed browser origin. Browsers always
 * send Origin on cross-origin and on non-GET requests, and a page cannot fake
 * it, so a form or script on another site is rejected with 403. Requests
 * without an Origin header (curl, other servers) are rejected too.
 * Better Auth checks /api/auth/* itself against trustedOrigins.
 */
export function requireTrustedOrigin(allowed: string[]) {
  const origins = new Set(allowed);
  return (req: Request, res: Response, next: NextFunction) => {
    if (SAFE_METHODS.has(req.method)) {
      next();
      return;
    }
    const origin = req.get("origin");
    if (!origin || !origins.has(origin)) {
      res.status(403).json({ error: "Origin not allowed", code: "bad_origin" });
      return;
    }
    next();
  };
}

/** Write requests must send JSON, which a plain HTML form cannot do. */
export function requireJsonBody(req: Request, res: Response, next: NextFunction) {
  const hasBody = Number(req.get("content-length") ?? 0) > 0 || req.get("transfer-encoding");
  if (!SAFE_METHODS.has(req.method) && hasBody && !req.is("application/json")) {
    res.status(415).json({ error: "Send JSON (Content-Type: application/json)", code: "unsupported_media_type" });
    return;
  }
  next();
}
