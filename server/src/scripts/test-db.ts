// npm run test:db  (uses server/.env.test)
// Prepares the isolated test database: creates it if needed, drops and
// recreates its schema, applies the existing migrations and seeds users,
// the knowledge base and the practice tickets.
// Refuses to run unless the database name ends in "_test", so it can never
// reset the development database.
import { execFileSync } from "node:child_process";
import { rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { config } from "dotenv";
import { fileURLToPath } from "node:url";
import pg from "pg";

// Paths below (.env.test, prisma config, seed script) are relative to /server,
// so work from there even when started from another folder (e.g. /e2e).
process.chdir(fileURLToPath(new URL("../../", import.meta.url)));

const envFile = process.env.ENV_FILE ?? ".env.test";
config({ path: envFile, quiet: true, override: true });

const url = process.env.DATABASE_URL;
if (!url) throw new Error(`DATABASE_URL is not set in ${envFile}.`);
const target = new URL(url);
const dbName = target.pathname.replace(/^\//, "");
if (!/^[a-z0-9_]+_test$/.test(dbName)) {
  throw new Error(`Refusing to prepare "${dbName}": the test database name must end with "_test".`);
}

async function main() {
  const admin = new URL(url as string);
  admin.pathname = "/postgres";
  admin.search = "";
  const maintenance = new pg.Client({ connectionString: admin.toString() });
  await maintenance.connect();
  const exists = await maintenance.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
  if (!exists.rowCount) {
    await maintenance.query(`CREATE DATABASE "${dbName}"`);
    console.log(`Created database ${dbName}`);
  }
  await maintenance.end();

  const db = new pg.Client({ connectionString: url });
  await db.connect();
  await db.query("DROP SCHEMA IF EXISTS public CASCADE");
  await db.query("CREATE SCHEMA public");
  await db.end();
  console.log(`Reset schema of ${dbName}`);

  const childEnv = { ...process.env, ENV_FILE: envFile };
  const require = createRequire(import.meta.url);
  const prismaCli = require.resolve("prisma/build/index.js");
  execFileSync(process.execPath, [prismaCli, "migrate", "deploy"], { stdio: "inherit", env: childEnv });
  const tsxCli = require.resolve("tsx/cli");
  execFileSync(process.execPath, [tsxCli, "src/scripts/seed.ts"], { stdio: "inherit", env: childEnv });

  if (process.env.MOCK_MAIL_LOG) await rm(process.env.MOCK_MAIL_LOG, { force: true });
  console.log(`Test database ${dbName} is ready.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
