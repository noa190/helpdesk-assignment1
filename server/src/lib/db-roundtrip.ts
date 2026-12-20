import { prisma } from "./prisma.js";

export interface DbRoundTripResult {
  database: string;
  written: { id: number; subject: string; customerEmail: string; status: string };
  readBack: { id: number; subject: string; customerEmail: string; status: string; createdAt: string } | null;
  matches: boolean;
  totalTickets: number;
  rolledBack: true;
}

class RollBack extends Error {
  constructor(readonly result: Omit<DbRoundTripResult, "rolledBack">) {
    super("rollback");
  }
}

/**
 * Writes one synthetic ticket through Prisma and reads it back by id, inside a
 * transaction that is then rolled back. (In Assignment 1 the rows were kept;
 * since Assignment 2 tickets are real data with messages and history, so the
 * check leaves nothing behind.)
 */
export async function runDbRoundTrip(): Promise<DbRoundTripResult> {
  try {
    await prisma.$transaction(async (tx) => {
      const [{ db }] = await tx.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`;
      const created = await tx.ticket.create({
        data: {
          subject: `Synthetic connection test ${new Date().toISOString()}`,
          customerEmail: "test.student@example.com",
          customerName: "Test Student",
        },
      });
      const found = await tx.ticket.findUnique({ where: { id: created.id } });
      const totalTickets = await tx.ticket.count();
      throw new RollBack({
        database: db,
        written: { id: created.id, subject: created.subject, customerEmail: created.customerEmail, status: created.status },
        readBack: found
          ? {
              id: found.id,
              subject: found.subject,
              customerEmail: found.customerEmail,
              status: found.status,
              createdAt: found.createdAt.toISOString(),
            }
          : null,
        matches: found !== null && found.subject === created.subject,
        totalTickets,
      });
    });
  } catch (error) {
    if (error instanceof RollBack) return { ...error.result, rolledBack: true };
    throw error;
  }
  throw new Error("unreachable");
}
