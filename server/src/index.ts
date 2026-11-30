import "dotenv/config";
import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import { toNodeHandler } from "better-auth/node";
import { auth } from "./lib/auth.js";
import { runDbRoundTrip } from "./lib/db-roundtrip.js";
import { requireAuth, type AuthLocals } from "./lib/require-auth.js";

const app = express();
const port = Number(process.env.PORT ?? 3000);
const clientOrigin = process.env.CLIENT_ORIGIN ?? "http://localhost:5173";

// credentials: true lets the browser send the session cookie cross-origin.
app.use(cors({ origin: clientOrigin, credentials: true }));

// Better Auth endpoints (sign-in, sign-out, get-session, ...). Must be mounted
// before express.json(), which would otherwise consume the request body.
app.all("/api/auth/*splat", toNodeHandler(auth));

app.use(express.json());

// Simple endpoint the client calls to show the server is up.
app.get("/api/health", (_req: Request, res: Response) => {
  res.json({
    status: "ok",
    message: "Hello from the Helpdesk server",
    time: new Date().toISOString(),
  });
});

// Writes a synthetic ticket through Prisma and reads it back.
app.post("/api/db-check", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await runDbRoundTrip());
  } catch (error) {
    next(error);
  }
});

// The signed-in user. Example of a protected route.
app.get("/api/me", requireAuth, (_req: Request, res: Response<unknown, AuthLocals>) => {
  const { id, email, name, role } = res.locals.auth.user;
  res.json({ user: { id, email, name, role } });
});

// Consistent JSON error responses.
app.use((_req: Request, res: Response) => {
  res.status(404).json({ error: "Not found" });
});

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error(error);
  res.status(500).json({ error: "Internal server error" });
});

app.listen(port, () => {
  console.log(`Server listening on http://localhost:${port}`);
});
