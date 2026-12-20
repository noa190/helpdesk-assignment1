import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { conflict, HttpError, notFound } from "../lib/errors.js";
import type { Prisma, TicketCategory, TicketStatus } from "../generated/prisma/client.js";
import { recordAudit, type Actor } from "./audit.js";

export const STATUSES = ["OPEN", "RESOLVED", "CLOSED"] as const;
export const CATEGORIES = ["GENERAL_QUESTION", "TECHNICAL_QUESTION", "REFUND_REQUEST"] as const;

/** Allowed status changes. CLOSED is final. */
const TRANSITIONS: Record<TicketStatus, TicketStatus[]> = {
  OPEN: ["RESOLVED"],
  RESOLVED: ["OPEN", "CLOSED"],
  CLOSED: [],
};

export function canTransition(from: TicketStatus, to: TicketStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export const MAX_PAGE_SIZE = 50;

export const listQuerySchema = z.object({
  status: z.enum(STATUSES).optional(),
  category: z.enum(CATEGORIES).optional(),
  q: z.string().trim().max(200).optional(),
  sort: z.enum(["updated_desc", "updated_asc"]).default("updated_desc"),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(20),
});

export type ListQuery = z.output<typeof listQuerySchema>;

export async function listTickets(query: ListQuery) {
  const where: Prisma.TicketWhereInput = {};
  if (query.status) where.status = query.status;
  if (query.category) where.category = query.category;
  if (query.q) {
    where.OR = [
      { subject: { contains: query.q, mode: "insensitive" } },
      { customerEmail: { contains: query.q, mode: "insensitive" } },
    ];
  }
  const [total, items] = await prisma.$transaction([
    prisma.ticket.count({ where }),
    prisma.ticket.findMany({
      where,
      orderBy: [{ updatedAt: query.sort === "updated_asc" ? "asc" : "desc" }, { id: "desc" }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      select: {
        id: true,
        subject: true,
        customerEmail: true,
        customerName: true,
        status: true,
        category: true,
        version: true,
        parentTicketId: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { messages: true } },
      },
    }),
  ]);
  return {
    items: items.map(({ _count, ...ticket }) => ({ ...ticket, messageCount: _count.messages })),
    total,
    page: query.page,
    pageSize: query.pageSize,
    totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
  };
}

export async function getTicketDetail(id: number) {
  const ticket = await prisma.ticket.findUnique({
    where: { id },
    include: {
      messages: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          direction: true,
          status: true,
          fromEmail: true,
          toEmail: true,
          subject: true,
          bodyText: true,
          provider: true,
          externalMessageId: true,
          createdAt: true,
          author: { select: { id: true, name: true } },
          outbox: { select: { id: true, status: true, attempts: true, sentAt: true } },
        },
      },
      auditEvents: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          action: true,
          actorType: true,
          details: true,
          createdAt: true,
          actor: { select: { id: true, name: true } },
        },
      },
      drafts: {
        where: { status: "DRAFT" },
        orderBy: { updatedAt: "desc" },
        take: 1,
        select: { id: true, body: true, version: true, updatedAt: true, updatedBy: { select: { id: true, name: true } } },
      },
      parentTicket: { select: { id: true, subject: true, status: true } },
      followUps: { select: { id: true, subject: true, status: true }, orderBy: { id: "asc" } },
    },
  });
  if (!ticket) throw notFound("Ticket not found");
  const { drafts, aiSummary: _s, aiSummaryUpdatedAt: _u, ...rest } = ticket;
  return { ...rest, draft: drafts[0] ?? null };
}

async function loadForUpdate(tx: Prisma.TransactionClient, id: number, version: number) {
  const ticket = await tx.ticket.findUnique({ where: { id } });
  if (!ticket) throw notFound("Ticket not found");
  if (ticket.version !== version) {
    throw conflict("The ticket was changed by someone else. Reload and try again.", "stale_version", {
      currentVersion: ticket.version,
    });
  }
  if (ticket.status === "CLOSED") {
    throw conflict("The ticket is closed and cannot be changed.", "ticket_closed");
  }
  return ticket;
}

/** Updates only if the version still matches, so concurrent edits cannot overwrite each other. */
async function bumpVersion(
  tx: Prisma.TransactionClient,
  id: number,
  version: number,
  data: Prisma.TicketUpdateManyMutationInput,
) {
  const result = await tx.ticket.updateMany({ where: { id, version }, data: { ...data, version: { increment: 1 } } });
  if (result.count !== 1) {
    throw conflict("The ticket was changed by someone else. Reload and try again.", "stale_version");
  }
  return tx.ticket.findUniqueOrThrow({ where: { id } });
}

export async function changeStatus(id: number, to: TicketStatus, version: number, actor: Actor) {
  return prisma.$transaction(async (tx) => {
    const ticket = await loadForUpdate(tx, id, version);
    if (!canTransition(ticket.status, to)) {
      throw new HttpError(422, `Cannot change status from ${ticket.status} to ${to}.`, "invalid_transition");
    }
    const updated = await bumpVersion(tx, id, version, { status: to });
    await recordAudit(tx, "STATUS_CHANGED", actor, id, { from: ticket.status, to, version: updated.version });
    return updated;
  });
}

export async function changeCategory(
  id: number,
  to: TicketCategory,
  version: number,
  actor: Actor,
  source: "manual" | "ai_suggestion",
) {
  return prisma.$transaction(async (tx) => {
    const ticket = await loadForUpdate(tx, id, version);
    if (ticket.category === to) return ticket;
    const updated = await bumpVersion(tx, id, version, { category: to });
    await recordAudit(tx, "CATEGORY_CHANGED", actor, id, {
      from: ticket.category,
      to,
      source,
      version: updated.version,
    });
    return updated;
  });
}

export async function dashboardStats() {
  const [byStatus, byCategory, recentOpen, total] = await prisma.$transaction([
    prisma.ticket.groupBy({ by: ["status"], orderBy: { status: "asc" }, _count: { _all: true } }),
    prisma.ticket.groupBy({ by: ["category"], orderBy: { category: "asc" }, _count: { _all: true } }),
    prisma.ticket.findMany({
      where: { status: "OPEN" },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: 5,
      select: { id: true, subject: true, customerEmail: true, category: true, updatedAt: true },
    }),
    prisma.ticket.count(),
  ]);
  const countOf = <K extends string>(rows: { _count: unknown }[], key: string, values: readonly K[]) => {
    const out = Object.fromEntries(values.map((v) => [v, 0])) as Record<K, number>;
    for (const row of rows as unknown as Record<string, unknown>[]) {
      const count = row._count as { _all: number };
      out[row[key] as K] = count._all;
    }
    return out;
  };
  return {
    total,
    byStatus: countOf(byStatus, "status", STATUSES),
    byCategory: countOf(byCategory, "category", CATEGORIES),
    recentOpen,
  };
}
