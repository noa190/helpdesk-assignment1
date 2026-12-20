/**
 * AIProvider: the four AI actions. Providers get plain data (ticket text,
 * candidate knowledge articles) and return plain data. They have no tools:
 * they cannot change tickets, roles or anything else, whatever a customer
 * message says. The AI service validates every output before it is shown.
 */
export type AiMessage = { id: number; direction: "INBOUND" | "OUTBOUND"; text: string };
export type AiTicket = { id: number; subject: string; messages: AiMessage[] };
export type AiArticle = { key: string; version: number; title: string; content: string; keywords: string[] };

export interface AIProvider {
  readonly name: string;
  /** Raw outputs are `unknown` on purpose: the service validates them with Zod. */
  classify(ticket: AiTicket, signal: AbortSignal): Promise<unknown>;
  summarize(ticket: AiTicket, signal: AbortSignal): Promise<unknown>;
  suggestReply(ticket: AiTicket, articles: AiArticle[], signal: AbortSignal): Promise<unknown>;
  polish(text: string, signal: AbortSignal): Promise<unknown>;
}
