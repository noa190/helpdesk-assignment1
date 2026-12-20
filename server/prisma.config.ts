import { config } from "dotenv";
import { defineConfig } from "prisma/config";

// ENV_FILE=.env.test points the CLI at the test database (see npm run test:db).
config({ path: process.env.ENV_FILE ?? ".env", quiet: true });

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
