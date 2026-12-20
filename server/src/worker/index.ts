// The outbox worker: a separate process (npm run worker) that sends queued
// replies through the mail provider. MAIL_MODE=mock sends nothing to the network.
import { env, loadedEnvFile } from "../lib/env.js";
import { databaseName, prisma } from "../lib/prisma.js";
import { createMailProvider } from "../mail/provider.js";
import { recoverInterrupted, runOnce } from "./outbox-worker.js";

const pollMs = Number(process.env.WORKER_POLL_MS ?? 2000);
// A claim older than this is treated as interrupted even while running.
const staleMs = Number(process.env.WORKER_STALE_MS ?? 5 * 60_000);
const log = (line: Record<string, unknown>) =>
  console.log(JSON.stringify({ component: "worker", at: new Date().toISOString(), ...line }));

let stopping = false;

async function main() {
  const provider = createMailProvider(env.mailMode);
  log({ event: "start", mailMode: provider.name, database: databaseName(), envFile: loadedEnvFile, pollMs });

  // Items left SENDING by a previous run (crash, kill) become UNKNOWN, not resent.
  await recoverInterrupted(0, log);

  while (!stopping) {
    try {
      await recoverInterrupted(staleMs, log);
      await runOnce(provider, { log });
    } catch (error) {
      log({ event: "error", error: error instanceof Error ? error.message : String(error) });
    }
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
  await prisma.$disconnect();
  log({ event: "stopped" });
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    stopping = true;
  });
}

main().catch((error: unknown) => {
  log({ event: "fatal", error: error instanceof Error ? error.message : String(error) });
  process.exit(1);
});
