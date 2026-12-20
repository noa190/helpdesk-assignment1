import { Router } from "express";
import { z } from "zod";
import { idParam, parseInput } from "../lib/errors.js";
import { currentUserId, type AuthedResponse } from "../middleware/auth.js";
import { userActor } from "../services/audit.js";
import {
  CATEGORIES,
  changeCategory,
  changeStatus,
  dashboardStats,
  getTicketDetail,
  listQuerySchema,
  listTickets,
  STATUSES,
} from "../services/tickets.js";
import { approveDraftSchema, approveDraft, saveDraft, saveDraftSchema } from "../services/drafts.js";
import type { AiService } from "../ai/service.js";

const statusBody = z.object({ status: z.enum(STATUSES), version: z.number().int().positive() }).strict();
const categoryBody = z
  .object({
    category: z.enum(CATEGORIES),
    version: z.number().int().positive(),
    source: z.enum(["manual", "ai_suggestion"]).default("manual"),
  })
  .strict();
const polishBody = z.object({ text: z.string() }).strict();

/** Ticket, draft, dashboard and AI routes. Every route here needs a signed-in admin or agent. */
export function ticketRoutes(ai: AiService) {
  const router = Router();

  router.get("/dashboard", async (_req, res) => {
    res.json(await dashboardStats());
  });

  router.get("/tickets", async (req, res) => {
    res.json(await listTickets(parseInput(listQuerySchema, req.query)));
  });

  router.get("/tickets/:id", async (req, res: AuthedResponse) => {
    const id = parseInput(idParam, req.params.id);
    res.locals.log.ticketId = id;
    res.json(await getTicketDetail(id));
  });

  router.patch("/tickets/:id/status", async (req, res: AuthedResponse) => {
    const id = parseInput(idParam, req.params.id);
    Object.assign(res.locals.log, { ticketId: id, action: "status" });
    const body = parseInput(statusBody, req.body);
    res.json(await changeStatus(id, body.status, body.version, userActor(currentUserId(res))));
  });

  router.patch("/tickets/:id/category", async (req, res: AuthedResponse) => {
    const id = parseInput(idParam, req.params.id);
    Object.assign(res.locals.log, { ticketId: id, action: "category" });
    const body = parseInput(categoryBody, req.body);
    res.json(await changeCategory(id, body.category, body.version, userActor(currentUserId(res)), body.source));
  });

  router.put("/tickets/:id/draft", async (req, res: AuthedResponse) => {
    const id = parseInput(idParam, req.params.id);
    Object.assign(res.locals.log, { ticketId: id, action: "save_draft" });
    res.json(await saveDraft(id, parseInput(saveDraftSchema, req.body), currentUserId(res)));
  });

  router.post("/drafts/:id/approve", async (req, res: AuthedResponse) => {
    const id = parseInput(idParam, req.params.id);
    res.locals.log.action = "approve_draft";
    const result = await approveDraft(id, parseInput(approveDraftSchema, req.body), currentUserId(res));
    res.status(result.replayed ? 200 : 201).json(result);
  });

  router.post("/tickets/:id/ai/classify", async (req, res: AuthedResponse) => {
    const id = parseInput(idParam, req.params.id);
    Object.assign(res.locals.log, { ticketId: id, action: "ai_classify" });
    res.json(await ai.classify(id));
  });

  router.post("/tickets/:id/ai/summary", async (req, res: AuthedResponse) => {
    const id = parseInput(idParam, req.params.id);
    Object.assign(res.locals.log, { ticketId: id, action: "ai_summary" });
    res.json(await ai.summarize(id));
  });

  router.post("/tickets/:id/ai/suggest-reply", async (req, res: AuthedResponse) => {
    const id = parseInput(idParam, req.params.id);
    Object.assign(res.locals.log, { ticketId: id, action: "ai_suggest_reply" });
    res.json(await ai.suggestReply(id));
  });

  router.post("/ai/polish", async (req, res: AuthedResponse) => {
    res.locals.log.action = "ai_polish";
    res.json(await ai.polish(parseInput(polishBody, req.body).text));
  });

  return router;
}
