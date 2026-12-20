import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { AGENT, api, ingest, prisma, signIn, startServer, ticketVersion, unique, type TestServer } from "./helpers.js";

let server: TestServer;
let cookie: string;

before(async () => {
  server = await startServer();
  cookie = await signIn(server, AGENT);
});
after(async () => {
  await server.close();
  await prisma.$disconnect();
});

const setStatus = async (id: number, status: string, version?: number) =>
  api(server, `/api/tickets/${id}/status`, {
    method: "PATCH",
    cookie,
    body: { status, version: version ?? (await ticketVersion(id)) },
  });

describe("acceptance 4 (seed part): practice tickets", () => {
  test("the three seeded practice tickets have the required counts", async () => {
    const seeded = await prisma.ticket.findMany({ where: { messages: { some: { provider: "seed" } } } });
    assert.equal(seeded.length, 3);
    assert.equal(seeded.filter((t) => t.status === "OPEN").length, 2);
    assert.equal(seeded.filter((t) => t.status === "RESOLVED").length, 1);
    assert.equal(seeded.filter((t) => t.category === "GENERAL_QUESTION").length, 2);
    assert.equal(seeded.filter((t) => t.category === "REFUND_REQUEST").length, 1);
  });
});

describe("acceptance 6: statuses and concurrency", () => {
  test("open -> resolved -> open -> resolved -> closed is stored, with version and audit", async () => {
    const { ticketId } = await ingest();
    for (const status of ["RESOLVED", "OPEN", "RESOLVED", "CLOSED"]) {
      const res = await setStatus(ticketId, status);
      assert.equal(res.status, 200, `${status}: ${JSON.stringify(res.json)}`);
    }
    const ticket = await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } });
    assert.equal(ticket.status, "CLOSED");
    assert.equal(ticket.version, 5);
    const events = await prisma.auditEvent.findMany({ where: { ticketId, action: "STATUS_CHANGED" } });
    assert.equal(events.length, 4);
    const detail = await api(server, `/api/tickets/${ticketId}`, { cookie });
    assert.equal(detail.json.status, "CLOSED");
  });

  test("open -> closed directly is rejected", async () => {
    const { ticketId } = await ingest();
    const res = await setStatus(ticketId, "CLOSED");
    assert.equal(res.status, 422);
    assert.equal(res.json.code, "invalid_transition");
    assert.equal((await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } })).status, "OPEN");
  });

  test("a closed ticket cannot be changed", async () => {
    const { ticketId } = await ingest();
    await setStatus(ticketId, "RESOLVED");
    await setStatus(ticketId, "CLOSED");
    const reopen = await setStatus(ticketId, "OPEN");
    assert.equal(reopen.status, 409);
    assert.equal(reopen.json.code, "ticket_closed");
    const category = await api(server, `/api/tickets/${ticketId}/category`, {
      method: "PATCH",
      cookie,
      body: { category: "REFUND_REQUEST", version: await ticketVersion(ticketId) },
    });
    assert.equal(category.status, 409);
    const draft = await api(server, `/api/tickets/${ticketId}/draft`, { method: "PUT", cookie, body: { body: "x" } });
    assert.equal(draft.status, 409);
  });

  test("an update with an old version is 409 and does not overwrite", async () => {
    const { ticketId } = await ingest();
    const v1 = await ticketVersion(ticketId);
    assert.equal((await setStatus(ticketId, "RESOLVED", v1)).status, 200);
    const stale = await api(server, `/api/tickets/${ticketId}/category`, {
      method: "PATCH",
      cookie,
      body: { category: "TECHNICAL_QUESTION", version: v1 },
    });
    assert.equal(stale.status, 409);
    assert.equal(stale.json.code, "stale_version");
    const ticket = await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } });
    assert.equal(ticket.category, "GENERAL_QUESTION");
    assert.equal(ticket.status, "RESOLVED");
  });

  test("two agents changing at the same time: exactly one wins", async () => {
    const { ticketId } = await ingest();
    const version = await ticketVersion(ticketId);
    const results = await Promise.all([
      setStatus(ticketId, "RESOLVED", version),
      api(server, `/api/tickets/${ticketId}/category`, {
        method: "PATCH",
        cookie,
        body: { category: "REFUND_REQUEST", version },
      }),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    assert.equal(await ticketVersion(ticketId), version + 1);
  });

  test("a category change is recorded with its source", async () => {
    const { ticketId } = await ingest();
    const res = await api(server, `/api/tickets/${ticketId}/category`, {
      method: "PATCH",
      cookie,
      body: { category: "TECHNICAL_QUESTION", version: await ticketVersion(ticketId), source: "ai_suggestion" },
    });
    assert.equal(res.status, 200);
    const event = await prisma.auditEvent.findFirstOrThrow({ where: { ticketId, action: "CATEGORY_CHANGED" } });
    assert.deepEqual(event.details, { from: "GENERAL_QUESTION", to: "TECHNICAL_QUESTION", source: "ai_suggestion", version: 2 });
    assert.equal(event.actorType, "USER");
  });
});

