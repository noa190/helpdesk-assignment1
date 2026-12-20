import { env } from "./lib/env.js";
import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import { toNodeHandler } from "better-auth/node";
import { auth } from "./lib/auth.js";
import { HttpError } from "./lib/errors.js";
import { runDbRoundTrip } from "./lib/db-roundtrip.js";
import { requireAuth, type AuthedResponse } from "./middleware/auth.js";
import { requireJsonBody, requireTrustedOrigin } from "./middleware/origin.js";
import { requestLog } from "./middleware/request-log.js";
import { ticketRoutes } from "./routes/tickets.js";
import { adminRoutes } from "./routes/admin.js";
import { AiService, createAIProvider } from "./ai/service.js";
import type { AIProvider } from "./ai/provider.js";

export type AppOptions = { aiProvider?: AIProvider };

export function createApp(options: AppOptions = {}) {
  const ai = new AiService(options.aiProvider ?? createAIProvider());
  const app = express();
  app.disable("x-powered-by");

  app.use(requestLog);
  // credentials: true lets the browser send the session cookie cross-origin.
  app.use(cors({ origin: env.clientOrigins, credentials: true }));
  // CSRF: write requests only from the client's own origin (auth routes included).
  app.use("/api", requireTrustedOrigin(env.clientOrigins));

  // Better Auth endpoints (sign-in, sign-out, get-session, ...). Must be mounted
  // before express.json(), which would otherwise consume the request body.
  app.all("/api/auth/*splat", toNodeHandler(auth));

  app.use(requireJsonBody);
  app.use(express.json({ limit: "200kb" }));

  // Public: shows the server is up.
  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ status: "ok", message: "Hello from the Helpdesk server", time: new Date().toISOString() });
  });

  // Everything below needs a signed-in user (401 otherwise).
  app.use("/api", requireAuth);

  app.get("/api/me", (_req: Request, res: AuthedResponse) => {
    const { id, email, name, role } = res.locals.auth.user;
    res.json({ user: { id, email, name, role } });
  });

  // Tells the UI to label mock modes.
  app.get("/api/config", (_req: Request, res: Response) => {
    res.json({ aiMode: ai.mode, mailMode: env.mailMode });
  });

  // Assignment 1 check: writes a synthetic ticket in a transaction, reads it back, rolls back.
  app.post("/api/db-check", async (_req: Request, res: Response) => {
    res.json(await runDbRoundTrip());
  });

  app.use("/api", ticketRoutes(ai));
  app.use("/api", adminRoutes());

  // Consistent JSON error responses: { error, code, details? }.
  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: "Not found", code: "not_found" });
  });

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof HttpError) {
      res.status(error.status).json({ error: error.message, code: error.code, details: error.details });
      return;
    }
    const type = (error as { type?: string } | null)?.type;
    if (type === "entity.parse.failed") {
      res.status(400).json({ error: "Malformed JSON", code: "bad_request" });
      return;
    }
    if (type === "entity.too.large") {
      res.status(413).json({ error: "Request body too large", code: "too_large" });
      return;
    }
    console.error(JSON.stringify({ level: "error", requestId: res.locals.requestId, error: error instanceof Error ? error.message : String(error) }));
    res.status(500).json({ error: "Internal server error", code: "internal" });
  });

  return app;
}
