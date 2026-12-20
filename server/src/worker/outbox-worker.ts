import { prisma } from "../lib/prisma.js";
import { recordAudit, SYSTEM } from "../services/audit.js";
import type { MailProvider, SendResult } from "../mail/provider.js";

export type WorkerOptions = {
  /** How long one send may take before its result counts as unknown. */
  sendTimeoutMs?: number;
  /** Wait before retrying a definite failure: base * 2^(attempt-1). */
  retryBaseMs?: number;
  log?: (line: Record<string, unknown>) => void;
};

const defaultLog = (line: Record<string, unknown>) =>
  console.log(JSON.stringify({ component: "worker", at: new Date().toISOString(), ...line }));

class SendTimeout extends Error {}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new SendTimeout(`No answer from the mail provider within ${ms} ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/**
 * Crash recovery. An item still SENDING was claimed by a worker that stopped
 * before it saved the result, so the email may or may not have been delivered.
 * It becomes UNKNOWN and is never resent automatically; an admin decides
 * (GET /api/outbox/problems, POST /api/outbox/:id/retry).
 */
export async function recoverInterrupted(olderThanMs: number, log = defaultLog): Promise<number> {
  const cutoff = new Date(Date.now() - olderThanMs);
  const stuck = await prisma.outbox.findMany({
    where: { status: "SENDING", lockedAt: { lte: cutoff } },
    select: { id: true, messageId: true, message: { select: { ticketId: true } } },
  });
  for (const item of stuck) {
    await prisma.$transaction(async (tx) => {
      const changed = await tx.outbox.updateMany({
        where: { id: item.id, status: "SENDING" },
        data: { status: "UNKNOWN", lockedAt: null, lastError: "Worker stopped while sending; delivery unknown" },
      });
      if (changed.count !== 1) return;
      await tx.message.update({ where: { id: item.messageId }, data: { status: "UNKNOWN" } });
      await recordAudit(tx, "REPLY_UNKNOWN", SYSTEM, item.message.ticketId, {
        outboxId: item.id,
        reason: "worker_interrupted",
      });
    });
    log({ event: "recovered_unknown", outboxId: item.id });
  }
  return stuck.length;
}

/** Atomically claims the next due PENDING item (safe with several workers). */
async function claimNext(): Promise<number | null> {
  const rows = await prisma.$queryRaw<{ id: number }[]>`
    UPDATE "Outbox" SET status = 'SENDING', "lockedAt" = now(), attempts = attempts + 1, "updatedAt" = now()
    WHERE id = (
      SELECT id FROM "Outbox"
      WHERE status = 'PENDING' AND "nextAttemptAt" <= now()
      ORDER BY id
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    RETURNING id`;
  return rows[0]?.id ?? null;
}

export async function processItem(id: number, provider: MailProvider, options: WorkerOptions = {}) {
  const log = options.log ?? defaultLog;
  const item = await prisma.outbox.findUniqueOrThrow({ where: { id }, include: { message: true } });
  const started = Date.now();
  let result: SendResult | { status: "unknown"; error: string };
  try {
    result = await withTimeout(
      provider.send({
        outboxId: item.id,
        attempt: item.attempts,
        from: item.message.fromEmail,
        to: item.message.toEmail,
        subject: item.message.subject,
        text: item.message.bodyText,
        inReplyTo: item.message.inReplyTo,
        references: item.message.references,
      }),
      options.sendTimeoutMs ?? Number(process.env.MAIL_TIMEOUT_MS ?? 10_000),
    );
  } catch (error) {
    result = { status: "unknown", error: error instanceof Error ? error.message : "Unknown send error" };
  }
  const ticketId = item.message.ticketId;
  const durationMs = Date.now() - started;

  if (result.status === "sent") {
    const providerMessageId = result.providerMessageId;
    await prisma.$transaction(async (tx) => {
      await tx.outbox.update({
        where: { id },
        data: { status: "SENT", providerMessageId, sentAt: new Date(), lockedAt: null, lastError: null },
      });
      // The provider's Message-ID is stored so customer replies can be threaded.
      await tx.message.update({
        where: { id: item.messageId },
        data: { status: "SENT", provider: provider.name, externalMessageId: providerMessageId },
      });
      await recordAudit(tx, "REPLY_SENT", SYSTEM, ticketId, { outboxId: id, messageId: item.messageId });
    });
    log({ event: "sent", outboxId: id, ticketId, attempt: item.attempts, durationMs, result: "sent" });
    return "SENT" as const;
  }

  if (result.status === "failed") {
    const final = item.attempts >= item.maxAttempts;
    const delay = (options.retryBaseMs ?? Number(process.env.MAIL_RETRY_BASE_MS ?? 5_000)) * 2 ** (item.attempts - 1);
    await prisma.$transaction(async (tx) => {
      await tx.outbox.update({
        where: { id },
        data: final
          ? { status: "FAILED", lastError: result.error, lockedAt: null }
          : { status: "PENDING", lastError: result.error, lockedAt: null, nextAttemptAt: new Date(Date.now() + delay) },
      });
      if (final) await tx.message.update({ where: { id: item.messageId }, data: { status: "FAILED" } });
      await recordAudit(tx, final ? "REPLY_FAILED" : "REPLY_RETRY_SCHEDULED", SYSTEM, ticketId, {
        outboxId: id,
        attempt: item.attempts,
      });
    });
    log({ event: final ? "failed" : "retry_scheduled", outboxId: id, ticketId, attempt: item.attempts, durationMs, result: "failed" });
    return final ? ("FAILED" as const) : ("PENDING" as const);
  }

  // Unknown: the provider may have delivered it. Never resend automatically.
  await prisma.$transaction(async (tx) => {
    await tx.outbox.update({ where: { id }, data: { status: "UNKNOWN", lastError: result.error, lockedAt: null } });
    await tx.message.update({ where: { id: item.messageId }, data: { status: "UNKNOWN" } });
    await recordAudit(tx, "REPLY_UNKNOWN", SYSTEM, ticketId, { outboxId: id, attempt: item.attempts });
  });
  log({ event: "unknown", outboxId: id, ticketId, attempt: item.attempts, durationMs, result: "unknown" });
  return "UNKNOWN" as const;
}

/** Sends every due item once. Returns how many items were processed. */
export async function runOnce(provider: MailProvider, options: WorkerOptions = {}): Promise<number> {
  let processed = 0;
  for (;;) {
    const id = await claimNext();
    if (id === null) return processed;
    await processItem(id, provider, options);
    processed += 1;
  }
}
