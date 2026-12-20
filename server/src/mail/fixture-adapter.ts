import { readFile } from "node:fs/promises";
import { z } from "zod";
import { parseInput } from "../lib/errors.js";
import type { InboundEmail } from "./ingest.js";

/**
 * Input adapter for local email fixtures (fixtures/emails/*.json). It plays
 * the part of a provider's inbound webhook: it maps the file's fields to the
 * provider-neutral InboundEmail. A SendGrid or Mailgun adapter would do the
 * same with their webhook payloads.
 */
const fixtureSchema = z.object({
  messageId: z.string().min(1),
  from: z.object({ email: z.string(), name: z.string().optional() }),
  to: z.string(),
  subject: z.string(),
  text: z.string(),
  inReplyTo: z.string().optional(),
  references: z.array(z.string()).optional(),
});

export const FIXTURE_PROVIDER = "fixture";

export function fixtureToInbound(raw: unknown): InboundEmail {
  const f = parseInput(fixtureSchema, raw);
  return {
    provider: FIXTURE_PROVIDER,
    externalMessageId: f.messageId,
    fromEmail: f.from.email,
    fromName: f.from.name,
    toEmail: f.to,
    subject: f.subject,
    text: f.text,
    inReplyTo: f.inReplyTo,
    references: f.references ?? [],
  };
}

export async function readFixture(path: string): Promise<InboundEmail> {
  return fixtureToInbound(JSON.parse(await readFile(path, "utf8")));
}
