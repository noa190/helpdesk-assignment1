import { Prisma } from "../generated/prisma/client.js";
import { z } from "zod";

/** An error with an HTTP status; the error handler turns it into JSON. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new HttpError(400, message, "bad_request", details);
export const notFound = (message = "Not found") => new HttpError(404, message, "not_found");
export const conflict = (message: string, code = "conflict", details?: unknown) =>
  new HttpError(409, message, code, details);
export const forbidden = (message = "Forbidden") => new HttpError(403, message, "forbidden");

/** Parses input with a Zod schema or throws a 400 with the field errors. */
export function parseInput<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw badRequest(
      "Invalid input",
      result.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
    );
  }
  return result.data;
}

export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export function isForeignKeyViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003";
}

/** Route ids like /api/tickets/:id must be positive integers. */
export const idParam = z.coerce.number().int().positive();
