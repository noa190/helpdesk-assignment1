import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { ADMIN, AGENT, api, prisma, signIn, startServer, unique, type TestServer } from "./helpers.js";

let server: TestServer;
before(async () => {
  server = await startServer();
});
after(async () => {
  await server.close();
});

describe("acceptance 1: sign-in, sign-out and sign-up", () => {
  test("admin and agent can sign in and see who they are", async () => {
    for (const [user, role] of [
      [ADMIN, "ADMIN"],
      [AGENT, "AGENT"],
    ] as const) {
      const cookie = await signIn(server, user);
      const me = await api(server, "/api/me", { cookie });
      assert.equal(me.status, 200);
      assert.equal(me.json.user.email, user.email);
      assert.equal(me.json.user.role, role);
    }
  });

  test("wrong password is rejected", async () => {
    const res = await api(server, "/api/auth/sign-in/email", {
      method: "POST",
      body: { email: AGENT.email, password: "wrong-password" },
    });
    assert.equal(res.status, 401);
  });

  test("sign-out deletes the database session; the old cookie stops working", async () => {
    const cookie = await signIn(server, AGENT);
    const token = decodeURIComponent(cookie.split("=")[1] as string).split(".")[0] as string;
    assert.ok(await prisma.session.findUnique({ where: { token } }), "session row exists after sign-in");
    const out = await api(server, "/api/auth/sign-out", { method: "POST", cookie, body: {} });
    assert.equal(out.status, 200);
    assert.equal(await prisma.session.findUnique({ where: { token } }), null, "session row deleted");
    assert.equal((await api(server, "/api/me", { cookie })).status, 401);
  });

  test("public sign-up does not create an account", async () => {
    const email = `${unique("signup")}@example.com`;
    const res = await api(server, "/api/auth/sign-up/email", {
      method: "POST",
      body: { email, password: "password-123456", name: "Nobody", role: "ADMIN" },
    });
    assert.ok(res.status >= 400, `expected an error, got ${res.status}`);
    assert.equal(await prisma.user.count({ where: { email } }), 0);
  });

  test("an expired or forged session is 401", async () => {
    const cookie = await signIn(server, AGENT);
    const token = decodeURIComponent(cookie.split("=")[1] as string).split(".")[0] as string;
    await prisma.session.update({ where: { token }, data: { expiresAt: new Date(Date.now() - 1000) } });
    assert.equal((await api(server, "/api/me", { cookie })).status, 401);
    assert.equal((await api(server, "/api/me", { cookie: "better-auth.session_token=forged.value" })).status, 401);
    assert.equal((await api(server, "/api/tickets")).status, 401);
  });

  test("sign-in from a foreign origin is refused", async () => {
    const res = await api(server, "/api/auth/sign-in/email", {
      method: "POST",
      origin: "https://evil.example",
      body: ADMIN,
    });
    assert.equal(res.status, 403);
  });
});
