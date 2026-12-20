import { Router } from "express";
import { idParam, parseInput } from "../lib/errors.js";
import { currentUserId, requireAdmin, type AuthedResponse } from "../middleware/auth.js";
import { createAgent, createAgentSchema, deleteUser, listUsers, updateUser, updateUserSchema } from "../services/users.js";
import { listProblems, retry } from "../services/outbox.js";

/** Admin-only routes: user management and the outbox problem view. */
export function adminRoutes() {
  const router = Router();
  router.use(["/users", "/outbox"], requireAdmin);

  router.get("/users", async (_req, res) => {
    res.json({ users: await listUsers() });
  });

  router.post("/users", async (req, res: AuthedResponse) => {
    res.locals.log.action = "create_agent";
    const user = await createAgent(parseInput(createAgentSchema, req.body), currentUserId(res));
    res.status(201).json({ user });
  });

  router.patch("/users/:id", async (req, res: AuthedResponse) => {
    res.locals.log.action = "update_user";
    const id = parseInput(idParam, req.params.id);
    res.json({ user: await updateUser(id, parseInput(updateUserSchema, req.body), currentUserId(res)) });
  });

  router.delete("/users/:id", async (req, res: AuthedResponse) => {
    res.locals.log.action = "delete_user";
    const id = parseInput(idParam, req.params.id);
    res.json(await deleteUser(id, currentUserId(res)));
  });

  router.get("/outbox/problems", async (_req, res) => {
    res.json({ items: await listProblems() });
  });

  router.post("/outbox/:id/retry", async (req, res: AuthedResponse) => {
    res.locals.log.action = "outbox_retry";
    res.json(await retry(parseInput(idParam, req.params.id), currentUserId(res)));
  });

  return router;
}
