import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { ADMIN, api, ingest, prisma, signIn, startServer, unique, type TestServer } from "./helpers.js";

let server: TestServer;
let adminCookie: string;
let adminId: number;

before(async () => {
  server = await startServer();
  adminCookie = await signIn(server, ADMIN);
  adminId = (await prisma.user.findUniqueOrThrow({ where: { email: ADMIN.email } })).id;
});
after(async () => {
  await server.close();
  await prisma.$disconnect();
});

async function createAgent() {
  const input = { name: "Created Agent", email: `${unique("agent")}@example.com`, password: "password-123" };
  const res = await api(server, "/api/users", { method: "POST", cookie: adminCookie, body: input });
  assert.equal(res.status, 201, JSON.stringify(res.json));
  return { ...input, id: res.json.user.id as number };
}

describe("acceptance 3: user management", () => {
  test("an admin creates an agent who can sign in at once", async () => {
    const agent = await createAgent();
    const row = await prisma.user.findUniqueOrThrow({ where: { id: agent.id }, include: { accounts: true } });
    assert.equal(row.role, "AGENT");
    assert.equal(row.accounts.length, 1);
    assert.equal(row.accounts[0]?.providerId, "credential");
    assert.notEqual(row.accounts[0]?.password, agent.password, "password is hashed");
    const cookie = await signIn(server, agent);
    const me = await api(server, "/api/me", { cookie });
    assert.equal(me.json.user.role, "AGENT");
  });

  test("a duplicate email is 409 and leaves no partial records", async () => {
    const agent = await createAgent();
    const users = await prisma.user.count();
    const accounts = await prisma.account.count();
    const res = await api(server, "/api/users", {
      method: "POST",
      cookie: adminCookie,
      body: { name: "Copy", email: agent.email.toUpperCase(), password: "password-456" },
    });
    assert.equal(res.status, 409);
    assert.equal(res.json.code, "email_taken");
    assert.equal(await prisma.user.count(), users);
    assert.equal(await prisma.account.count(), accounts);
  });

  test("an admin edits name and email", async () => {
    const agent = await createAgent();
    const email = `${unique("renamed")}@example.com`;
    const res = await api(server, `/api/users/${agent.id}`, {
      method: "PATCH",
      cookie: adminCookie,
      body: { name: "Renamed Agent", email },
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.user.name, "Renamed Agent");
    assert.equal(res.json.user.email, email);
    const role = await api(server, `/api/users/${agent.id}`, { method: "PATCH", cookie: adminCookie, body: { role: "ADMIN" } });
    assert.equal(role.status, 400);
  });

  test("self-deletion and deleting the last admin are refused", async () => {
    assert.equal(await prisma.user.count({ where: { role: "ADMIN" } }), 1);
    const res = await api(server, `/api/users/${adminId}`, { method: "DELETE", cookie: adminCookie });
    assert.equal(res.status, 409);
    assert.equal(res.json.code, "cannot_delete_self");
    assert.ok(await prisma.user.findUnique({ where: { id: adminId } }));
  });

  test("deleting an agent revokes their sessions at once", async () => {
    const agent = await createAgent();
    const cookie = await signIn(server, agent);
    assert.equal((await api(server, "/api/tickets", { cookie })).status, 200);
    const res = await api(server, `/api/users/${agent.id}`, { method: "DELETE", cookie: adminCookie });
    assert.equal(res.status, 200);
    assert.equal(res.json.revokedSessions, 1);
    assert.equal(await prisma.session.count({ where: { userId: agent.id } }), 0);
    assert.equal((await api(server, "/api/tickets", { cookie })).status, 401);
    const again = await fetch(`${server.url}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: process.env.CLIENT_ORIGIN as string },
      body: JSON.stringify({ email: agent.email, password: agent.password }),
    });
    assert.equal(again.status, 401);
  });

  test("an agent with ticket history cannot be deleted and the history is kept", async () => {
    const agent = await createAgent();
    const cookie = await signIn(server, agent);
    const { ticketId } = await ingest();
    const ticket = await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } });
    const changed = await api(server, `/api/tickets/${ticketId}/status`, {
      method: "PATCH",
      cookie,
      body: { status: "RESOLVED", version: ticket.version },
    });
    assert.equal(changed.status, 200);
    const events = await prisma.auditEvent.count({ where: { actorId: agent.id } });
    assert.ok(events > 0);
    const res = await api(server, `/api/users/${agent.id}`, { method: "DELETE", cookie: adminCookie });
    assert.equal(res.status, 409);
    assert.equal(res.json.code, "user_has_history");
    assert.equal(await prisma.auditEvent.count({ where: { actorId: agent.id } }), events);
    assert.ok(await prisma.user.findUnique({ where: { id: agent.id } }));
  });
});
