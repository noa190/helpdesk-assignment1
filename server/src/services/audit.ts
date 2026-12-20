import type { Prisma } from "../generated/prisma/client.js";

export type Tx = Prisma.TransactionClient;

/** Who performed an action: a staff user or the system (ingestion, worker, seed). */
export type Actor = { type: "USER"; userId: number } | { type: "SYSTEM" };

export const SYSTEM: Actor = { type: "SYSTEM" };
export const userActor = (userId: number): Actor => ({ type: "USER", userId });

/**
 * Business audit actions. Details hold ids and old/new values only, never
 * message bodies, passwords or tokens.
 */
export type AuditAction =
  | "TICKET_CREATED"
  | "MESSAGE_RECEIVED"
  | "STATUS_CHANGED"
  | "CATEGORY_CHANGED"
  | "DRAFT_CREATED"
  | "REPLY_APPROVED"
  | "REPLY_SENT"
  | "REPLY_RETRY_SCHEDULED"
  | "REPLY_FAILED"
  | "REPLY_UNKNOWN"
  | "REPLY_RETRY_REQUESTED"
  | "USER_CREATED"
  | "USER_UPDATED"
  | "USER_DELETED";

export async function recordAudit(
  tx: Tx,
  action: AuditAction,
  actor: Actor,
  ticketId: number | null,
  details?: Prisma.InputJsonObject,
) {
  return tx.auditEvent.create({
    data: {
      action,
      ticketId,
      actorType: actor.type,
      actorId: actor.type === "USER" ? actor.userId : null,
      details,
    },
  });
}
