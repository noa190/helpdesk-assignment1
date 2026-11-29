import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    // process.env (not env()) so `npm install` / `prisma generate` also work
    // in a clean clone before server/.env exists. Migrate commands still need it.
    url: process.env.DATABASE_URL ?? "",
  },
});
