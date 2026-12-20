// npm run mail:ingest -- <fixture.json> [more.json ...]
// Runs local email fixtures through the inbound adapter and ingestion service,
// as a provider webhook would. Running the same file again stores nothing new.
import { databaseName, prisma } from "../lib/prisma.js";
import { readFixture } from "../mail/fixture-adapter.js";
import { ingestInbound } from "../mail/ingest.js";

async function main() {
  const files = process.argv.slice(2);
  if (!files.length) throw new Error("Usage: npm run mail:ingest -- fixtures/emails/course-login-001.json");
  console.log(`Ingesting into database "${databaseName()}"`);
  for (const file of files) {
    const result = await ingestInbound(await readFixture(file));
    console.log(JSON.stringify({ file, ...result }));
  }
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