describe("acceptance 5: list and dashboard", () => {
  test("search, filter, sort and paging work", async () => {
    const tag = unique("search");
    const ids: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      const { ticketId } = await ingest({ subject: `${tag} number ${i}` });
      ids.push(ticketId);
    }
    await setStatus(ids[0] as number, "RESOLVED");
    const all = await api(server, `/api/tickets?q=${tag}`, { cookie });
    assert.equal(all.json.total, 3);
    assert.equal(all.json.items[0].id, ids[0], "most recently updated first");
    const asc = await api(server, `/api/tickets?q=${tag}&sort=updated_asc`, { cookie });
    assert.equal(asc.json.items[2].id, ids[0]);
    const open = await api(server, `/api/tickets?q=${tag}&status=OPEN`, { cookie });
    assert.equal(open.json.total, 2);
    const page2 = await api(server, `/api/tickets?q=${tag}&pageSize=2&page=2`, { cookie });
    assert.equal(page2.json.items.length, 1);
    assert.equal(page2.json.totalPages, 2);
    const byEmail = await ingest({ fromEmail: `${tag}@customers.example` });
    const found = await api(server, `/api/tickets?q=${tag}@customers`, { cookie });
    assert.deepEqual(found.json.items.map((t: { id: number }) => t.id), [byEmail.ticketId]);
    assert.equal((await api(server, "/api/tickets?pageSize=500", { cookie })).status, 400);
    assert.equal((await api(server, "/api/tickets?status=DELETED", { cookie })).status, 400);
  });

  test("dashboard counts match the database and the filtered list", async () => {
    const dash = await api(server, "/api/dashboard", { cookie });
    assert.equal(dash.status, 200);
    for (const status of ["OPEN", "RESOLVED", "CLOSED"] as const) {
      assert.equal(dash.json.byStatus[status], await prisma.ticket.count({ where: { status } }));
      const list = await api(server, `/api/tickets?status=${status}&pageSize=1`, { cookie });
      assert.equal(list.json.total, dash.json.byStatus[status]);
    }
    for (const category of ["GENERAL_QUESTION", "TECHNICAL_QUESTION", "REFUND_REQUEST"] as const) {
      assert.equal(dash.json.byCategory[category], await prisma.ticket.count({ where: { category } }));
    }
    assert.ok(dash.json.recentOpen.length <= 5);
    assert.ok(dash.json.recentOpen.every((t: { id: number }) => typeof t.id === "number"));
  });

  test("tickets cannot be deleted through the API", async () => {
    const { ticketId } = await ingest();
    const res = await api(server, `/api/tickets/${ticketId}`, { method: "DELETE", cookie });
    assert.equal(res.status, 404);
    assert.ok(await prisma.ticket.findUnique({ where: { id: ticketId } }));
  });
});
