import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { env } from "../lib/env.js";
import { badRequest, HttpError, notFound } from "../lib/errors.js";
import { CATEGORIES } from "../services/tickets.js";
import type { AIProvider, AiArticle, AiTicket } from "./provider.js";
import { MockAIProvider } from "./mock-provider.js";

export function createAIProvider(mode = env.aiMode): AIProvider {
  if (mode === "mock") return new MockAIProvider();
  throw new Error(`AI_MODE=${mode} is not implemented. Use AI_MODE=mock.`);
}

const classifyOutput = z.object({ category: z.enum(CATEGORIES), reason: z.string().min(1).max(1000) });
const summaryOutput = z.object({
  problem: z.string().min(1).max(2000),
  actionsTaken: z.array(z.string().max(500)).max(20),
  missingInfo: z.array(z.string().max(500)).max(20),
  sourceMessageIds: z.array(z.number().int()).min(1).max(200),
});
const replyOutput = z.object({
  type: z.enum(["answer", "clarification"]),
  body: z.string().min(1).max(20_000),
  sources: z.array(z.string()).max(20),
});
const polishOutput = z.object({ body: z.string().min(1).max(20_000) });

const invalid = (why: string) => new HttpError(502, `The AI returned an invalid answer (${why}). Continue manually.`, "ai_invalid_output");

/** Runs one provider call with a timeout. Provider errors never reach the client as-is. */
async function call<T>(schema: z.ZodType<T>, run: (signal: AbortSignal) => Promise<unknown>): Promise<T> {
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new HttpError(504, "The AI did not answer in time. Continue manually.", "ai_timeout"));
    }, env.aiTimeoutMs);
  });
  let raw: unknown;
  try {
    raw = await Promise.race([run(controller.signal), timeout]);
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(503, "The AI is unavailable right now. Continue manually.", "ai_unavailable");
  } finally {
    clearTimeout(timer);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw invalid("schema");
  return parsed.data;
}

/**
 * Loads the ticket as plain data for the AI. Input is limited: the newest
 * messages are kept up to AI_MAX_INPUT_CHARS in total.
 */
async function loadTicket(ticketId: number): Promise<AiTicket> {
  const ticket = await prisma.ticket.findUnique({
    where: { id: ticketId },
    select: {
      id: true,
      subject: true,
      messages: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, direction: true, bodyText: true } },
    },
  });
  if (!ticket) throw notFound("Ticket not found");
  let budget = env.aiMaxInputChars - ticket.subject.length;
  const kept: AiTicket["messages"] = [];
  for (const m of [...ticket.messages].reverse()) {
    if (budget <= 0) break;
    const text = m.bodyText.slice(0, budget);
    budget -= text.length;
    kept.unshift({ id: m.id, direction: m.direction, text });
  }
  if (!kept.length) throw badRequest("The ticket has no messages to work with.");
  return { id: ticket.id, subject: ticket.subject, messages: kept };
}

export class AiService {
  constructor(private readonly provider: AIProvider) {}

  get mode() {
    return this.provider.name;
  }

  /** Suggests a category. It does not change the ticket: an agent must approve. */
  async classify(ticketId: number) {
    const ticket = await loadTicket(ticketId);
    const out = await call(classifyOutput, (s) => this.provider.classify(ticket, s));
    return { ...out, mode: this.mode };
  }

  /** Summary that points to the messages it is based on; every id must exist in the ticket. */
  async summarize(ticketId: number) {
    const ticket = await loadTicket(ticketId);
    const out = await call(summaryOutput, (s) => this.provider.summarize(ticket, s));
    const known = new Set(ticket.messages.map((m) => m.id));
    if (!out.sourceMessageIds.every((id) => known.has(id))) throw invalid("unknown message id");
    return { ...out, sourceMessageIds: [...new Set(out.sourceMessageIds)], mode: this.mode };
  }

  /**
   * Suggested reply grounded in the knowledge base. Only articles that were
   * given to the provider AND still exist may be cited. With no relevant
   * article the provider must ask the customer for clarification.
   * Nothing is saved or sent: the agent copies it into the draft.
   */
  async suggestReply(ticketId: number) {
    const ticket = await loadTicket(ticketId);
    const rows = await prisma.knowledgeArticle.findMany({ orderBy: { key: "asc" } });
    const articles: AiArticle[] = rows.map((a) => ({
      key: a.key,
      version: a.version,
      title: a.title,
      content: a.content,
      keywords: a.keywords,
    }));
    const out = await call(replyOutput, (s) => this.provider.suggestReply(ticket, articles, s));
    const byKey = new Map(articles.map((a) => [a.key, a]));
    if (!out.sources.every((key) => byKey.has(key))) throw invalid("unknown knowledge-base source");
    if (out.type === "answer" && out.sources.length === 0) throw invalid("answer without a source");
    if (out.type === "clarification" && out.sources.length > 0) throw invalid("clarification with sources");
    return {
      type: out.type,
      body: out.body,
      sources: out.sources.map((key) => {
        const a = byKey.get(key) as AiArticle;
        return { key: a.key, version: a.version, title: a.title };
      }),
      mode: this.mode,
    };
  }

  /**
   * Improves wording only. Facts must survive: every number, email address
   * and URL in the original must still be in the result.
   */
  async polish(text: string) {
    if (text.length > env.aiMaxInputChars) throw badRequest(`Text is too long for the AI (max ${env.aiMaxInputChars} characters).`);
    if (!text.trim()) throw badRequest("Nothing to polish.");
    const out = await call(polishOutput, (s) => this.provider.polish(text, s));
    const facts = text.match(/https?:\/\/\S+|[\w.+-]+@[\w.-]+\.\w+|\d+(?:[.,:]\d+)*/g) ?? [];
    if (!facts.every((fact) => out.body.includes(fact))) throw invalid("a fact from the draft was lost");
    return { body: out.body, mode: this.mode };
  }
}
