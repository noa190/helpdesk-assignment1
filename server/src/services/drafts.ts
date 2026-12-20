import { createHash } from "node:crypto";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { env } from "../lib/env.js";
import { conflict, notFound } from "../lib/errors.js";
import { recordAudit, userActor } from "./audit.js";

export const MAX_DRAFT_LENGTH = 20_000;

export const saveDraftSchema = z
  .object({
    body: z.string().max(MAX_DRAFT_LENGTH),
    /** Version of the draft being edited; leave out when starting a new draft. */
    version: z.number().int().positive().optional(),
  })
  .strict();

export const approveDraftSchema = z
  .object({
    /** Generated once by the client per approval; a retry or double click reuses it. */
    idempotencyKey: z.string().trim().min(8).max(200),
    version: z.number().int().positive(),
    /** The exact text the agent saw and approved. */
    body: z.string().trim().min(1).max(MAX_DRAFT_LENGTH),
  })
  .strict();

function payloadHash(draftId: number, body: string) {
  return createHash("sha256").update(`${draftId}\n${body}`).digest("hex");
}

/** Creates the ticket's draft or updates it. Saving never sends anything. */
export async function saveDraft(ticketId: number, input: z.output<typeof saveDraftSchema>, userId: number) {
  return prisma.$transaction(async (tx) => {
    const ticket = await tx.ticket.findUnique({ where: { id: ticketId }, select: { id: true, status: true } });
    if (!ticket) throw notFound("Ticket not found");
    if (ticket.status === "CLOSED") throw conflict("The ticket is closed.", "ticket_closed");

    const current = await tx.draft.findFirst({ where: { ticketId, status: "DRAFT" }, orderBy: { updatedAt: "desc" } });
    if (!current) {
      const draft = await tx.draft.create({
        data: { ticketId, body: input.body, createdById: userId, updatedById: userId },
      });
      await recordAudit(tx, "DRAFT_CREATED", userActor(userId), ticketId, { draftId: draft.id });
      return draft;
    }
    if (input.version !== undefined && input.version !== current.version) {
      throw conflict("The draft was changed by someone else. Reload it first.", "stale_version", {
        currentVersion: current.version,
      });
    }
    const updated = await tx.draft.updateMany({
      where: { id: current.id, version: current.version, status: "DRAFT" },
      data: { body: input.body, updatedById: userId, version: { increment: 1 } },
    });
    if (updated.count !== 1) throw conflict("The draft was changed by someone else.", "stale_version");
    return tx.draft.findUniqueOrThrow({ where: { id: current.id } });
  });
}

/**
 * Approves a draft: writes the outbound Message (QUEUED) and one Outbox row in
 * a single transaction. The recipient is the ticket's customer, decided here
 * on the server. The worker sends it later.
 *
 * Idempotency: the Outbox.idempotencyKey is unique. The draft row is locked
 * (FOR UPDATE), so two approvals of the same draft run one after the other;
 * the second sees the key and returns the first result. The same key with a
 * different draft or text is rejected with 409.
 */
export async function approveDraft(draftId: number, input: z.output<typeof approveDraftSchema>, userId: number) {
  const hash = payloadHash(draftId, input.body);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Draft" WHERE id = ${draftId} FOR UPDATE`;

    const previous = await tx.outbox.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (previous) {
      if (previous.payloadHash !== hash) {
        throw conflict("This approval key was already used for different content.", "idempotency_key_reused");
      }
      return { replayed: true, outbox: previous, messageId: previous.messageId };
    }

    const draft = await tx.draft.findUnique({
      where: { id: draftId },
      include: { ticket: true },
    });
    if (!draft) throw notFound("Draft not found");
    if (draft.status !== "DRAFT") throw conflict("The draft was already approved.", "draft_already_approved");
    if (draft.ticket.status === "CLOSED") throw conflict("The ticket is closed.", "ticket_closed");
    if (draft.version !== input.version || draft.body.trim() !== input.body) {
      throw conflict("The draft changed since you reviewed it. Review it again.", "stale_version", {
        currentVersion: draft.version,
      });
    }

    const lastInbound = await tx.message.findFirst({
      where: { ticketId: draft.ticketId, direction: "INBOUND" },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { externalMessageId: true, references: true },
    });
    const subject = /^re:/i.test(draft.ticket.subject) ? draft.ticket.subject : `Re: ${draft.ticket.subject}`;
    const references = lastInbound?.externalMessageId
      ? [...lastInbound.references, lastInbound.externalMessageId].slice(-20)
      : [];

    const message = await tx.message.create({
      data: {
        ticketId: draft.ticketId,
        direction: "OUTBOUND",
        status: "QUEUED",
        fromEmail: env.supportEmail,
        toEmail: draft.ticket.customerEmail,
        subject,
        bodyText: input.body,
        provider: env.mailMode,
        inReplyTo: lastInbound?.externalMessageId ?? undefined,
        references,
        authorId: userId,
      },
    });
    const outbox = await tx.outbox.create({
      data: { messageId: message.id, idempotencyKey: input.idempotencyKey, payloadHash: hash },
    });
    await tx.draft.update({
      where: { id: draftId },
      data: { status: "APPROVED", messageId: message.id, approvedAt: new Date(), updatedById: userId },
    });
    await tx.ticket.update({ where: { id: draft.ticketId }, data: { updatedAt: new Date() } });
    await recordAudit(tx, "REPLY_APPROVED", userActor(userId), draft.ticketId, {
      draftId,
      messageId: message.id,
      outboxId: outbox.id,
    });
    return { replayed: false, outbox, messageId: message.id };
  });
}
