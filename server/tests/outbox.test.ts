import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import { after, before, beforeEach, describe, test } from "node:test";
import { ADMIN, AGENT, api, ingest, prisma, signIn, startServer, unique, type TestServer } from "./helpers.js";
import { MockMailProvider, type MailProvider } from "../src/mail/provider.js";
import { processItem, recoverInterrupted, runOnce } from "../src/worker/outbox-worker.js";

const LOG = "var/mock-mail.outbox-test.log";
const quiet = { log: () => {}, retryBaseMs: 0, sendTimeoutMs: 500 };
let server: TestServer;
let agentCookie: string;
let adminCookie: string;

before(async () => {
  server = await startServer();
  agentCookie = await signIn(server, AGENT);
  adminCookie = await signIn(server, ADMIN);
});
beforeEach(async () => {
  // Leave no due items from earlier tests for runOnce to pick up.
  await prisma.outbox.updateMany({ where: { status: "PENDING" }, data: { status: "FAILED", lastError: "test cleanup" } });
});
after(async () => {
  await server.close();
  await prisma.$disconnect();
  await rm(LOG, { force: true });
});

async function ticketWithDraft(fromEmail = `${unique("c")}@customers.example`) {
  const { ticketId } = await ingest({ fromEmail });
  const body = `Hello, here is your answer ${unique("body")}`;
  const draft = await api(server, `/api/tickets/${ticketId}/draft`, { method: "PUT", cookie: agentCookie, body: { body } });
  assert.equal(draft.status, 200, JSON.stringify(draft.json));
  return { ticketId, draft: draft.json as { id: number; version: number; body: string } };
}

const approve = (draft: { id: number; version: number; body: string }, key: string, body = draft.body) =>
  api(server, `/api/drafts/${draft.id}/approve`, {
    method: "POST",
    cookie: agentCookie,
    body: { idempotencyKey: key, version: draft.version, body },
  });

const mockLines = async () => (await readFile(LOG, "utf8").catch(() => "")).split("\n").filter(Boolean);

