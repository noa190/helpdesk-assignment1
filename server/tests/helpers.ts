import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { createApp, type AppOptions } from "../src/app.js";
import { databaseName, prisma } from "../src/lib/prisma.js";
import { ingestInbound } from "../src/mail/ingest.js";

// Safety net: these tests write data, so they only ever run on a *_test database.
assert.match(databaseName(), /_test$/, `Refusing to run tests against "${databaseName()}"`);

export const ORIGIN = (process.env.CLIENT_ORIGIN ?? "").split(",")[0] as string;
export const ADMIN = { email: process.env.ADMIN_EMAIL as string, password: process.env.ADMIN_PASSWORD as string };
export const AGENT = { email: process.env.AGENT_EMAIL as string, password: process.env.AGENT_PASSWORD as string };

export type TestServer = { url: string; close: () => Promise<void> };

export async function startServer(options: AppOptions = {}): Promise<TestServer> {
  const server = createApp(options).listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://localhost:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

export type ApiOptions = { method?: string; body?: unknown; cookie?: string; origin?: string | null };
export type ApiResult = { status: number; json: any; headers: Headers };

export async function api(server: TestServer, path: string, options: ApiOptions = {}): Promise<ApiResult> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.cookie) headers.cookie = options.cookie;
  const origin = options.origin === undefined ? ORIGIN : options.origin;
  if (origin) headers.origin = origin;
  const response = await fetch(`${server.url}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: response.status, json, headers: response.headers };
}

/** Signs in through Better Auth and returns the session cookie. */
export async function signIn(server: TestServer, user: { email: string; password: string }): Promise<string> {
  const response = await fetch(`${server.url}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN },
    body: JSON.stringify(user),
  });
  assert.equal(response.status, 200, `sign-in failed for ${user.email}: ${await response.text()}`);
  const cookies = response.headers.getSetCookie().map((c) => c.split(";")[0]);
  const session = cookies.find((c) => c.startsWith("better-auth.session_token="));
  assert.ok(session, "no session cookie");
  return session;
}

export const unique = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}`;

/** Ingests a synthetic email and returns the result. */
export async function ingest(overrides: Partial<Parameters<typeof ingestInbound>[0]> = {}) {
  return ingestInbound({
    provider: "test",
    externalMessageId: `<${unique("msg")}@customers.example>`,
    fromEmail: `${unique("customer")}@customers.example`,
    toEmail: "support@helpdesk.test",
    subject: "Synthetic test email",
    text: "Hello, I have a question.",
    references: [],
    ...overrides,
  });
}

export async function ticketVersion(id: number) {
  return (await prisma.ticket.findUniqueOrThrow({ where: { id } })).version;
}

export { prisma };
