import { prisma } from "../lib/prisma.js";
import { runDbRoundTrip } from "../lib/db-roundtrip.js";

// Writes a synthetic ticket through Prisma, reads it back and prints the result.
// Run with: npm run db:check
async function main(): Promise<void> {
  const result = await runDbRoundTrip();

  console.log(`Connected to database "${result.database}"`);
  console.log("Wrote ticket:", result.written);
  console.log("Read back:   ", result.readBack);
  console.log(`Total tickets in the table: ${result.totalTickets}`);

  if (!result.matches) {
    throw new Error("The ticket that was read back does not match the one that was written.");
  }
  console.log("OK: write and read through Prisma succeeded.");
}

main()
  .catch((error: unknown) => {
    console.error("Database check failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