describe("acceptance 8: drafts, approval and the worker", () => {
  test("a saved draft creates no outbox item; editing keeps one draft", async () => {
    const { ticketId, draft } = await ticketWithDraft();
    assert.equal(await prisma.outbox.count({ where: { message: { ticketId } } }), 0);
    const edited = await api(server, `/api/tickets/${ticketId}/draft`, {
      method: "PUT",
      cookie: agentCookie,
      body: { body: "Edited text", version: draft.version },
    });
    assert.equal(edited.status, 200);
    assert.equal(edited.json.version, draft.version + 1);
    assert.equal(await prisma.draft.count({ where: { ticketId } }), 1);
    const stale = await api(server, `/api/tickets/${ticketId}/draft`, {
      method: "PUT",
      cookie: agentCookie,
      body: { body: "Older edit", version: draft.version },
    });
    assert.equal(stale.status, 409);
    assert.equal(await prisma.message.count({ where: { ticketId, direction: "OUTBOUND" } }), 0);
  });

  test("a double click (same key, in parallel) creates one message, one outbox item and one mock send", async () => {
    const { ticketId, draft } = await ticketWithDraft();
    const key = randomUUID();
    const results = await Promise.all([approve(draft, key), approve(draft, key)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 201]);
    assert.equal(results[0]?.json.outbox.id, results[1]?.json.outbox.id);
    assert.equal(await prisma.outbox.count({ where: { message: { ticketId } } }), 1);
    assert.equal(await prisma.message.count({ where: { ticketId, direction: "OUTBOUND" } }), 1);

    const message = await prisma.message.findFirstOrThrow({ where: { ticketId, direction: "OUTBOUND" } });
    assert.equal(message.status, "QUEUED", "queued is not sent");
    const customer = (await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } })).customerEmail;
    assert.equal(message.toEmail, customer, "recipient decided by the server");

    await rm(LOG, { force: true });
    const provider = new MockMailProvider(LOG, "ok");
    assert.equal(await runOnce(provider, quiet), 1);
    assert.equal(await runOnce(provider, quiet), 0, "nothing left to send");
    const outbox = await prisma.outbox.findFirstOrThrow({ where: { message: { ticketId } }, include: { message: true } });
    assert.equal(outbox.status, "SENT");
    assert.ok(outbox.providerMessageId);
    assert.equal(outbox.message.status, "SENT");
    assert.equal(outbox.message.externalMessageId, outbox.providerMessageId);
    const lines = (await mockLines()).filter((l) => JSON.parse(l).outboxId === outbox.id);
    assert.equal(lines.length, 1, "exactly one mock provider result");
  });

  test("the same key with different content is rejected; a second approval is rejected", async () => {
    const { draft } = await ticketWithDraft();
    const key = randomUUID();
    assert.equal((await approve(draft, key)).status, 201);
    const other = await approve(draft, key, "Different text");
    assert.equal(other.status, 409);
    assert.equal(other.json.code, "idempotency_key_reused");
    const newKey = await approve(draft, randomUUID());
    assert.equal(newKey.status, 409);
    assert.equal(newKey.json.code, "draft_already_approved");
  });

  test("a failed approval keeps the draft", async () => {
    const { ticketId, draft } = await ticketWithDraft();
    const res = await api(server, `/api/drafts/${draft.id}/approve`, {
      method: "POST",
      cookie: agentCookie,
      body: { idempotencyKey: randomUUID(), version: draft.version + 7, body: draft.body },
    });
    assert.equal(res.status, 409);
    const kept = await prisma.draft.findUniqueOrThrow({ where: { id: draft.id } });
    assert.equal(kept.status, "DRAFT");
    assert.equal(kept.body, draft.body);
    assert.equal(await prisma.outbox.count({ where: { message: { ticketId } } }), 0);
  });

  test("a definite provider failure is retried, then FAILED; it never shows as sent", async () => {
    const { ticketId, draft } = await ticketWithDraft(`${unique("c")}+fail@customers.example`);
    assert.equal((await approve(draft, randomUUID())).status, 201);
    const provider = new MockMailProvider(LOG, "ok");
    for (let i = 0; i < 3; i += 1) await runOnce(provider, quiet);
    const outbox = await prisma.outbox.findFirstOrThrow({ where: { message: { ticketId } }, include: { message: true } });
    assert.equal(outbox.status, "FAILED");
    assert.equal(outbox.attempts, 3);
    assert.equal(outbox.message.status, "FAILED");
    assert.equal(outbox.providerMessageId, null);
  });

  test("an unknown result is not resent automatically", async () => {
    const { ticketId, draft } = await ticketWithDraft(`${unique("c")}+unknown@customers.example`);
    assert.equal((await approve(draft, randomUUID())).status, 201);
    let calls = 0;
    const counting: MailProvider = {
      name: "mock",
      send: async (email) => {
        calls += 1;
        return new MockMailProvider(LOG, "ok").send(email);
      },
    };
    await runOnce(new MockMailProvider(LOG, "ok"), quiet);
    const outbox = await prisma.outbox.findFirstOrThrow({ where: { message: { ticketId } } });
    assert.equal(outbox.status, "UNKNOWN");
    await runOnce(counting, quiet);
    assert.equal(calls, 0);
    assert.equal((await prisma.outbox.findUniqueOrThrow({ where: { id: outbox.id } })).status, "UNKNOWN");
  });

  test("a provider that never answers times out as UNKNOWN", async () => {
    const { ticketId, draft } = await ticketWithDraft();
    assert.equal((await approve(draft, randomUUID())).status, 201);
    const hanging: MailProvider = { name: "mock", send: () => new Promise(() => {}) };
    await runOnce(hanging, { ...quiet, sendTimeoutMs: 50 });
    const outbox = await prisma.outbox.findFirstOrThrow({ where: { message: { ticketId } } });
    assert.equal(outbox.status, "UNKNOWN");
  });

  test("after a crash mid-send the item becomes UNKNOWN instead of being sent again", async () => {
    const { ticketId, draft } = await ticketWithDraft();
    assert.equal((await approve(draft, randomUUID())).status, 201);
    const outbox = await prisma.outbox.findFirstOrThrow({ where: { message: { ticketId } } });
    // Simulate a worker that claimed the item and died before saving the result.
    await prisma.outbox.update({
      where: { id: outbox.id },
      data: { status: "SENDING", attempts: 1, lockedAt: new Date(Date.now() - 60_000) },
    });
    assert.equal(await recoverInterrupted(0, () => {}), 1);
    let calls = 0;
    await runOnce({ name: "mock", send: async () => ((calls += 1), { status: "sent", providerMessageId: "x" }) }, quiet);
    assert.equal(calls, 0);
    const after = await prisma.outbox.findUniqueOrThrow({ where: { id: outbox.id }, include: { message: true } });
    assert.equal(after.status, "UNKNOWN");
    assert.equal(after.message.status, "UNKNOWN");
  });

  test("admins see failed/unknown items and can retry one explicitly; agents cannot", async () => {
    const { ticketId, draft } = await ticketWithDraft(`${unique("c")}+unknown@customers.example`);
    assert.equal((await approve(draft, randomUUID())).status, 201);
    await runOnce(new MockMailProvider(LOG, "ok"), quiet);
    const outbox = await prisma.outbox.findFirstOrThrow({ where: { message: { ticketId } } });
    const problems = await api(server, "/api/outbox/problems", { cookie: adminCookie });
    assert.ok(problems.json.items.some((i: { id: number }) => i.id === outbox.id));
    assert.equal((await api(server, `/api/outbox/${outbox.id}/retry`, { method: "POST", cookie: agentCookie })).status, 403);
    const retried = await api(server, `/api/outbox/${outbox.id}/retry`, { method: "POST", cookie: adminCookie });
    assert.equal(retried.status, 200);
    assert.equal(retried.json.status, "PENDING");
    await processItem(outbox.id, new MockMailProvider(LOG, "ok"), quiet).catch(() => {});
  });
});
