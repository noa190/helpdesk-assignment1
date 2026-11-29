import "dotenv/config";
import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import { runDbRoundTrip } from "./lib/db-roundtrip.js";

const app = express();
const port = Number(process.env.PORT ?? 3000);
const clientOrigin = process.env.CLIENT_ORIGIN ?? "http://localhost:5173";

app.use(cors({ origin: clientOrigin }));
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
