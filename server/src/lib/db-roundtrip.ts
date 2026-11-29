import { prisma } from "./prisma.js";

export interface DbRoundTripResult {
  database: string;
  written: { id: number; subject: string; customerEmail: string; status: string };
  readBack: { id: number; subject: string; customerEmail: string; status: string; createdAt: string } | null;
  matches: boolean;
  totalTickets: number;
}

/**
 * Writes one synthetic (fake) ticket through Prisma and reads it back by id,
 * to prove the server can both write to and read from PostgreSQL.
 * The rows are kept on purpose, so you can see that data survives a container restart.
 */
export async function runDbRoundTrip(): Promise<DbRoundTripResult> {
  const [{ db }] = await prisma.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`;

  const created = await prisma.ticket.create({
    data: {
      subject: `Synthetic connection test ${new Date().toISOString()}`,
      customerEmail: "test.student@example.com",
      customerName: "Test Student",
    },
  });

  const found = await prisma.ticket.findUnique({ where: { id: created.id } });
  const totalTickets = await prisma.ticket.count();

  return {
    database: db,
    written: {
      id: created.id,
      subject: created.subject,
      customerEmail: created.customerEmail,
      status: created.status,
    },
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
  };
}
