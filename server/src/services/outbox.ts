import { prisma } from "../lib/prisma.js";
import { conflict, notFound } from "../lib/errors.js";
import { recordAudit, userActor } from "./audit.js";

/** Admin view: outbox items that failed or whose result is unknown. */
export function listProblems() {
  return prisma.outbox.findMany({
    where: { status: { in: ["FAILED", "UNKNOWN"] } },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      status: true,
      attempts: true,
      lastError: true,
      createdAt: true,
      updatedAt: true,
      message: { select: { id: true, ticketId: true, toEmail: true, subject: true } },
    },
  });
}

/**
 * An admin's explicit decision to send again. For UNKNOWN items the email may
 * already have reached the customer, so the UI warns before calling this.
 */
export async function retry(id: number, adminId: number) {
  return prisma.$transaction(async (tx) => {
    const item = await tx.outbox.findUnique({ where: { id }, include: { message: { select: { ticketId: true } } } });
    if (!item) throw notFound("Outbox item not found");
    if (item.status !== "FAILED" && item.status !== "UNKNOWN") {
      throw conflict(`Only FAILED or UNKNOWN items can be retried (this one is ${item.status}).`, "not_retryable");
    }
    const updated = await tx.outbox.update({
      where: { id },
      data: { status: "PENDING", nextAttemptAt: new Date(), maxAttempts: item.attempts + 1, lockedAt: null },
    });
    await tx.message.update({ where: { id: item.messageId }, data: { status: "QUEUED" } });
    await recordAudit(tx, "REPLY_RETRY_REQUESTED", userActor(adminId), item.message.ticketId, {
      outboxId: id,
      previousStatus: item.status,
    });
    return updated;
  });
}
