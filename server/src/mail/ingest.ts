import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { isUniqueViolation, parseInput } from "../lib/errors.js";
import { recordAudit, SYSTEM, type Tx } from "../services/audit.js";

/**
 * A provider-neutral inbound email. Input adapters (fixtures today, a
 * SendGrid/Mailgun webhook later) turn their payloads into this shape.
 */
export const inboundEmailSchema = z.object({
  provider: z.string().trim().min(1).max(50),
  /** Message-ID header. Required: it is how duplicates and replies are found. */
  externalMessageId: z.string().trim().min(3).max(998),
  fromEmail: z.email().max(320).transform((v) => v.toLowerCase()),
  fromName: z.string().trim().max(200).optional(),
  toEmail: z.email().max(320).transform((v) => v.toLowerCase()),
  subject: z.string().trim().max(998).transform((v) => v || "(no subject)"),
  text: z.string().max(100_000),
  inReplyTo: z.string().trim().max(998).optional(),
  references: z.array(z.string().trim().max(998)).max(100).default([]),
});

export type InboundEmail = z.input<typeof inboundEmailSchema>;

export type IngestResult =
  | { result: "created"; ticketId: number; messageId: number; parentTicketId: number | null; reason: string }
  | { result: "appended"; ticketId: number; messageId: number }
  | { result: "duplicate"; ticketId: number; messageId: number };

async function findDuplicate(provider: string, externalMessageId: string) {
  return prisma.message.findUnique({
    where: { provider_externalMessageId: { provider, externalMessageId } },
    select: { id: true, ticketId: true },
  });
}

/**
 * Stores one inbound email. Everything happens in one transaction: either the
 * ticket (when new), the message and the audit event are all written, or none.
 *
 * Threading: the email joins an existing ticket only when its In-Reply-To or
 * References header names a message we know AND the sender is that ticket's
 * customer. A matching subject alone is never enough.
 * - Known thread, ticket not closed: the message is appended; status is unchanged.
 * - Known thread, ticket closed: a new OPEN ticket is created with parentTicketId.
 * - Sender does not match the thread's customer: a separate new ticket is created,
 *   so a stranger cannot inject messages into someone else's conversation.
 *
 * The (provider, externalMessageId) unique index makes repeated or parallel
 * ingestion of the same email store it once; the losing transaction rolls back.
 */
export async function ingestInbound(input: InboundEmail): Promise<IngestResult> {
  const email = parseInput(inboundEmailSchema, input);

  const existing = await findDuplicate(email.provider, email.externalMessageId);
  if (existing) return { result: "duplicate", ticketId: existing.ticketId, messageId: existing.id };

  const threadIds = [email.inReplyTo, ...email.references].filter((v): v is string => Boolean(v));

  try {
    return await prisma.$transaction(async (tx) => {
      const known = threadIds.length
        ? await tx.message.findFirst({
            where: { externalMessageId: { in: threadIds } },
            orderBy: { createdAt: "desc" },
            select: { ticket: { select: { id: true, status: true, customerEmail: true } } },
          })
        : null;
      const thread = known?.ticket ?? null;
      const senderMatches = thread !== null && thread.customerEmail.toLowerCase() === email.fromEmail;

      if (thread && senderMatches && thread.status !== "CLOSED") {
        const message = await createInboundMessage(tx, thread.id, email);
        // Touch updatedAt so the ticket moves to the top of the list. Status and version stay.
        await tx.ticket.update({ where: { id: thread.id }, data: { updatedAt: new Date() } });
        await recordAudit(tx, "MESSAGE_RECEIVED", SYSTEM, thread.id, { messageId: message.id });
        return { result: "appended" as const, ticketId: thread.id, messageId: message.id };
      }

      let reason = "new_thread";
      let parentTicketId: number | null = null;
      if (thread && senderMatches) {
        reason = "reply_to_closed_ticket";
        parentTicketId = thread.id;
      } else if (thread) {
        reason = "sender_mismatch";
      }

      const ticket = await tx.ticket.create({
        data: {
          subject: email.subject,
          customerEmail: email.fromEmail,
          customerName: email.fromName,
          status: "OPEN",
          category: "GENERAL_QUESTION",
          parentTicketId,
        },
      });
      const message = await createInboundMessage(tx, ticket.id, email);
      await recordAudit(tx, "TICKET_CREATED", SYSTEM, ticket.id, {
        messageId: message.id,
        reason,
        ...(parentTicketId ? { parentTicketId } : {}),
        ...(reason === "sender_mismatch" && thread ? { referencedTicketId: thread.id } : {}),
      });
      return { result: "created" as const, ticketId: ticket.id, messageId: message.id, parentTicketId, reason };
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      // Another ingestion of the same email committed first.
      const winner = await findDuplicate(email.provider, email.externalMessageId);
      if (winner) return { result: "duplicate", ticketId: winner.ticketId, messageId: winner.id };
    }
    throw error;
  }
}

function createInboundMessage(tx: Tx, ticketId: number, email: z.output<typeof inboundEmailSchema>) {
  return tx.message.create({
    data: {
      ticketId,
      direction: "INBOUND",
      status: "RECEIVED",
      fromEmail: email.fromEmail,
      toEmail: email.toEmail,
      subject: email.subject,
      bodyText: email.text,
      provider: email.provider,
      externalMessageId: email.externalMessageId,
      inReplyTo: email.inReplyTo,
      references: email.references,
    },
  });
}
