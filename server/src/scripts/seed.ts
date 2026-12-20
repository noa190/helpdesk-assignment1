// npm run db:seed. Idempotent: safe to run again.
// - Admin and test agent from ADMIN_* / AGENT_* in the env file. An existing
//   user is left as it is: its password and role are never changed here.
// - Knowledge-base articles from fixtures/seed/knowledge-base.json (added if
//   missing, updated only when the file has a higher version).
// - Three practice tickets, inserted once: two OPEN and one RESOLVED; two
//   general questions and one refund request. Later runs do not reset changes
//   made in the app.
import { readFile } from "node:fs/promises";
import { auth } from "../lib/auth.js";
import { databaseName, prisma } from "../lib/prisma.js";
import { fixtureToInbound } from "../mail/fixture-adapter.js";
import { recordAudit, SYSTEM } from "../services/audit.js";
import type { TicketCategory, TicketStatus } from "../generated/prisma/client.js";

const SEED_PROVIDER = "seed";

async function ensureUser(role: "ADMIN" | "AGENT", prefix: "ADMIN" | "AGENT", defaultName: string) {
  const email = process.env[`${prefix}_EMAIL`]?.trim().toLowerCase();
  const password = process.env[`${prefix}_PASSWORD`];
  const name = process.env[`${prefix}_NAME`]?.trim() || defaultName;
  if (!email || !password) {
    console.log(`${prefix}_EMAIL / ${prefix}_PASSWORD not set: skipping the ${role.toLowerCase()}.`);
    return;
  }
  if (password.length < 8) throw new Error(`${prefix}_PASSWORD must be at least 8 characters.`);
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    console.log(`${role} ${email} already exists (id ${existing.id}, role ${existing.role}). Left unchanged.`);
    return;
  }
  const ctx = await auth.$context;
  const hash = await ctx.password.hash(password);
  const user = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({ data: { email, name, role, emailVerified: true } });
    await tx.account.create({
      data: { userId: created.id, providerId: "credential", accountId: String(created.id), password: hash },
    });
    return created;
  });
  console.log(`Created ${role} ${email} (id ${user.id}).`);
}

type KbRow = { key: string; version: number; title: string; content: string; keywords: string[]; category?: TicketCategory };

async function seedKnowledgeBase() {
  const rows = JSON.parse(await readFile("fixtures/seed/knowledge-base.json", "utf8")) as KbRow[];
  for (const row of rows) {
    const existing = await prisma.knowledgeArticle.findUnique({ where: { key: row.key } });
    if (!existing) {
      await prisma.knowledgeArticle.create({ data: row });
      console.log(`KB ${row.key} v${row.version} added.`);
    } else if (row.version > existing.version) {
      await prisma.knowledgeArticle.update({ where: { key: row.key }, data: row });
      console.log(`KB ${row.key} updated v${existing.version} -> v${row.version}.`);
    }
  }
}

type PracticeRow = { fixture: unknown; status: TicketStatus; category: TicketCategory };

async function seedPracticeTickets() {
  const rows = JSON.parse(await readFile("fixtures/seed/practice-tickets.json", "utf8")) as PracticeRow[];
  let added = 0;
  for (const row of rows) {
    const email = fixtureToInbound(row.fixture);
    const exists = await prisma.message.findUnique({
      where: { provider_externalMessageId: { provider: SEED_PROVIDER, externalMessageId: email.externalMessageId } },
    });
    if (exists) continue;
    await prisma.$transaction(async (tx) => {
      const ticket = await tx.ticket.create({
        data: {
          subject: email.subject,
          customerEmail: email.fromEmail.toLowerCase(),
          customerName: email.fromName,
          status: row.status,
          category: row.category,
        },
      });
      const message = await tx.message.create({
        data: {
          ticketId: ticket.id,
          direction: "INBOUND",
          status: "RECEIVED",
          fromEmail: email.fromEmail.toLowerCase(),
          toEmail: email.toEmail.toLowerCase(),
          subject: email.subject,
          bodyText: email.text,
          provider: SEED_PROVIDER,
          externalMessageId: email.externalMessageId,
        },
      });
      await recordAudit(tx, "TICKET_CREATED", SYSTEM, ticket.id, { messageId: message.id, reason: "seed" });
      if (row.status !== "OPEN") {
        await recordAudit(tx, "STATUS_CHANGED", SYSTEM, ticket.id, { from: "OPEN", to: row.status, reason: "seed" });
      }
    });
    added += 1;
  }
  console.log(added ? `Added ${added} practice tickets.` : "Practice tickets already present. Nothing to do.");
}

async function main() {
  console.log(`Seeding database "${databaseName()}"`);
  await ensureUser("ADMIN", "ADMIN", "Admin");
  await ensureUser("AGENT", "AGENT", "Test Agent");
  await seedKnowledgeBase();
  await seedPracticeTickets();
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
