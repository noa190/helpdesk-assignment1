import type { NextFunction, Request, Response } from "express";
import { fromNodeHeaders } from "better-auth/node";
import { auth, type AuthSession } from "./auth.js";

export type AuthLocals = { auth: AuthSession };

// Looks up the database session from the session cookie. Responds 401 when
// there is none; otherwise stores it in res.locals.auth for the route.
export async function requireAuth(
  req: Request,
  res: Response<unknown, AuthLocals>,
  next: NextFunction,
) {
  try {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (!session) {
      res.status(401).json({ error: "Not authenticated" });
      return;
    }
    res.locals.auth = session;
    next();
  } catch (error) {
    next(error);
  }
}
