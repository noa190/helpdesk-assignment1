import { appendFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";

export type OutgoingEmail = {
  outboxId: number;
  attempt: number;
  from: string;
  to: string;
  subject: string;
  text: string;
  inReplyTo?: string | null;
  references: string[];
};

/**
 * sent: the provider accepted it and gave its Message-ID.
 * failed: the provider definitely did not accept it (safe to try again).
 * An exception or a timeout means the result is unknown: it may have been sent.
 */
export type SendResult = { status: "sent"; providerMessageId: string } | { status: "failed"; error: string };

export interface MailProvider {
  readonly name: string;
  send(email: OutgoingEmail): Promise<SendResult>;
}

/**
 * MAIL_MODE=mock. Nothing goes to the network. Returns a deterministic
 * Message-ID and appends one line per accepted email to MOCK_MAIL_LOG, so a
 * test can count how many emails the "provider" accepted.
 *
 * Failure injection for tests and demos, by recipient address or env:
 * - "+fail" in the recipient, or MOCK_MAIL_BEHAVIOR=fail: a definite failure
 * - "+unknown" in the recipient, or MOCK_MAIL_BEHAVIOR=unknown: throws (lost answer)
 */
export class MockMailProvider implements MailProvider {
  readonly name = "mock";
  constructor(
    private readonly logFile = process.env.MOCK_MAIL_LOG ?? "var/mock-mail.log",
    private readonly behavior = process.env.MOCK_MAIL_BEHAVIOR ?? "ok",
  ) {}

  async send(email: OutgoingEmail): Promise<SendResult> {
    if (email.to.includes("+fail") || this.behavior === "fail") {
      return { status: "failed", error: "Mock provider rejected the message (simulated failure)" };
    }
    if (email.to.includes("+unknown") || this.behavior === "unknown") {
      throw new Error("Mock provider connection lost before a response (simulated unknown result)");
    }
    const providerMessageId = `<mock-${email.outboxId}.${email.attempt}@mock.helpdesk.local>`;
    await mkdir(dirname(this.logFile), { recursive: true });
    // Ids only: no message body or addresses in the log.
    await appendFile(
      this.logFile,
      `${JSON.stringify({ at: new Date().toISOString(), outboxId: email.outboxId, providerMessageId })}\n`,
    );
    return { status: "sent", providerMessageId };
  }
}

export function createMailProvider(mode = process.env.MAIL_MODE ?? "mock"): MailProvider {
  if (mode === "mock") return new MockMailProvider();
  throw new Error(`MAIL_MODE=${mode} is not implemented. Use MAIL_MODE=mock.`);
}
