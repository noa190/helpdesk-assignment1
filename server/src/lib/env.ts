// Loads environment variables before anything else reads them.
// ENV_FILE picks the file (default .env); the test services use .env.test,
// so they never touch the development database by accident.
import { config } from "dotenv";

const envFile = process.env.ENV_FILE ?? ".env";
config({ path: envFile, quiet: true });

export const loadedEnvFile = envFile;

function list(value: string | undefined, fallback: string): string[] {
  return (value ?? fallback)
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

export const env = {
  port: Number(process.env.PORT ?? 3000),
  /** Browser origins allowed by CORS and by the Origin check on write requests. */
  clientOrigins: list(process.env.CLIENT_ORIGIN, "http://localhost:5173"),
  mailMode: process.env.MAIL_MODE ?? "mock",
  aiMode: process.env.AI_MODE ?? "mock",
  supportEmail: process.env.SUPPORT_EMAIL ?? "support@helpdesk.local",
  aiTimeoutMs: Number(process.env.AI_TIMEOUT_MS ?? 5000),
  aiMaxInputChars: Number(process.env.AI_MAX_INPUT_CHARS ?? 12000),
};
