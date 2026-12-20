import type { NextFunction, Request, Response } from "express";
import { fromNodeHeaders } from "better-auth/node";
import { auth, type AuthSession } from "../lib/auth.js";

export type AuthLocals = { auth: AuthSession; requestId: string; log: LogContext };
export type LogContext = { userId?: string; ticketId?: number; action?: string };
export type AuthedResponse = Response<unknown, AuthLocals>;

/**
 * Looks up the database session from the session cookie. Responds 401 when
 * there is none (or it expired or was revoked); otherwise stores it in
 * res.locals.auth for the route.
 */
export async function requireAuth(req: Request, res: AuthedResponse, next: NextFunction) {
  try {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (!session) {
      res.status(401).json({ error: "Not authenticated", code: "unauthenticated" });
      return;
    }
    res.locals.auth = session;
    res.locals.log.userId = session.user.id;
    next();
  } catch (error) {
    next(error);
  }
}

/**
 * Admin-only routes. Use after requireAuth. The role comes from the User row
 * that Better Auth loaded for the session, never from the request body.
 */
export function requireAdmin(_req: Request, res: AuthedResponse, next: NextFunction) {
  if (res.locals.auth.user.role !== "ADMIN") {
    res.status(403).json({ error: "Admins only", code: "forbidden" });
    return;
  }
  next();
}

/** The signed-in user's id as a number (Better Auth returns it as a string). */
export function currentUserId(res: AuthedResponse): number {
  return Number(res.locals.auth.user.id);
}
