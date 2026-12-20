import "./env.js";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is not set. Copy server/.env.example to server/.env.");
}

const adapter = new PrismaPg({ connectionString });

// Single shared Prisma Client for the whole server, the worker and the scripts.
export const prisma = new PrismaClient({ adapter });

/** Name of the connected database, e.g. "helpdesk" or "helpdesk_test". */
export function databaseName(): string {
  return new URL(connectionString as string).pathname.replace(/^\//, "");
}
