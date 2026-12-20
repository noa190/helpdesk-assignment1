import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { ADMIN, AGENT, api, prisma, signIn, startServer, unique, type TestServer } from "./helpers.js";

let server: TestServer;
let adminCookie: string;
let agentCookie: string;
let agentId: number;

before(async () => {
  server = await startServer();
  adminCookie = await signIn(server, ADMIN);
  agentCookie = await signIn(server, AGENT);
  agentId = (await prisma.user.findUniqueOrThrow({ where: { email: AGENT.email } })).id;
});
after(async () => {
  await server.close();
  await prisma.$disconnect();
});

const validAgent = () => ({ name: "New Agent", email: `${unique("agent")}@example.com`, password: "password-123" });

describe("acceptance 2: permissions on /api/users (allowed origin, valid input)", () => {
  const cases = () => [
    { method: "GET", path: "/api/users" },
    { method: "POST", path: "/api/users", body: validAgent() },
    { method: "PATCH", path: `/api/users/${agentId}`, body: { name: "Renamed" } },
    { method: "DELETE", path: `/api/users/${agentId}` },
  ];

  test("without a session every route is 401", async () => {
    for (const c of cases()) {
      const res = await api(server, c.path, { method: c.method, body: c.body });
      assert.equal(res.status, 401, `${c.method} ${c.path}`);
    }
  });

  test("an agent gets 403 and nothing changes", async () => {
    const before = await prisma.user.findMany({ orderBy: { id: "asc" } });
    for (const c of cases()) {
      const res = await api(server, c.path, { method: c.method, body: c.body, cookie: agentCookie });
      assert.equal(res.status, 403, `${c.method} ${c.path}`);
    }
    assert.deepEqual(await prisma.user.findMany({ orderBy: { id: "asc" } }), before);
  });

  test("an admin is allowed", async () => {
    const res = await api(server, "/api/users", { cookie: adminCookie });
    assert.equal(res.status, 200);
    assert.ok(res.json.users.some((u: { email: string }) => u.email === AGENT.email));
    assert.ok(res.json.users.every((u: Record<string, unknown>) => !("password" in u)));
  });

  test("a forged role field gives no admin rights", async () => {
    // Agent claims to be admin in the body: still 403.
    const asAgent = await api(server, "/api/users", {
      method: "POST",
      cookie: agentCookie,
      body: { ...validAgent(), role: "ADMIN" },
    });
    assert.equal(asAgent.status, 403);
    // Admin tries to create an ADMIN through the role field: rejected, no user.
    const body = { ...validAgent(), role: "ADMIN" };
    const asAdmin = await api(server, "/api/users", { method: "POST", cookie: adminCookie, body });
    assert.equal(asAdmin.status, 400);
    assert.equal(await prisma.user.count({ where: { email: body.email } }), 0);
    // An agent cannot raise its own role through Better Auth either.
    await api(server, "/api/auth/update-user", { method: "POST", cookie: agentCookie, body: { role: "ADMIN" } });
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: agentId } })).role, "AGENT");
  });

  test("an invalid session cannot act", async () => {
    const body = validAgent();
    const res = await api(server, "/api/users", {
      method: "POST",
      cookie: "better-auth.session_token=invalid.token",
      body,
    });
    assert.equal(res.status, 401);
    assert.equal(await prisma.user.count({ where: { email: body.email } }), 0);
  });

  test("a foreign or missing Origin is refused even for an admin", async () => {
    for (const origin of ["https://evil.example", null]) {
      const body = validAgent();
      const res = await api(server, "/api/users", { method: "POST", cookie: adminCookie, body, origin });
      assert.equal(res.status, 403, `origin ${origin}`);
      assert.equal(res.json.code, "bad_origin");
      assert.equal(await prisma.user.count({ where: { email: body.email } }), 0);
    }
  });

  test("the outbox problem view is admin-only", async () => {
    assert.equal((await api(server, "/api/outbox/problems")).status, 401);
    assert.equal((await api(server, "/api/outbox/problems", { cookie: agentCookie })).status, 403);
    assert.equal((await api(server, "/api/outbox/problems", { cookie: adminCookie })).status, 200);
  });

  test("tickets need a session but are open to both roles", async () => {
    assert.equal((await api(server, "/api/tickets")).status, 401);
    assert.equal((await api(server, "/api/tickets", { cookie: agentCookie })).status, 200);
    assert.equal((await api(server, "/api/tickets", { cookie: adminCookie })).status, 200);
  });

  test("invalid input is 400 with a consistent error shape", async () => {
    const res = await api(server, "/api/users", {
      method: "POST",
      cookie: adminCookie,
      body: { name: "", email: "not-an-email", password: "short" },
    });
    assert.equal(res.status, 400);
    assert.equal(res.json.code, "bad_request");
    assert.ok(Array.isArray(res.json.details));
    const bad = await api(server, "/api/tickets/abc", { cookie: adminCookie });
    assert.equal(bad.status, 400);
  });
});
