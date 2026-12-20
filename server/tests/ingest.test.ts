import assert from "node:assert/strict";
import { after, describe, test } from "node:test";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { ingest, prisma, unique } from "./helpers.js";
import { ingestInbound } from "../src/mail/ingest.js";
import { readFixture } from "../src/mail/fixture-adapter.js";

after(async () => {
  await prisma.$disconnect();
});

describe("acceptance 4: ingestion is idempotent", () => {
  test("a new email creates an OPEN general-question ticket, a message and an audit event", async () => {
    const result = await ingest({ subject: "New question" });
    assert.equal(result.result, "created");
    const ticket = await prisma.ticket.findUniqueOrThrow({
      where: { id: result.ticketId },
      include: { messages: true, auditEvents: true },
    });
    assert.equal(ticket.status, "OPEN");
    assert.equal(ticket.category, "GENERAL_QUESTION");
    assert.equal(ticket.messages.length, 1);
    assert.equal(ticket.messages[0]?.direction, "INBOUND");
    assert.equal(ticket.auditEvents[0]?.action, "TICKET_CREATED");
    assert.equal(ticket.auditEvents[0]?.actorType, "SYSTEM");
  });

  test("the same email ingested again is stored once", async () => {
    const id = `<${unique("dup")}@customers.example>`;
    const first = await ingest({ externalMessageId: id });
    const second = await ingest({ externalMessageId: id });
    assert.equal(second.result, "duplicate");
    assert.equal(second.ticketId, first.ticketId);
    assert.equal(await prisma.message.count({ where: { externalMessageId: id } }), 1);
  });

  test("the same email ingested 5 times in parallel is stored once, with one ticket", async () => {
    const id = `<${unique("parallel")}@customers.example>`;
    const from = `${unique("p")}@customers.example`;
    const results = await Promise.all(Array.from({ length: 5 }, () => ingest({ externalMessageId: id, fromEmail: from })));
    assert.equal(results.filter((r) => r.result === "created").length, 1);
    assert.equal(await prisma.message.count({ where: { externalMessageId: id } }), 1);
    assert.equal(await prisma.ticket.count({ where: { customerEmail: from } }), 1);
  });

  test("after a restart (new process) the fixture is still not duplicated", async () => {
    const require = createRequire(import.meta.url);
    const run = () =>
      execFileSync(process.execPath, ["--env-file=.env.test", require.resolve("tsx/cli"), "src/scripts/ingest.ts", "fixtures/emails/course-login-001.json"], {
        encoding: "utf8",
      });
    run();
    const output = run();
    assert.match(output, /"result":"duplicate"/);
    assert.equal(await prisma.message.count({ where: { externalMessageId: "<course-login-001@customers.example>" } }), 1);
  });

  test("an email without a Message-ID is rejected", async () => {
    await assert.rejects(ingest({ externalMessageId: "" }), /Invalid input/);
  });
});

describe("acceptance 7: threading", () => {
  async function thread() {
    const customer = `${unique("thread")}@customers.example`;
    const rootId = `<${unique("root")}@customers.example>`;
    const root = await ingest({ externalMessageId: rootId, fromEmail: customer, subject: "Original" });
    return { customer, rootId, ticketId: root.ticketId };
  }

  test("a known reply from the customer joins the ticket and keeps its status", async () => {
    const t = await thread();
    await prisma.ticket.update({ where: { id: t.ticketId }, data: { status: "RESOLVED" } });
    const reply = await ingest({ fromEmail: t.customer.toUpperCase(), inReplyTo: t.rootId, subject: "Re: Original" });
    assert.equal(reply.result, "appended");
    assert.equal(reply.ticketId, t.ticketId);
    const ticket = await prisma.ticket.findUniqueOrThrow({ where: { id: t.ticketId }, include: { messages: true } });
    assert.equal(ticket.messages.length, 2);
    assert.equal(ticket.status, "RESOLVED");
  });

  test("a matching subject alone does not thread", async () => {
    const t = await thread();
    const other = await ingest({ fromEmail: t.customer, subject: "Original" });
    assert.equal(other.result, "created");
    assert.notEqual(other.ticketId, t.ticketId);
  });

  test("a different sender cannot inject into the conversation", async () => {
    const t = await thread();
    const spoof = await ingest({ fromEmail: "attacker@evil.example", inReplyTo: t.rootId, references: [t.rootId] });
    assert.equal(spoof.result, "created");
    assert.notEqual(spoof.ticketId, t.ticketId);
    assert.equal(await prisma.message.count({ where: { ticketId: t.ticketId } }), 1);
    const event = await prisma.auditEvent.findFirstOrThrow({ where: { ticketId: spoof.ticketId } });
    assert.equal((event.details as { reason: string }).reason, "sender_mismatch");
  });

  test("a reply to a closed ticket opens a new linked ticket", async () => {
    const t = await thread();
    await prisma.ticket.update({ where: { id: t.ticketId }, data: { status: "CLOSED" } });
    const reply = await ingest({ fromEmail: t.customer, references: [t.rootId] });
    assert.equal(reply.result, "created");
    const ticket = await prisma.ticket.findUniqueOrThrow({ where: { id: reply.ticketId } });
    assert.equal(ticket.parentTicketId, t.ticketId);
    assert.equal(ticket.status, "OPEN");
    assert.equal((await prisma.ticket.findUniqueOrThrow({ where: { id: t.ticketId } })).status, "CLOSED");
  });

  test("the fixture adapter maps course-login-001", async () => {
    const email = await readFixture("fixtures/emails/course-login-001.json");
    assert.equal(email.externalMessageId, "<course-login-001@customers.example>");
    assert.equal((await ingestInbound(email)).result, "duplicate");
  });
});
